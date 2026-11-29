/** Recovery may reuse a request only while its original result can still arrive. */
export type AiRetryDisposition = "same_request" | "new_request" | "unavailable" | "uncertain";
