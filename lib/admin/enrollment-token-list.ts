export const ENROLLMENT_TOKENS_PAGE_SIZE = 30;

export type AdminEnrollmentTokensQuery = {
  page?: number;
  pageSize?: number;
  search?: string;
  includeExpired?: boolean;
};

export type NormalizedEnrollmentTokensQuery = {
  page: number;
  pageSize: number;
  search: string;
  pattern: string;
  includeExpired: boolean;
  offset: number;
};

// Expired tokens are excluded by default. Callers that display expired state,
// such as the admin dashboard and the native tokens list, pass includeExpired.
export function normalizeEnrollmentTokensQuery(
  input: AdminEnrollmentTokensQuery = {},
): NormalizedEnrollmentTokensQuery {
  const page = Number.isSafeInteger(input.page)
    ? Math.max(1, Math.min(input.page!, 100000))
    : 1;
  const pageSize = Number.isSafeInteger(input.pageSize)
    ? Math.max(1, Math.min(input.pageSize!, 100))
    : ENROLLMENT_TOKENS_PAGE_SIZE;
  const search = (typeof input.search === "string" ? input.search : "")
    .trim()
    .slice(0, 200)
    .replace(/[\\%_]/g, "\\$&");
  return {
    page,
    pageSize,
    search,
    pattern: `%${search}%`,
    includeExpired: input.includeExpired === true,
    offset: (page - 1) * pageSize,
  };
}
