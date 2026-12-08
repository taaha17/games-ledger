import { z } from "zod";
import { GameStatus } from "@/generated/prisma/enums";

export const gameStatusSchema = z.enum(GameStatus);

/** Ratings are half-star steps stored as 10..100 (10 = 0.5 stars, 100 = 5 stars). */
export const ratingSchema = z.number().int().min(10).max(100).multipleOf(10);

export const igdbIdSchema = z.number().int().positive();

export const searchQuerySchema = z.string().trim().min(1).max(100);

export const libraryEntryInputSchema = z.object({
  igdbId: igdbIdSchema,
  status: gameStatusSchema,
  rating: ratingSchema.nullable().default(null),
  review: z
    .string()
    .trim()
    .max(2000)
    .nullable()
    .default(null)
    .transform((v) => (v ? v : null)),
});
export type LibraryEntryInput = z.input<typeof libraryEntryInputSchema>;

// A 1 MB image is ~1.37 M characters once base64-encoded.
const MAX_IMAGE_DATA_URL_LENGTH = 1_400_000;
const IMAGE_DATA_URL = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+=*$/;

const imageSchema = z
  .string()
  .max(MAX_IMAGE_DATA_URL_LENGTH, "Image must be smaller than 1 MB")
  .refine((v) => v === "" || IMAGE_DATA_URL.test(v), "Image must be a PNG, JPEG, WebP or GIF upload");

const handle = z.string().trim().max(100);

/** Empty form fields clear the stored value. */
function emptyToNull<T extends Record<string, string | undefined>>(data: T) {
  return Object.fromEntries(
    Object.entries(data).map(([key, value]) => [key, value === "" ? null : value]),
  ) as { [K in keyof T]: T[K] | null };
}

/** Only these fields can be changed by the profile form. Unknown keys are rejected. */
export const profileUpdateSchema = z
  .strictObject({
    bio: z.string().trim().max(500),
    avatarUrl: imageSchema,
    headerUrl: imageSchema,
    steamId: handle,
    psnId: handle,
    xboxGamertag: handle,
    nintendoFriendCode: handle,
    eaId: handle,
    ubisoftId: handle,
    gogId: handle,
    twitter: handle,
    instagram: handle,
    discord: handle,
    twitch: handle,
    youtube: handle,
  })
  .partial()
  .transform(emptyToNull);
export type ProfileUpdateInput = z.input<typeof profileUpdateSchema>;

export const LIBRARY_SORTS = ["updated", "name", "rating"] as const;
export const MAX_PAGE_SIZE = 48;

export const libraryQuerySchema = z.object({
  status: gameStatusSchema.optional(),
  q: z.string().trim().max(100).optional().transform((v) => v || undefined),
  sort: z.enum(LIBRARY_SORTS).default("updated"),
  // Bounded so OFFSET stays well inside PostgreSQL's integer range.
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(24),
});
export type LibraryQuery = z.output<typeof libraryQuerySchema>;
