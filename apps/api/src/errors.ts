/** An error whose message is safe to return to API clients with the given status. */
export class HttpError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  // Stellar RPC rejects with plain { code, message } objects.
  if (error && typeof error === "object" && "message" in error) return String(error.message);
  return String(error);
}
