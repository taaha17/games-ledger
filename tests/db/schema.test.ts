import { execFileSync } from "node:child_process";
import { describe, expect, inject, it } from "vitest";
import { prisma } from "@/lib/db";

describe("migrations", () => {
  it("produce exactly the schema in schema.prisma", () => {
    const out = execFileSync(
      process.execPath,
      [
        "node_modules/prisma/build/index.js",
        "migrate", "diff",
        "--from-config-datasource",
        "--to-schema", "prisma/schema.prisma",
        "--exit-code",
      ],
      { env: { ...process.env, DATABASE_URL: inject("databaseUrl") }, encoding: "utf8" },
    );
    expect(out).toMatch(/No difference detected|empty migration/i);
  });

  it("rejects ratings outside 10..100 half-star steps at the database level", async () => {
    await prisma.user.create({ data: { id: "u1", email: "u1@example.com" } });
    const base = { igdbId: 1, name: "Celeste", userId: "u1" };
    await expect(prisma.game.create({ data: { ...base, rating: 0 } })).rejects.toThrow();
    await expect(prisma.game.create({ data: { ...base, rating: 45 } })).rejects.toThrow();
    await expect(prisma.game.create({ data: { ...base, rating: 90 } })).resolves.toMatchObject({ rating: 90 });
  });
});
