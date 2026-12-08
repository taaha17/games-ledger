import { readFileSync } from "node:fs";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";

// Databases created before migrations existed (via `prisma db push`) match 0_init.
// This replays the upgrade on such data to prove migration 1 keeps every row.
const migration = (name: string) => readFileSync(`prisma/migrations/${name}/migration.sql`, "utf8");
const DB = "games_ledger_upgrade";

let admin: pg.Client;
let db: pg.Client;

beforeAll(async () => {
  admin = new pg.Client({ connectionString: inject("databaseUrl") });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${DB}`);
  await admin.query(`CREATE DATABASE ${DB}`);
  const url = new URL(inject("databaseUrl"));
  url.pathname = `/${DB}`;
  db = new pg.Client({ connectionString: url.toString() });
  await db.connect();
});

afterAll(async () => {
  await db?.end();
  await admin?.query(`DROP DATABASE IF EXISTS ${DB}`);
  await admin?.end();
});

describe("migration 1_status_enum_rating_check on legacy data", () => {
  it("converts statuses, nulls out-of-range ratings and keeps every row", async () => {
    await db.query(migration("0_init"));
    await db.query(`INSERT INTO "User" (id, email) VALUES ('u1', 'u1@example.com')`);
    await db.query(`
      INSERT INTO "Game" (id, "igdbId", name, status, rating, "userId", "updatedAt") VALUES
        ('g1', 1, 'Completed with rating', 'COMPLETED', 80, 'u1', now()),
        ('g2', 2, 'Zero rating from old UI', 'PLAYING', 0, 'u1', now()),
        ('g3', 3, 'Odd rating', 'DROPPED', 45, 'u1', now()),
        ('g4', 4, 'Unknown status', 'WISHLIST', NULL, 'u1', now())`);

    await db.query(migration("1_status_enum_rating_check"));

    const { rows } = await db.query(`SELECT id, status::text, rating FROM "Game" ORDER BY id`);
    expect(rows).toEqual([
      { id: "g1", status: "COMPLETED", rating: 80 },
      { id: "g2", status: "PLAYING", rating: null },
      { id: "g3", status: "DROPPED", rating: null },
      { id: "g4", status: "PLANNING", rating: null },
    ]);

    await db.query(`DELETE FROM "User" WHERE id = 'u1'`);
    const { rows: left } = await db.query(`SELECT count(*)::int AS n FROM "Game"`);
    expect(left[0].n).toBe(0);
  });
});
