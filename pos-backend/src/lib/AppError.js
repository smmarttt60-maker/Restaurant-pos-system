// An error we throw on purpose, with a status, a short machine-readable code
// and a message that is SAFE to show to the person using the app.
// Rule: never put passwords, database details or other internals in `message`.
export class AppError extends Error {
  constructor(status, code, message, options) {
    super(message, options);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
  }
}
