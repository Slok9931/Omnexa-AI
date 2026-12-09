/** An API failure with the pieces the UI needs to react sensibly. */
export class ApiError extends Error {
  constructor(message, { status = 0, code, retryAfter } = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

const FRIENDLY_BY_STATUS = {
  401: "Your session has expired. Please sign in again.",
  403: "You do not have access to that.",
  404: "That could not be found. It may have been deleted.",
  413: "That is too large to send.",
  429: "You are sending requests too quickly. Please wait a moment.",
  502: "The service is temporarily unavailable. Please try again.",
  503: "The service is temporarily unavailable. Please try again.",
};

/** Normalises axios errors, fetch Responses' parsed bodies and plain errors. */
export const toApiError = (error) => {
  if (error instanceof ApiError) return error;

  const response = error?.response;
  if (response) {
    const body = response.data ?? {};
    return new ApiError(body.message || FRIENDLY_BY_STATUS[response.status] || "Something went wrong.", {
      status: response.status,
      code: body.code,
      retryAfter: Number(response.headers?.["retry-after"]) || body.details?.retryAfterSeconds,
    });
  }
  if (error?.request || error?.code === "ERR_NETWORK") {
    return new ApiError("Cannot reach the server. Check your connection and try again.", { code: "NETWORK" });
  }
  return new ApiError(error?.message || "Something went wrong.");
};
