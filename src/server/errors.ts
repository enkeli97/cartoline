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
