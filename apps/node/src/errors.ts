import { ZodError } from "zod";

export class ApiError extends Error {
	constructor(
		readonly statusCode: number,
		message: string,
	) {
		super(message);
		this.name = new.target.name;
	}
}

export class BadRequestError extends ApiError {
	constructor(message: string) {
		super(400, message);
	}
}

export class NotFoundError extends ApiError {
	constructor(message: string) {
		super(404, message);
	}
}

export class ConflictError extends ApiError {
	constructor(message: string) {
		super(409, message);
	}
}

export class ForbiddenError extends ApiError {
	constructor(message: string) {
		super(403, message);
	}
}

export function statusCodeForError(error: unknown, fallbackStatus = 400): number {
	if (error instanceof ApiError) return error.statusCode;
	if (error instanceof ZodError) return 400;
	return fallbackStatus;
}

export function messageForError(error: unknown): string {
	if (error instanceof Error) return error.message;
	return String(error);
}
