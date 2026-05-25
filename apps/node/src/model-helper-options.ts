import type { ModelOption } from "@pi-lan-hub/protocol";

export type RpcModel = {
	provider?: string;
	id?: string;
	name?: string;
	contextWindow?: number;
	reasoning?: boolean;
};

export type ModelSettingsConfig = {
	enabledModels?: string[];
	defaultProvider?: string;
	defaultModel?: string;
};

const THINKING_LEVELS = new Set(["off", "minimal", "low", "medium", "high", "xhigh"]);
const DATE_SUFFIX_PATTERN = /-\d{8}$/;
const GLOB_PATTERN = /[*?[]/;
const UNAVAILABLE_EXACT_MODEL_MESSAGE = "Listed in settings.json but not found in the current runtime model registry.";
const UNAVAILABLE_PATTERN_MESSAGE =
	"Pattern from settings.json did not match any models in the current runtime model registry.";

function isValidThinkingLevel(value: string): boolean {
	return THINKING_LEVELS.has(value);
}

function modelRef(model?: { provider?: string; id?: string } | null): string | undefined {
	return model?.provider && model.id ? `${model.provider}/${model.id}` : undefined;
}

function escapeRegex(value: string): string {
	return value.replace(/[|\\{}()[\]^$+?.]/g, "\\$&");
}

function globToRegExp(pattern: string): RegExp {
	let source = "^";
	for (let index = 0; index < pattern.length; index += 1) {
		const char = pattern[index] ?? "";
		if (char === "*") {
			source += ".*";
			continue;
		}
		if (char === "?") {
			source += ".";
			continue;
		}
		if (char === "[") {
			const endIndex = pattern.indexOf("]", index + 1);
			if (endIndex > index + 1) {
				source += pattern.slice(index, endIndex + 1);
				index = endIndex;
				continue;
			}
		}
		source += escapeRegex(char);
	}
	return new RegExp(`${source}$`, "i");
}

function matchesGlobPattern(model: RpcModel, pattern: string): boolean {
	const provider = model.provider ?? "";
	const id = model.id ?? "";
	if (!provider || !id) return false;
	const matcher = globToRegExp(pattern);
	return matcher.test(`${provider}/${id}`) || matcher.test(id);
}

function isAlias(id: string): boolean {
	return id.endsWith("-latest") || !DATE_SUFFIX_PATTERN.test(id);
}

export function findExactRuntimeModelReferenceMatch(
	modelReference: string,
	runtimeModels: RpcModel[],
): RpcModel | undefined {
	const trimmedReference = modelReference.trim();
	if (!trimmedReference) return undefined;
	const normalizedReference = trimmedReference.toLowerCase();
	const canonicalMatches = runtimeModels.filter(
		(model) => `${model.provider ?? ""}/${model.id ?? ""}`.toLowerCase() === normalizedReference,
	);
	if (canonicalMatches.length === 1) return canonicalMatches[0];
	if (canonicalMatches.length > 1) return undefined;

	const slashIndex = trimmedReference.indexOf("/");
	if (slashIndex !== -1) {
		const provider = trimmedReference.slice(0, slashIndex).trim();
		const modelId = trimmedReference.slice(slashIndex + 1).trim();
		if (provider && modelId) {
			const providerMatches = runtimeModels.filter(
				(model) =>
					model.provider?.toLowerCase() === provider.toLowerCase() && model.id?.toLowerCase() === modelId.toLowerCase(),
			);
			if (providerMatches.length === 1) return providerMatches[0];
			if (providerMatches.length > 1) return undefined;
		}
	}

	const idMatches = runtimeModels.filter((model) => model.id?.toLowerCase() === normalizedReference);
	return idMatches.length === 1 ? idMatches[0] : undefined;
}

function tryMatchRuntimeModel(modelPattern: string, runtimeModels: RpcModel[]): RpcModel | undefined {
	const exactMatch = findExactRuntimeModelReferenceMatch(modelPattern, runtimeModels);
	if (exactMatch) return exactMatch;

	const matches = runtimeModels.filter((model) => {
		const modelId = model.id?.toLowerCase() ?? "";
		const name = model.name?.toLowerCase() ?? "";
		const normalizedPattern = modelPattern.toLowerCase();
		return modelId.includes(normalizedPattern) || name.includes(normalizedPattern);
	});
	if (matches.length === 0) return undefined;

	const aliases = matches.filter((model) => model.id && isAlias(model.id));
	if (aliases.length > 0) {
		aliases.sort((a, b) => (b.id ?? "").localeCompare(a.id ?? ""));
		return aliases[0];
	}

	matches.sort((a, b) => (b.id ?? "").localeCompare(a.id ?? ""));
	return matches[0];
}

function parseRuntimeModelPattern(
	pattern: string,
	runtimeModels: RpcModel[],
	options: { allowInvalidThinkingLevelFallback?: boolean } = {},
): { model: RpcModel | undefined; warning?: string } {
	const exactMatch = tryMatchRuntimeModel(pattern, runtimeModels);
	if (exactMatch) {
		return { model: exactMatch };
	}

	const lastColonIndex = pattern.lastIndexOf(":");
	if (lastColonIndex === -1) {
		return { model: undefined };
	}

	const prefix = pattern.slice(0, lastColonIndex);
	const suffix = pattern.slice(lastColonIndex + 1);
	if (isValidThinkingLevel(suffix)) {
		return parseRuntimeModelPattern(prefix, runtimeModels, options);
	}

	if (options.allowInvalidThinkingLevelFallback === false) {
		return { model: undefined };
	}

	const result = parseRuntimeModelPattern(prefix, runtimeModels, options);
	if (result.model) {
		return {
			model: result.model,
			warning: `Invalid thinking level "${suffix}" in pattern "${pattern}". Using default instead.`,
		};
	}
	return result;
}

function stripThinkingSuffix(pattern: string, runtimeModels: RpcModel[]): string {
	if (findExactRuntimeModelReferenceMatch(pattern, runtimeModels)) return pattern;
	const lastColonIndex = pattern.lastIndexOf(":");
	if (lastColonIndex === -1) return pattern;
	return isValidThinkingLevel(pattern.slice(lastColonIndex + 1)) ? pattern.slice(0, lastColonIndex) : pattern;
}

function normalizedSettingsRef(pattern: string, runtimeModels: RpcModel[]): string | undefined {
	const exactMatch = findExactRuntimeModelReferenceMatch(pattern, runtimeModels);
	if (exactMatch) return modelRef(exactMatch);
	const basePattern = stripThinkingSuffix(pattern, runtimeModels).trim();
	const slashIndex = basePattern.indexOf("/");
	if (slashIndex === -1) return undefined;
	const provider = basePattern.slice(0, slashIndex).trim();
	const modelId = basePattern.slice(slashIndex + 1).trim();
	if (!provider || !modelId) return undefined;
	return `${provider}/${modelId}`;
}

function optionFromRuntimeModel(
	model: RpcModel,
	currentRef: string | undefined,
	overrides: Partial<Pick<ModelOption, "settingsRef">> = {},
): ModelOption | null {
	if (!model.provider || !model.id) return null;
	const ref = `${model.provider}/${model.id}`;
	return {
		provider: model.provider,
		modelId: model.id,
		label: model.name ?? ref,
		contextWindow: model.contextWindow,
		reasoning: model.reasoning ?? false,
		selected: currentRef === ref,
		selectable: true,
		...overrides,
	};
}

function unavailableOption(
	settingsRef: string,
	currentRef: string | undefined,
	unavailableReason: string,
): ModelOption | null {
	const trimmedRef = settingsRef.trim();
	if (!trimmedRef) return null;
	const slashIndex = trimmedRef.indexOf("/");
	const provider = slashIndex === -1 ? "settings" : trimmedRef.slice(0, slashIndex).trim();
	const modelId = slashIndex === -1 ? trimmedRef : trimmedRef.slice(slashIndex + 1).trim();
	if (!provider || !modelId) return null;
	return {
		provider,
		modelId,
		label: modelId,
		reasoning: false,
		selected: currentRef === trimmedRef,
		selectable: false,
		settingsRef: trimmedRef,
		unavailableReason,
	};
}

function runtimeOptions(runtimeModels: RpcModel[], currentRef: string | undefined): ModelOption[] {
	return runtimeModels
		.map((model) => optionFromRuntimeModel(model, currentRef))
		.filter((option): option is ModelOption => option !== null);
}

function optionsFromSettingsPatterns(
	patterns: string[],
	runtimeModels: RpcModel[],
	currentRef: string | undefined,
): ModelOption[] {
	const scopedOptions: ModelOption[] = [];
	const seen = new Set<string>();

	for (const pattern of patterns) {
		const trimmedPattern = pattern.trim();
		if (!trimmedPattern) continue;
		const basePattern = stripThinkingSuffix(trimmedPattern, runtimeModels).trim();

		if (GLOB_PATTERN.test(basePattern)) {
			const matches = runtimeModels.filter((candidate) => matchesGlobPattern(candidate, basePattern));
			if (matches.length === 0) {
				const unavailable = unavailableOption(basePattern, currentRef, UNAVAILABLE_PATTERN_MESSAGE);
				if (!unavailable) continue;
				const key = `pattern:${unavailable.settingsRef ?? `${unavailable.provider}/${unavailable.modelId}`}`;
				if (seen.has(key)) continue;
				seen.add(key);
				scopedOptions.push(unavailable);
				continue;
			}
			for (const model of matches) {
				const ref = modelRef(model);
				if (!ref || seen.has(ref)) continue;
				const option = optionFromRuntimeModel(model, currentRef, { settingsRef: ref });
				if (!option) continue;
				seen.add(ref);
				scopedOptions.push(option);
			}
			continue;
		}

		const parsed = parseRuntimeModelPattern(trimmedPattern, runtimeModels);
		if (parsed.model) {
			const ref = modelRef(parsed.model);
			if (!ref || seen.has(ref)) continue;
			const option = optionFromRuntimeModel(parsed.model, currentRef, { settingsRef: ref });
			if (!option) continue;
			seen.add(ref);
			scopedOptions.push(option);
			continue;
		}

		const settingsRef = normalizedSettingsRef(trimmedPattern, runtimeModels) ?? basePattern;
		const unavailableReason = settingsRef.includes("/") ? UNAVAILABLE_EXACT_MODEL_MESSAGE : UNAVAILABLE_PATTERN_MESSAGE;
		const unavailable = unavailableOption(settingsRef, currentRef, unavailableReason);
		if (!unavailable) continue;
		const key = unavailable.settingsRef ?? `${unavailable.provider}/${unavailable.modelId}`;
		if (seen.has(key)) continue;
		seen.add(key);
		scopedOptions.push(unavailable);
	}

	return scopedOptions;
}

export function helperModelOptions(
	runtimeModels: RpcModel[],
	currentModel?: RpcModel | null,
	settings: ModelSettingsConfig = {},
): ModelOption[] {
	const currentRef = modelRef(currentModel);
	const enabledModels = settings.enabledModels?.filter((pattern) => pattern.trim().length > 0) ?? [];
	if (enabledModels.length > 0) {
		return optionsFromSettingsPatterns(enabledModels, runtimeModels, currentRef);
	}

	if (settings.defaultProvider && settings.defaultModel) {
		return optionsFromSettingsPatterns(
			[`${settings.defaultProvider}/${settings.defaultModel}`],
			runtimeModels,
			currentRef,
		);
	}

	return runtimeOptions(runtimeModels, currentRef);
}
