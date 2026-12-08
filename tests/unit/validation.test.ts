import { describe, expect, it } from "vitest";
import {
  libraryEntryInputSchema,
  libraryQuerySchema,
  profileUpdateSchema,
  ratingSchema,
} from "@/lib/validation";

describe("ratingSchema", () => {
  it.each([10, 50, 100])("accepts %i", (v) => expect(ratingSchema.safeParse(v).success).toBe(true));
  it.each([0, 5, 45, 110, 50.5])("rejects %d", (v) => expect(ratingSchema.safeParse(v).success).toBe(false));
});

describe("libraryEntryInputSchema", () => {
  it("defaults rating and review to null and turns a blank review into null", () => {
    expect(libraryEntryInputSchema.parse({ igdbId: 1, status: "PLAYING", review: "   " })).toEqual({
      igdbId: 1,
      status: "PLAYING",
      rating: null,
      review: null,
    });
  });

  it("rejects unknown statuses and non-integer ids", () => {
    expect(libraryEntryInputSchema.safeParse({ igdbId: 1, status: "WISHLIST" }).success).toBe(false);
    expect(libraryEntryInputSchema.safeParse({ igdbId: "1", status: "PLAYING" }).success).toBe(false);
  });
});

describe("profileUpdateSchema", () => {
  it("rejects fields the form does not own, such as email or id", () => {
    expect(profileUpdateSchema.safeParse({ bio: "hi", email: "attacker@example.com" }).success).toBe(false);
    expect(profileUpdateSchema.safeParse({ id: "user_other" }).success).toBe(false);
  });

  it("turns empty strings into null so fields can be cleared", () => {
    expect(profileUpdateSchema.parse({ bio: "", steamId: " gabe " })).toEqual({ bio: null, steamId: "gabe" });
  });

  it("only accepts image data URLs for avatar and header", () => {
    expect(profileUpdateSchema.safeParse({ avatarUrl: "data:image/png;base64,iVBORw0KGgo=" }).success).toBe(true);
    expect(profileUpdateSchema.safeParse({ avatarUrl: "https://evil.example/a.png" }).success).toBe(false);
    expect(profileUpdateSchema.safeParse({ avatarUrl: "data:text/html;base64,PGgxPg==" }).success).toBe(false);
  });

  it("rejects images over the size limit", () => {
    const huge = "data:image/png;base64," + "A".repeat(1_400_000);
    expect(profileUpdateSchema.safeParse({ headerUrl: huge }).success).toBe(false);
  });
});

describe("libraryQuerySchema", () => {
  it("coerces query-string values and applies defaults", () => {
    expect(libraryQuerySchema.parse({ page: "3", pageSize: "12", q: "  " })).toEqual({
      sort: "updated",
      page: 3,
      pageSize: 12,
      q: undefined,
    });
  });

  it.each([{ page: "0" }, { page: "100000000" }, { pageSize: "500" }, { sort: "random" }, { status: "playing" }])(
    "rejects %o",
    (input) => expect(libraryQuerySchema.safeParse(input).success).toBe(false),
  );
});
