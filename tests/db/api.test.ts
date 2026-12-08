import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { GET as getLibrary } from "@/app/api/users/[userId]/library/route";
import { GET as getStats } from "@/app/api/users/[userId]/stats/route";
import { prisma } from "@/lib/db";

const ctx = (userId: string) => ({ params: Promise.resolve({ userId }) });
const request = (path: string) => new NextRequest(new URL(path, "http://localhost"));

describe("GET /api/users/:userId/library", () => {
  it("returns a JSON page", async () => {
    await prisma.user.create({
      data: { id: "u1", email: "u1@example.com", games: { create: [{ igdbId: 1, name: "Celeste", status: "COMPLETED" }] } },
    });

    const res = await getLibrary(request("/api/users/u1/library?status=COMPLETED&pageSize=10"), ctx("u1"));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toMatchObject({ total: 1, page: 1, pageSize: 10, items: [{ name: "Celeste", status: "COMPLETED" }] });
  });

  it("rejects invalid query parameters with 400 and field errors", async () => {
    const res = await getLibrary(request("/api/users/u1/library?page=0&sort=random"), ctx("u1"));
    const body = await res.json();

    expect(res.status).toBe(400);
    expect(Object.keys(body.issues).sort()).toEqual(["page", "sort"]);
  });
});

describe("GET /api/users/:userId/stats", () => {
  it("returns stats for an unknown user as an empty library", async () => {
    const res = await getStats(request("/api/users/ghost/stats"), ctx("ghost"));
    expect(await res.json()).toMatchObject({ total: 0, averageRating: null });
  });
});
