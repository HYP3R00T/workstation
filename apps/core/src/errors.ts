/** A refusal the browser is told about: its HTTP status and a message in plain words. Anything else is a fault, logged. */
export class RequestError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
