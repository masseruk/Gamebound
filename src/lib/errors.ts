/** A problem the user can understand and act on. Its message is shown as written. */
export class UserError extends Error {
  constructor(message: string, readonly code = "invalid") {
    super(message);
    this.name = "UserError";
  }
}
