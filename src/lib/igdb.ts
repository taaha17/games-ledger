import "server-only";

const IGDB_GAMES_URL = "https://api.igdb.com/v4/games";
const TWITCH_TOKEN_URL = "https://id.twitch.tv/oauth2/token";

type Named = { name: string };
type IgdbImage = { url?: string };

/** Raw shape of the IGDB fields this app requests. */
export interface IgdbGame {
  id: number;
  name: string;
  summary?: string;
  first_release_date?: number;
  cover?: IgdbImage;
  genres?: Named[];
  platforms?: Named[];
  screenshots?: IgdbImage[];
  similar_games?: { id: number; name: string; cover?: IgdbImage }[];
  rating?: number;
  aggregated_rating?: number;
  involved_companies?: { company: Named }[];
}

/** IGDB game with absolute, correctly sized image URLs, as sent to the UI. */
export interface GameSummary {
  id: number;
  name: string;
  summary?: string;
  first_release_date?: number;
  coverUrl: string | null;
  genres?: Named[];
  platforms?: Named[];
}

export interface GameDetails extends GameSummary {
  screenshots: { url: string | null }[];
  similar_games: { id: number; name: string; coverUrl: string | null }[];
  rating?: number;
  aggregated_rating?: number;
  involved_companies?: { company: Named }[];
}

const SUMMARY_FIELDS = "name, cover.url, first_release_date, summary, genres.name, platforms.name";

/**
 * IGDB returns protocol-relative thumbnail URLs ("//images.igdb.com/.../t_thumb/x.jpg").
 * Swap in the requested size and make them absolute.
 */
export function igdbImageUrl(url: string | undefined, size: "cover_big" | "screenshot_med"): string | null {
  if (!url) return null;
  const sized = url.replace("t_thumb", `t_${size}`);
  return sized.startsWith("//") ? `https:${sized}` : sized;
}

/** Escape a user string for use inside a double-quoted Apicalypse literal. */
export function escapeApicalypse(value: string): string {
  return value
    // Line breaks and other control characters are not valid inside the literal.
    .replace(/[\u0000-\u001f]+/g, " ")
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"');
}

export function buildSearchBody(query: string): string {
  return `search "${escapeApicalypse(query)}"; fields ${SUMMARY_FIELDS}; where cover != null; limit 20;`;
}

export function buildPopularBody(offset: number): string {
  if (!Number.isInteger(offset) || offset < 0) throw new RangeError("offset must be a non-negative integer");
  return `fields ${SUMMARY_FIELDS}, total_rating_count; where cover != null & total_rating_count > 20; sort total_rating_count desc; limit 12; offset ${offset};`;
}

export function buildDetailsBody(gameId: number): string {
  if (!Number.isInteger(gameId) || gameId <= 0) throw new RangeError("gameId must be a positive integer");
  return `fields ${SUMMARY_FIELDS}, screenshots.url, similar_games.name, similar_games.cover.url, rating, aggregated_rating, involved_companies.company.name; where id = ${gameId};`;
}

export function toSummary(game: IgdbGame): GameSummary {
  return {
    id: game.id,
    name: game.name,
    summary: game.summary,
    first_release_date: game.first_release_date,
    coverUrl: igdbImageUrl(game.cover?.url, "cover_big"),
    genres: game.genres,
    platforms: game.platforms,
  };
}

export function toDetails(game: IgdbGame): GameDetails {
  return {
    ...toSummary(game),
    screenshots: (game.screenshots ?? []).map((s) => ({ url: igdbImageUrl(s.url, "screenshot_med") })),
    similar_games: (game.similar_games ?? []).map((s) => ({
      id: s.id,
      name: s.name,
      coverUrl: igdbImageUrl(s.cover?.url, "cover_big"),
    })),
    rating: game.rating,
    aggregated_rating: game.aggregated_rating,
    involved_companies: game.involved_companies,
  };
}

let accessToken: string | null = null;
let tokenExpiresAt = 0;

async function getAccessToken(): Promise<string> {
  const now = Date.now();
  if (accessToken && now < tokenExpiresAt) return accessToken;

  const { IGDB_CLIENT_ID, IGDB_CLIENT_SECRET } = process.env;
  if (!IGDB_CLIENT_ID || !IGDB_CLIENT_SECRET) {
    throw new Error("IGDB_CLIENT_ID and IGDB_CLIENT_SECRET must be set");
  }

  const params = new URLSearchParams({
    client_id: IGDB_CLIENT_ID,
    client_secret: IGDB_CLIENT_SECRET,
    grant_type: "client_credentials",
  });
  const response = await fetch(`${TWITCH_TOKEN_URL}?${params}`, { method: "POST" });
  if (!response.ok) throw new Error(`IGDB token request failed (${response.status})`);

  const data = (await response.json()) as { access_token: string; expires_in: number };
  accessToken = data.access_token;
  // Refresh a minute early so a token never expires mid-request.
  tokenExpiresAt = now + (data.expires_in - 60) * 1000;
  return accessToken;
}

async function queryGames(body: string): Promise<IgdbGame[]> {
  const token = await getAccessToken();
  const response = await fetch(IGDB_GAMES_URL, {
    method: "POST",
    headers: {
      "Client-ID": process.env.IGDB_CLIENT_ID!,
      Authorization: `Bearer ${token}`,
    },
    body,
  });
  if (!response.ok) throw new Error(`IGDB request failed (${response.status})`);
  return (await response.json()) as IgdbGame[];
}

export async function searchGames(query: string): Promise<GameSummary[]> {
  return (await queryGames(buildSearchBody(query))).map(toSummary);
}

export async function getPopularGames(offset = 0): Promise<GameSummary[]> {
  return (await queryGames(buildPopularBody(offset))).map(toSummary);
}

export async function getGameDetails(gameId: number): Promise<GameDetails | null> {
  const [game] = await queryGames(buildDetailsBody(gameId));
  return game ? toDetails(game) : null;
}
