"use server";

import { auth, currentUser } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getGameDetails, getPopularGames, searchGames, type GameDetails, type GameSummary } from "@/lib/igdb";
import {
  LibraryError,
  removeLibraryEntry,
  saveLibraryEntry,
  toggleFavorite as toggleFavoriteEntry,
  updateProfile as updateProfileEntry,
  type Account,
} from "@/lib/library";
import {
  igdbIdSchema,
  searchQuerySchema,
  type LibraryEntryInput,
  type ProfileUpdateInput,
} from "@/lib/validation";

// Server actions are public HTTP endpoints: every argument is validated at runtime,
// regardless of its TypeScript type.

export type ActionResult<T = object> = ({ success: true } & T) | { success?: never; error: string };

export async function searchGamesAction(query: string): Promise<GameSummary[]> {
  const parsed = searchQuerySchema.safeParse(query);
  if (!parsed.success) return [];
  try {
    return await searchGames(parsed.data);
  } catch (error) {
    console.error("IGDB search failed:", error);
    return [];
  }
}

export async function getPopularGamesAction(offset = 0): Promise<GameSummary[]> {
  const parsed = z.number().int().min(0).max(500).safeParse(offset);
  if (!parsed.success) return [];
  try {
    return await getPopularGames(parsed.data);
  } catch (error) {
    console.error("IGDB popular games failed:", error);
    return [];
  }
}

export async function getGameDetailsAction(igdbId: number): Promise<GameDetails | null> {
  const parsed = igdbIdSchema.safeParse(igdbId);
  if (!parsed.success) return null;
  try {
    return await getGameDetails(parsed.data);
  } catch (error) {
    console.error("IGDB details failed:", error);
    return null;
  }
}

async function requireAccount(): Promise<Account | null> {
  const { userId } = await auth();
  if (!userId) return null;
  const user = await currentUser();
  const email = user?.primaryEmailAddress?.emailAddress ?? user?.emailAddresses[0]?.emailAddress;
  return { userId, email: email ?? `${userId}@users.invalid` };
}

function revalidateLibrary(userId: string) {
  revalidatePath("/");
  revalidatePath(`/u/${userId}`);
}

function toError(error: unknown, fallback: string): { error: string } {
  if (error instanceof z.ZodError) return { error: error.issues[0]?.message ?? "Invalid input" };
  if (error instanceof LibraryError) return { error: error.message };
  console.error(fallback, error);
  return { error: fallback };
}

export async function addToLibrary(input: LibraryEntryInput): Promise<ActionResult<{ created: boolean }>> {
  const account = await requireAccount();
  if (!account) return { error: "You must be signed in to add games." };
  try {
    const { created } = await saveLibraryEntry(account, input, getGameDetails);
    revalidateLibrary(account.userId);
    return { success: true, created };
  } catch (error) {
    return toError(error, "Could not save the game. Please try again.");
  }
}

export async function removeFromLibrary(gameId: string): Promise<ActionResult> {
  const { userId } = await auth();
  if (!userId) return { error: "You must be signed in to remove games." };
  if (typeof gameId !== "string") return { error: "Invalid game." };
  try {
    if (!(await removeLibraryEntry(userId, gameId))) return { error: "Game not found." };
    revalidateLibrary(userId);
    return { success: true };
  } catch (error) {
    return toError(error, "Could not remove the game.");
  }
}

export async function toggleFavorite(gameId: string): Promise<ActionResult<{ isFavorite: boolean }>> {
  const { userId } = await auth();
  if (!userId) return { error: "You must be signed in." };
  if (typeof gameId !== "string") return { error: "Invalid game." };
  try {
    const isFavorite = await toggleFavoriteEntry(userId, gameId);
    if (isFavorite === null) return { error: "Game not found." };
    revalidateLibrary(userId);
    return { success: true, isFavorite };
  } catch (error) {
    return toError(error, "Could not update favorites.");
  }
}

export async function updateProfile(input: ProfileUpdateInput): Promise<ActionResult> {
  const account = await requireAccount();
  if (!account) return { error: "You must be signed in." };
  try {
    await updateProfileEntry(account, input);
    revalidateLibrary(account.userId);
    return { success: true };
  } catch (error) {
    return toError(error, "Could not update your profile.");
  }
}
