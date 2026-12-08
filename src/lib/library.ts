import "server-only";
import { prisma } from "@/lib/db";
import type { Game } from "@/generated/prisma/client";
import { GameStatus } from "@/generated/prisma/enums";
import { Prisma } from "@/generated/prisma/client";
import type { GameSummary } from "@/lib/igdb";
import {
  libraryEntryInputSchema,
  profileUpdateSchema,
  type LibraryEntryInput,
  type LibraryQuery,
  type ProfileUpdateInput,
} from "@/lib/validation";

/** Library entry as sent to the browser (plain JSON, ISO dates). */
export interface LibraryItem {
  id: string;
  igdbId: number;
  name: string;
  coverUrl: string | null;
  summary: string | null;
  genres: string | null;
  platforms: string | null;
  status: GameStatus;
  rating: number | null;
  review: string | null;
  isFavorite: boolean;
  userId: string;
  createdAt: string;
  updatedAt: string;
}

export function toLibraryItem(game: Game): LibraryItem {
  return {
    ...game,
    createdAt: game.createdAt.toISOString(),
    updatedAt: game.updatedAt.toISOString(),
  };
}

export type StatusCounts = Record<GameStatus, number>;

export interface LibraryPage {
  items: LibraryItem[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  /** Per-status counts for the current search, so filter tabs can show numbers. */
  counts: StatusCounts;
}

const ORDER_BY: Record<LibraryQuery["sort"], Prisma.GameOrderByWithRelationInput[]> = {
  updated: [{ updatedAt: "desc" }, { id: "asc" }],
  name: [{ name: "asc" }, { id: "asc" }],
  rating: [{ rating: { sort: "desc", nulls: "last" } }, { name: "asc" }, { id: "asc" }],
};

export async function listLibrary(userId: string, query: LibraryQuery): Promise<LibraryPage> {
  const searchWhere: Prisma.GameWhereInput = {
    userId,
    ...(query.q && { name: { contains: query.q, mode: "insensitive" } }),
  };
  const where: Prisma.GameWhereInput = { ...searchWhere, ...(query.status && { status: query.status }) };

  const [items, total, grouped] = await prisma.$transaction([
    prisma.game.findMany({
      where,
      orderBy: ORDER_BY[query.sort],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
    prisma.game.count({ where }),
    prisma.game.groupBy({ by: ["status"], where: searchWhere, _count: { _all: true }, orderBy: { status: "asc" } }),
  ]);

  const counts = emptyCounts();
  for (const row of grouped) counts[row.status] = row._count._all;

  return {
    items: items.map(toLibraryItem),
    page: query.page,
    pageSize: query.pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
    counts,
  };
}

function emptyCounts(): StatusCounts {
  return Object.fromEntries(Object.values(GameStatus).map((s) => [s, 0])) as StatusCounts;
}

export interface LibraryStats {
  total: number;
  counts: StatusCounts;
  /** Mean rating in stars (0.5-5), or null when nothing is rated. */
  averageRating: number | null;
  ratedCount: number;
  topGenres: { genre: string; count: number }[];
}

export async function getLibraryStats(userId: string): Promise<LibraryStats> {
  const [grouped, ratings, topGenres] = await prisma.$transaction([
    prisma.game.groupBy({ by: ["status"], where: { userId }, _count: { _all: true }, orderBy: { status: "asc" } }),
    prisma.game.aggregate({ where: { userId, rating: { not: null } }, _avg: { rating: true }, _count: { rating: true } }),
    // Genres are stored as a comma-separated snapshot from IGDB; split them in SQL to rank them.
    prisma.$queryRaw<{ genre: string; count: number }[]>`
      SELECT trim(g) AS genre, count(*)::int AS count
      FROM "Game", unnest(string_to_array("genres", ',')) AS g
      WHERE "userId" = ${userId} AND trim(g) <> ''
      GROUP BY trim(g)
      ORDER BY count DESC, genre ASC
      LIMIT 5`,
  ]);

  const counts = emptyCounts();
  let total = 0;
  for (const row of grouped) {
    counts[row.status] = row._count._all;
    total += row._count._all;
  }

  const avg = ratings._avg.rating;
  return {
    total,
    counts,
    averageRating: avg === null ? null : Math.round((avg / 20) * 10) / 10,
    ratedCount: ratings._count.rating,
    topGenres,
  };
}

export async function getFavorites(userId: string, take = 5): Promise<LibraryItem[]> {
  const games = await prisma.game.findMany({
    where: { userId, isFavorite: true },
    orderBy: { updatedAt: "desc" },
    take,
  });
  return games.map(toLibraryItem);
}

export async function getRecentReviews(userId: string, take = 3): Promise<LibraryItem[]> {
  const games = await prisma.game.findMany({
    where: { userId, review: { not: null } },
    orderBy: { updatedAt: "desc" },
    take,
  });
  return games.map(toLibraryItem);
}

export interface Account {
  userId: string;
  email: string;
}

async function ensureUser({ userId, email }: Account) {
  await prisma.user.upsert({
    where: { id: userId },
    update: { email },
    create: { id: userId, email },
  });
}

/**
 * Add a game to the user's library, or update the existing entry.
 * Game metadata comes from IGDB on the server, never from the client.
 */
export async function saveLibraryEntry(
  account: Account,
  input: LibraryEntryInput,
  fetchGame: (igdbId: number) => Promise<GameSummary | null>,
): Promise<{ created: boolean }> {
  const entry = libraryEntryInputSchema.parse(input);
  // Ratings and reviews only make sense once the user has played the game.
  const tracking = {
    status: entry.status,
    rating: entry.status === GameStatus.PLANNING ? null : entry.rating,
    review: entry.status === GameStatus.PLANNING ? null : entry.review,
  };

  await ensureUser(account);
  const where = { userId_igdbId: { userId: account.userId, igdbId: entry.igdbId } };

  const existing = await prisma.game.findUnique({ where, select: { id: true } });
  if (existing) {
    await prisma.game.update({ where, data: tracking });
    return { created: false };
  }

  const game = await fetchGame(entry.igdbId);
  if (!game) throw new LibraryError("Game not found on IGDB");

  // Upsert rather than create: a double-click can send two adds for the same game.
  await prisma.game.upsert({
    where,
    update: tracking,
    create: {
      userId: account.userId,
      igdbId: game.id,
      name: game.name,
      coverUrl: game.coverUrl,
      summary: game.summary ?? null,
      genres: game.genres?.map((g) => g.name).join(", ") || null,
      platforms: game.platforms?.map((p) => p.name).join(", ") || null,
      ...tracking,
    },
  });
  return { created: true };
}

/** Returns false when the entry does not exist or belongs to someone else. */
export async function removeLibraryEntry(userId: string, gameId: string): Promise<boolean> {
  const { count } = await prisma.game.deleteMany({ where: { id: gameId, userId } });
  return count > 0;
}

/** Flips the favorite flag in one statement. Returns the new value, or null if not found. */
export async function toggleFavorite(userId: string, gameId: string): Promise<boolean | null> {
  const rows = await prisma.$queryRaw<{ isFavorite: boolean }[]>`
    UPDATE "Game" SET "isFavorite" = NOT "isFavorite", "updatedAt" = now()
    WHERE "id" = ${gameId} AND "userId" = ${userId}
    RETURNING "isFavorite"`;
  return rows[0]?.isFavorite ?? null;
}

export async function updateProfile(account: Account, input: ProfileUpdateInput): Promise<void> {
  const data = profileUpdateSchema.parse(input);
  await prisma.user.upsert({
    where: { id: account.userId },
    update: data,
    create: { id: account.userId, email: account.email, ...data },
  });
}

/** An expected failure whose message is safe to show the user. */
export class LibraryError extends Error {}
