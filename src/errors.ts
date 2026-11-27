import type { APIErrorBody } from "./types.js";

/**
 * APIError is thrown when the API responds with a non-2xx status code.
 */
export class APIError extends Error {
  /** HTTP status code from the response. */
  readonly statusCode: number;

  /** Error type from the API (e.g. "invalid_request", "rate_limit"). */
  readonly code: string;

  /** Unique request identifier from the X-QAI-Request-Id header. */
  readonly requestId: string | undefined;

  /**
   * The model the gateway names in place of a deprecated one (the
   * Qai-Model-Replacement header on a MODEL_DEPRECATED refusal). Undefined
   * on every other error.
   */
  readonly replacement: string | undefined;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    requestId?: string,
    replacement?: string,
  ) {
    const msg = requestId
      ? `qai: ${statusCode} ${code}: ${message} (request_id=${requestId})`
      : `qai: ${statusCode} ${code}: ${message}`;

    super(msg);
    this.name = "APIError";
    this.statusCode = statusCode;
    this.code = code;
    this.requestId = requestId;
    this.replacement = replacement;
  }

  /** True if the error is a 429 rate limit response. */
  isRateLimit(): boolean {
    return this.statusCode === 429;
  }

  /** True if the error is a 401 or 403 authentication/authorization failure. */
  isAuth(): boolean {
    return this.statusCode === 401 || this.statusCode === 403;
  }

  /** True if the error is a 404 not found response. */
  isNotFound(): boolean {
    return this.statusCode === 404;
  }

  /**
   * True if the error is a 402 INSUFFICIENT_BALANCE — the user's wallet
   * cannot cover the (pessimistic next-step) cost. Match on both the HTTP
   * status and the stable machine code so callers don't need to know which
   * surface the gateway used.
   */
  isInsufficientBalance(): boolean {
    return (
      this.statusCode === 402 || this.code === "INSUFFICIENT_BALANCE"
    );
  }

  /** True if the error is a SPEND_CAP_EXCEEDED (key spend cap fired). */
  isSpendCap(): boolean {
    return this.code === "SPEND_CAP_EXCEEDED";
  }

  /** True if the error is a BUDGET_FROZEN (partner budget kill-switch). */
  isBudgetFrozen(): boolean {
    return this.code === "BUDGET_FROZEN";
  }

  /**
   * True if the request named a model the gateway no longer serves (400
   * MODEL_DEPRECATED). Retrying with the same model will not help;
   * `replacement` names the one to use.
   */
  isModelDeprecated(): boolean {
    return this.code === "MODEL_DEPRECATED";
  }
}

/** Check whether an error is a rate limit APIError. */
export function isRateLimitError(err: unknown): err is APIError {
  return err instanceof APIError && err.isRateLimit();
}

/** Check whether an error is an authentication APIError. */
export function isAuthError(err: unknown): err is APIError {
  return err instanceof APIError && err.isAuth();
}

/** Check whether an error is a not found APIError. */
export function isNotFoundError(err: unknown): err is APIError {
  return err instanceof APIError && err.isNotFound();
}

/** Check whether an error is an insufficient-balance (402) APIError. */
export function isInsufficientBalanceError(err: unknown): err is APIError {
  return err instanceof APIError && err.isInsufficientBalance();
}

/** Check whether an error is a spend-cap APIError. */
export function isSpendCapError(err: unknown): err is APIError {
  return err instanceof APIError && err.isSpendCap();
}

/** Check whether an error is a budget-frozen APIError. */
export function isBudgetFrozenError(err: unknown): err is APIError {
  return err instanceof APIError && err.isBudgetFrozen();
}

/** Check whether an error is a MODEL_DEPRECATED APIError. */
export function isModelDeprecatedError(err: unknown): err is APIError {
  return err instanceof APIError && err.isModelDeprecated();
}

/**
 * Parse an API error response into an APIError.
 * @internal
 */
export async function parseAPIError(
  response: Response,
  requestId: string,
): Promise<APIError> {
  const bodyText = await response.text();

  let code = response.statusText || "Unknown";
  let message = bodyText;

  try {
    const parsed = JSON.parse(bodyText) as APIErrorBody;
    if (parsed.error?.message) {
      message = parsed.error.message;
      if (parsed.error.code) {
        code = parsed.error.code;
      } else if (parsed.error.type) {
        code = parsed.error.type;
      }
    }
  } catch {
    // Body is not JSON — use raw text as message.
  }

  return new APIError(
    response.status,
    code,
    message,
    requestId || undefined,
    response.headers.get("Qai-Model-Replacement") || undefined,
  );
}
