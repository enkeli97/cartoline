/** Typed errors; messages are Italian and safe to show to users. */
export class NotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NotFoundError";
  }
}

export class ConflictError extends Error {
  ids: string[];
  constructor(message: string, ids: string[] = []) {
    super(message);
    this.name = "ConflictError";
    this.ids = ids;
  }
}

export class UnsupportedMediaTypeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsupportedMediaTypeError";
  }
}

export class BadRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BadRequestError";
  }
}

/** Too many password hashes queued; the caller should answer 429. */
export class TooBusyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TooBusyError";
  }
}

/** OAuth protocol error: `error` is the RFC code, `description` is Italian and safe to show. */
export class OAuthError extends Error {
  error: string;
  description?: string;
  constructor(error: string, description?: string) {
    super(description ?? error);
    this.name = "OAuthError";
    this.error = error;
    this.description = description;
  }
}

/** Too many writes in a short time (MCP write throttling); the message is Italian and safe to show. */
export class RateLimitedError extends Error {
  retryAfterS: number;
  constructor(retryAfterS: number) {
    super(`Troppe modifiche in poco tempo: riprova tra ${retryAfterS} secondi.`);
    this.name = "RateLimitedError";
    this.retryAfterS = retryAfterS;
  }
}
