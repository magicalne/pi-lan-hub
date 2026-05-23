import type { TimelineItem } from "@pi-lan-hub/protocol";
import { MessageMarkdown } from "../MessageMarkdown.tsx";
import { itemStatusClass, messageTitle, relativeTime } from "../format.ts";

export function MessageCard({ item }: { item: TimelineItem }) {
	const title = messageTitle(item);
	if (item.kind === "status_note" || item.kind === "system_note") {
		return (
			<article className={`message-event ${item.kind}`}>
				<span>{item.text || title}</span>
			</article>
		);
	}
	if (item.kind === "tool_execution") {
		return (
			<details className="tool-card message-card" data-testid="tool-message">
				<summary>
					<span className="tool-summary-main">
						<span className="role-dot role-tool" aria-hidden="true">
							▣
						</span>
						<span className="message-title">{title}</span>
						<span className="tool-subtitle">{item.toolName ?? "tool"}</span>
					</span>
					<span className="message-meta">
						<span className={`status-pill small ${itemStatusClass(item)}`}>{item.status ?? "info"}</span>
						<span>{relativeTime(item.ts)}</span>
					</span>
				</summary>
				{item.text ? <MessageMarkdown content={item.text} /> : null}
			</details>
		);
	}

	const isUser = item.kind === "user_message";
	const isAssistant = item.kind === "assistant_message";
	const isStreaming = isAssistant && item.partial;
	const thinking = (item as { thinking?: string }).thinking;
	if (isAssistant && isStreaming) {
		return null;
	}
	if (isAssistant && !item.text && !thinking) {
		return null;
	}
	return (
		<article
			className={`message-card ${item.kind}${isStreaming ? " streaming" : ""}`}
			data-testid={`message-${item.kind}`}
		>
			<div className="message-card-top">
				<div className="message-title-row">
					<span className={`role-dot ${isUser ? "role-user" : "role-assistant"}`} aria-hidden="true">
						{isUser ? "▷" : "●"}
					</span>
					<div className="message-title">{title}</div>
					{isStreaming ? (
						<span className="streaming-dots" aria-label="thinking">
							<span />
							<span />
							<span />
						</span>
					) : null}
				</div>
				<div className="message-meta">
					<span className={`status-pill small ${itemStatusClass(item)}`}>{item.status ?? "info"}</span>
					<span>{relativeTime(item.ts)}</span>
				</div>
			</div>
			{thinking ? (
				<details className="thinking-block" data-testid="assistant-thinking">
					<summary>Thinking</summary>
					<MessageMarkdown content={thinking} />
				</details>
			) : null}
			{item.text ? <MessageMarkdown content={item.text} /> : null}
		</article>
	);
}
