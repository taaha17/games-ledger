# GamesLedger

[![CI](https://github.com/taaha17/games-ledger/actions/workflows/ci.yml/badge.svg)](https://github.com/taaha17/games-ledger/actions/workflows/ci.yml)

A full-stack web app for keeping track of the video games you play. Search any game through the IGDB database, add it to your library as *Plan to Play*, *Playing*, *Completed* or *Dropped*, rate it in half stars, write a short review, and share a public profile with your stats.

Built with **Next.js 16 (App Router)**, **TypeScript**, **PostgreSQL** with **Prisma ORM**, **Clerk** for sign-in and the **IGDB API** for game data.

| Home: search and popular games | Game details from IGDB |
| --- | --- |
| ![Home page with popular games](docs/screenshots/home.png) | ![Game details modal](docs/screenshots/game-details.png) |

## Features

- **Game search** across IGDB, plus a paged list of popular games.
- **Library tracking** with status, half-star rating (0.5 to 5) and a review per game.
- **Public profile** at `/u/<user>` with favorites, recent reviews, status counts, average rating and the user's top genres.
- **Library browser** on the profile: filter by status, search by title, sort by date, name or rating, and page through results. Backed by a JSON API, so filtering does not reload the page.
- **Profile customization**: avatar and banner upload, bio, gamer tags and social links.

## Architecture

```mermaid
flowchart LR
  Browser["Browser<br/>React 19 client components"]
  subgraph Next["Next.js 16 server"]
    Pages["Server components<br/>(pages)"]
    Actions["Server actions<br/>(mutations)"]
    API["Route handlers<br/>/api/users/:id/library, /stats"]
    Service["Library service<br/>src/lib/library.ts"]
    Validation["zod schemas<br/>src/lib/validation.ts"]
    IGDBClient["IGDB client<br/>src/lib/igdb.ts"]
  end
  Clerk[(Clerk)]
  PG[(PostgreSQL<br/>Prisma 7)]
  IGDB[(IGDB API)]

  Browser --> Pages & Actions & API
  Actions --> Validation --> Service
  API --> Validation
  Pages --> Service
  API --> Service
  Service --> PG
  Actions --> IGDBClient --> IGDB
  Pages & Actions -. session .-> Clerk
```

- **Reads** happen in server components or in the public route handlers. The profile page renders the first page of the library on the server; the library browser then calls `GET /api/users/:id/library` for other filters and pages.
- **Writes** go through server actions. Each action checks the Clerk session, validates its arguments with zod (server actions are public HTTP endpoints, so TypeScript types alone do not protect them), and calls the service layer. Every update or delete is scoped to the signed-in user's ID, so one user cannot change another user's entries.
- **Game metadata** is fetched from IGDB on the server when a game is added. The client only sends the IGDB ID and the user's own status, rating and review.
- **IGDB queries** use IGDB's own query language. User search text is escaped before it goes into a query, and IDs and offsets are checked to be integers.

### Data model

| Table | Purpose |
| --- | --- |
| `User` | One row per Clerk user: profile fields, gamer tags, social links. |
| `Game` | One row per game in a user's library: IGDB snapshot (name, cover, genres, platforms) plus `status` (enum), `rating`, `review`, `isFavorite`. Unique on `(userId, igdbId)`. |

The schema lives in [`prisma/schema.prisma`](prisma/schema.prisma) and changes only through migrations in [`prisma/migrations`](prisma/migrations). Beyond what Prisma models, the database enforces valid ratings with a `CHECK` constraint (10 to 100 in steps of 10), deletes a user's games with the user, and has an index on `(userId, status, updatedAt)` for the library queries.

### API

| Endpoint | Description |
| --- | --- |
| `GET /api/users/:userId/library` | Paged library. Query parameters: `status` (`PLANNING`, `PLAYING`, `COMPLETED`, `DROPPED`), `q` (title search, case-insensitive), `sort` (`updated`, `name`, `rating`), `page`, `pageSize` (max 48). Returns `items`, `total`, `totalPages` and a count per status for the current search. Invalid parameters return `400` with the errors per field. |
| `GET /api/users/:userId/stats` | Count per status, average rating in stars and the five most common genres. Genres are split and ranked in SQL (`unnest(string_to_array(...))`). |

## Tests and CI

```bash
npm test          # all tests
npm run test:unit # unit tests only, no database needed
```

- **Unit tests** cover the zod schemas and the IGDB query builder (escaping, ID checks, image URLs).
- **Integration tests** run against a real PostgreSQL database. They cover the library service (pagination, filters, sorting, stats, ownership checks, concurrent adds), the API route handlers, and the migrations themselves: one test checks that the migrations produce exactly `schema.prisma`, another replays the upgrade on data shaped like the original schema.
- Locally the tests start a temporary embedded PostgreSQL 17, so they need no Docker or database install. In CI they use a `postgres:17` service container.

[GitHub Actions](.github/workflows/ci.yml) runs lint, typecheck, the tests and a production build on every push and pull request, then builds the Docker image, starts it and calls the API.

## Running locally

Requirements: Node.js 20.19 or newer, a [Clerk](https://clerk.com) application and a [Twitch developer app](https://dev.twitch.tv/console/apps) for IGDB access.

1. Install dependencies (this also generates the Prisma client):
   ```bash
   npm install
   ```
2. Create `.env`:
   ```env
   DATABASE_URL=postgresql://postgres:postgres@localhost:5432/games_ledger
   NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_...
   CLERK_SECRET_KEY=sk_test_...
   IGDB_CLIENT_ID=...
   IGDB_CLIENT_SECRET=...
   ```
3. Start a database. Any PostgreSQL works (Neon, Docker, a local install). Without one, this starts an embedded PostgreSQL 17 that keeps its data in `.local-db/`:
   ```bash
   npm run db:local
   ```
4. Create the tables and start the app:
   ```bash
   npm run db:migrate
   npm run dev
   ```

Open http://localhost:3000.

### Upgrading a database created before migrations existed

Databases set up with the original `prisma db push` already match the first migration. Mark it as applied, then run the rest:

```bash
npx prisma migrate resolve --applied 0_init
npm run db:migrate
```

## Deployment

The app builds to a standalone Node.js server and ships with a [`Dockerfile`](Dockerfile):

```bash
docker build --build-arg NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_live_... -t games-ledger .
docker run -p 3000:3000 \
  -e DATABASE_URL -e CLERK_SECRET_KEY -e IGDB_CLIENT_ID -e IGDB_CLIENT_SECRET \
  games-ledger
```

Run `npm run db:migrate` against the production database before starting a new version.

To deploy on Vercel with a Neon database instead, import the repository, set the environment variables above, and add `npm run db:migrate` to the build command.

## Project structure

```
prisma/
  schema.prisma         data model
  migrations/           SQL migrations
src/
  app/
    actions.ts          server actions (validated mutations)
    api/users/[userId]/ JSON route handlers
    u/[userId]/         public profile page
  components/           React components
  lib/
    library.ts          database queries and business rules
    validation.ts       zod schemas shared by actions and routes
    igdb.ts             IGDB client and query builder
tests/
  unit/                 no database
  db/                   PostgreSQL integration tests
```
