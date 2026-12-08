import { describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import type { GameSummary } from "@/lib/igdb";
import {
  getLibraryStats,
  LibraryError,
  listLibrary,
  removeLibraryEntry,
  saveLibraryEntry,
  toggleFavorite,
  updateProfile,
} from "@/lib/library";
import { libraryQuerySchema } from "@/lib/validation";

const alice = { userId: "user_alice", email: "alice@example.com" };
const bob = { userId: "user_bob", email: "bob@example.com" };

const igdbGame = (id: number, name: string, genres: string[] = []): GameSummary => ({
  id,
  name,
  coverUrl: `https://images.igdb.com/${id}.jpg`,
  genres: genres.map((g) => ({ name: g })),
  platforms: [{ name: "PC" }],
});

const query = (input: Record<string, string> = {}) => libraryQuerySchema.parse(input);

async function seed(userId: string, rows: { name: string; status?: "PLANNING" | "PLAYING" | "COMPLETED" | "DROPPED"; rating?: number; genres?: string; updatedAt?: Date }[]) {
  await prisma.user.upsert({ where: { id: userId }, update: {}, create: { id: userId, email: `${userId}@example.com` } });
  for (const [i, row] of rows.entries()) {
    await prisma.game.create({
      data: { userId, igdbId: i + 1, name: row.name, status: row.status, rating: row.rating, genres: row.genres },
    });
    if (row.updatedAt) {
      await prisma.$executeRaw`UPDATE "Game" SET "updatedAt" = ${row.updatedAt} WHERE "userId" = ${userId} AND "igdbId" = ${i + 1}`;
    }
  }
}

describe("saveLibraryEntry", () => {
  it("creates the user and stores IGDB metadata fetched on the server", async () => {
    const fetchGame = vi.fn(async (id: number) => igdbGame(id, "Hollow Knight", ["Platform", "Adventure"]));
    const result = await saveLibraryEntry(alice, { igdbId: 14593, status: "COMPLETED", rating: 100, review: "Great" }, fetchGame);

    expect(result).toEqual({ created: true });
    expect(fetchGame).toHaveBeenCalledWith(14593);
    const game = await prisma.game.findFirstOrThrow({ where: { userId: alice.userId } });
    expect(game).toMatchObject({ name: "Hollow Knight", genres: "Platform, Adventure", platforms: "PC", status: "COMPLETED", rating: 100 });
    expect(await prisma.user.count({ where: { id: alice.userId } })).toBe(1);
  });

  it("updates an existing entry without calling IGDB again", async () => {
    const fetchGame = vi.fn(async (id: number) => igdbGame(id, "Celeste"));
    await saveLibraryEntry(alice, { igdbId: 1, status: "PLAYING" }, fetchGame);
    const result = await saveLibraryEntry(alice, { igdbId: 1, status: "COMPLETED", rating: 90 }, fetchGame);

    expect(result).toEqual({ created: false });
    expect(fetchGame).toHaveBeenCalledTimes(1);
    expect(await prisma.game.findFirstOrThrow()).toMatchObject({ status: "COMPLETED", rating: 90 });
  });

  it("drops rating and review for games the user has not started", async () => {
    await saveLibraryEntry(alice, { igdbId: 1, status: "PLANNING", rating: 80, review: "hyped" }, async (id) => igdbGame(id, "Silksong"));
    expect(await prisma.game.findFirstOrThrow()).toMatchObject({ rating: null, review: null });
  });

  it("handles a double-click that adds the same game twice at once", async () => {
    // Hold both requests inside the IGDB fetch so neither has written before the other checked.
    let arrived = 0;
    let release!: () => void;
    const bothFetching = new Promise<void>((resolve) => (release = resolve));
    const fetchGame = async (id: number) => {
      if (++arrived === 2) release();
      await bothFetching;
      return igdbGame(id, "Outer Wilds");
    };
    const input = { igdbId: 5, status: "PLAYING" } as const;
    await Promise.all([saveLibraryEntry(alice, input, fetchGame), saveLibraryEntry(alice, input, fetchGame)]);
    expect(await prisma.game.count()).toBe(1);
  });

  it("refuses invalid input before touching the database", async () => {
    await expect(saveLibraryEntry(alice, { igdbId: 1, status: "COMPLETED", rating: 55 }, async () => null)).rejects.toThrow();
    expect(await prisma.user.count()).toBe(0);
  });

  it("reports games IGDB does not know", async () => {
    await expect(saveLibraryEntry(alice, { igdbId: 999, status: "PLAYING" }, async () => null)).rejects.toBeInstanceOf(LibraryError);
  });
});

describe("ownership", () => {
  it("lets users remove and favorite only their own entries", async () => {
    await seed(alice.userId, [{ name: "Doom" }]);
    const { id } = await prisma.game.findFirstOrThrow();

    expect(await removeLibraryEntry(bob.userId, id)).toBe(false);
    expect(await toggleFavorite(bob.userId, id)).toBeNull();
    expect(await prisma.game.findUniqueOrThrow({ where: { id } })).toMatchObject({ isFavorite: false });

    expect(await toggleFavorite(alice.userId, id)).toBe(true);
    expect(await toggleFavorite(alice.userId, id)).toBe(false);
    expect(await removeLibraryEntry(alice.userId, id)).toBe(true);
    expect(await prisma.game.count()).toBe(0);
  });
});

describe("listLibrary", () => {
  it("paginates with a stable order and reports totals", async () => {
    await seed(alice.userId, Array.from({ length: 5 }, (_, i) => ({ name: `Game ${i}` })));

    const page1 = await listLibrary(alice.userId, query({ sort: "name", pageSize: "2" }));
    const page3 = await listLibrary(alice.userId, query({ sort: "name", pageSize: "2", page: "3" }));

    expect(page1.items.map((g) => g.name)).toEqual(["Game 0", "Game 1"]);
    expect(page3.items.map((g) => g.name)).toEqual(["Game 4"]);
    expect(page1).toMatchObject({ total: 5, totalPages: 3, page: 1, pageSize: 2 });
  });

  it("filters by status and case-insensitive title search, with per-status counts for the search", async () => {
    await seed(alice.userId, [
      { name: "The Legend of Zelda: Breath of the Wild", status: "COMPLETED" },
      { name: "Zelda: Tears of the Kingdom", status: "PLAYING" },
      { name: "Elden Ring", status: "PLAYING" },
    ]);
    await seed(bob.userId, [{ name: "Zelda II", status: "PLAYING" }]);

    const result = await listLibrary(alice.userId, query({ q: "zELDA", status: "PLAYING" }));

    expect(result.items.map((g) => g.name)).toEqual(["Zelda: Tears of the Kingdom"]);
    expect(result.total).toBe(1);
    expect(result.counts).toEqual({ PLANNING: 0, PLAYING: 1, COMPLETED: 1, DROPPED: 0 });
  });

  it("sorts by rating with unrated games last, and by most recently updated by default", async () => {
    await seed(alice.userId, [
      { name: "A", rating: 60, updatedAt: new Date("2026-01-01") },
      { name: "B", updatedAt: new Date("2026-03-01") },
      { name: "C", rating: 100, updatedAt: new Date("2026-02-01") },
    ]);

    const byRating = await listLibrary(alice.userId, query({ sort: "rating" }));
    const byUpdated = await listLibrary(alice.userId, query());

    expect(byRating.items.map((g) => g.name)).toEqual(["C", "A", "B"]);
    expect(byUpdated.items.map((g) => g.name)).toEqual(["B", "C", "A"]);
    expect(typeof byUpdated.items[0].updatedAt).toBe("string");
  });
});

describe("getLibraryStats", () => {
  it("counts statuses, averages ratings in stars and ranks genres in SQL", async () => {
    await seed(alice.userId, [
      { name: "Hades", status: "COMPLETED", rating: 100, genres: "Role-playing (RPG), Indie, Hack and slash" },
      { name: "Dead Cells", status: "PLAYING", rating: 70, genres: "Platform, Indie" },
      { name: "Disco Elysium", status: "PLANNING", genres: "Role-playing (RPG), Adventure, Indie" },
    ]);
    await seed(bob.userId, [{ name: "Tetris", rating: 10, genres: "Puzzle" }]);

    const stats = await getLibraryStats(alice.userId);

    expect(stats.total).toBe(3);
    expect(stats.counts).toEqual({ PLANNING: 1, PLAYING: 1, COMPLETED: 1, DROPPED: 0 });
    expect(stats.averageRating).toBe(4.3); // (100 + 70) / 2 / 20 = 4.25 -> 4.3
    expect(stats.ratedCount).toBe(2);
    expect(stats.topGenres.slice(0, 2)).toEqual([
      { genre: "Indie", count: 3 },
      { genre: "Role-playing (RPG)", count: 2 },
    ]);
  });

  it("handles an empty library", async () => {
    expect(await getLibraryStats("nobody")).toEqual({
      total: 0,
      counts: { PLANNING: 0, PLAYING: 0, COMPLETED: 0, DROPPED: 0 },
      averageRating: null,
      ratedCount: 0,
      topGenres: [],
    });
  });
});

describe("updateProfile", () => {
  it("creates the profile row on first save and clears empty fields", async () => {
    await updateProfile(alice, { bio: "Hi", steamId: "alice" });
    await updateProfile(alice, { steamId: "" });
    expect(await prisma.user.findUniqueOrThrow({ where: { id: alice.userId } })).toMatchObject({ bio: "Hi", steamId: null, email: alice.email });
  });

  it("cannot be used to change protected columns", async () => {
    await updateProfile(alice, { bio: "Hi" });
    await expect(updateProfile(alice, { email: "x@example.com" } as never)).rejects.toThrow();
    expect(await prisma.user.findUniqueOrThrow({ where: { id: alice.userId } })).toMatchObject({ email: alice.email });
  });
});
