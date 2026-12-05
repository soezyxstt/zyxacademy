import { describe, expect, test } from "bun:test";
import {
  ENROLLMENT_TOKENS_PAGE_SIZE,
  normalizeEnrollmentTokensQuery,
} from "@/lib/admin/enrollment-token-list";

describe("enrollment token list query", () => {
  test("defaults to the first page without expired tokens", () => {
    expect(normalizeEnrollmentTokensQuery()).toEqual({
      page: 1,
      pageSize: ENROLLMENT_TOKENS_PAGE_SIZE,
      search: "",
      pattern: "%%",
      includeExpired: false,
      offset: 0,
    });
    expect(normalizeEnrollmentTokensQuery({ includeExpired: true }).includeExpired).toBe(true);
  });

  test("clamps page and page size and derives the offset", () => {
    expect(normalizeEnrollmentTokensQuery({ page: 3, pageSize: 20 })).toMatchObject({
      page: 3,
      pageSize: 20,
      offset: 40,
    });
    expect(normalizeEnrollmentTokensQuery({ page: 0, pageSize: 0 }).page).toBe(1);
    expect(normalizeEnrollmentTokensQuery({ page: 0, pageSize: 0 }).pageSize).toBe(1);
    expect(normalizeEnrollmentTokensQuery({ page: 1.5, pageSize: 500 }).page).toBe(1);
    expect(normalizeEnrollmentTokensQuery({ page: 1.5, pageSize: 500 }).pageSize).toBe(100);
  });

  test("trims search and escapes LIKE wildcards", () => {
    const query = normalizeEnrollmentTokensQuery({ search: "  100%_x\\y  " });
    expect(query.search).toBe("100\\%\\_x\\\\y");
    expect(query.pattern).toBe("%100\\%\\_x\\\\y%");
  });
});
