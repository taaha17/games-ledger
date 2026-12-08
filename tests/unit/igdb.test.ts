import { describe, expect, it } from "vitest";
import {
  buildDetailsBody,
  buildPopularBody,
  buildSearchBody,
  escapeApicalypse,
  igdbImageUrl,
  toDetails,
} from "@/lib/igdb";

describe("escapeApicalypse", () => {
  it("escapes quotes so user input cannot close the search string", () => {
    const body = buildSearchBody('zelda"; fields *; where id > 0; limit 500; "');
    // Exactly one unescaped string literal: the search term.
    expect(body.startsWith('search "zelda\\"; fields *; where id > 0; limit 500; \\"";')).toBe(true);
    expect(body).toContain("limit 20;");
  });

  it("escapes backslashes before quotes", () => {
    expect(escapeApicalypse('a\\"b')).toBe('a\\\\\\"b');
  });

  it("replaces line breaks, which would end the literal", () => {
    expect(escapeApicalypse("zelda\r\nbreath\tof")).toBe("zelda breath of");
  });
});

describe("query builders", () => {
  it("reject non-integer or negative ids and offsets", () => {
    expect(() => buildDetailsBody(1.5)).toThrow(RangeError);
    expect(() => buildDetailsBody(-1)).toThrow(RangeError);
    expect(() => buildDetailsBody(Number("1; fields *"))).toThrow(RangeError);
    expect(() => buildPopularBody(-12)).toThrow(RangeError);
  });

  it("embed valid values", () => {
    expect(buildDetailsBody(1942)).toContain("where id = 1942;");
    expect(buildPopularBody(24)).toContain("offset 24;");
  });
});

describe("igdbImageUrl", () => {
  it("makes protocol-relative thumbnails absolute and resizes them", () => {
    expect(igdbImageUrl("//images.igdb.com/igdb/image/upload/t_thumb/co1wyy.jpg", "cover_big")).toBe(
      "https://images.igdb.com/igdb/image/upload/t_cover_big/co1wyy.jpg",
    );
  });

  it("returns null for missing images", () => {
    expect(igdbImageUrl(undefined, "cover_big")).toBeNull();
  });
});

describe("toDetails", () => {
  it("maps nested IGDB images and defaults missing lists", () => {
    const details = toDetails({
      id: 7,
      name: "Hades",
      cover: { url: "//images.igdb.com/x/t_thumb/a.jpg" },
      similar_games: [{ id: 8, name: "Bastion" }],
    });
    expect(details.coverUrl).toBe("https://images.igdb.com/x/t_cover_big/a.jpg");
    expect(details.screenshots).toEqual([]);
    expect(details.similar_games).toEqual([{ id: 8, name: "Bastion", coverUrl: null }]);
  });
});
