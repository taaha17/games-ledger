"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Loader2, Search } from "lucide-react";
import GameDetailsModal from "./game-details-modal";
import type { GameStatus } from "@/generated/prisma/enums";
import type { LibraryItem, LibraryPage } from "@/lib/library";
import type { LibraryQuery } from "@/lib/validation";

interface ProfileGameGridProps {
  userId: string;
  initialPage: LibraryPage;
  isOwner: boolean;
  /** Bumped by the parent when the library changed elsewhere on the page. */
  refreshSignal: number;
}

type Sort = LibraryQuery["sort"];

const TABS: { id: GameStatus | "ALL"; label: string }[] = [
  { id: "ALL", label: "All" },
  { id: "PLAYING", label: "Playing" },
  { id: "COMPLETED", label: "Completed" },
  { id: "PLANNING", label: "Plan to Play" },
  { id: "DROPPED", label: "Dropped" },
];

const GRID_CLASS = [
  "grid-cols-4 sm:grid-cols-6 md:grid-cols-8",
  "grid-cols-3 sm:grid-cols-4 md:grid-cols-5",
  "grid-cols-2 sm:grid-cols-3 md:grid-cols-4",
];

const SIZE_LABELS = ["Small", "Medium", "Large"];

export default function ProfileGameGrid({ userId, initialPage, isOwner, refreshSignal }: ProfileGameGridProps) {
  const router = useRouter();
  const [data, setData] = useState(initialPage);
  const [status, setStatus] = useState<GameStatus | "ALL">("ALL");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("updated");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [cardSize, setCardSize] = useState(1);
  const [selectedGame, setSelectedGame] = useState<LibraryItem | null>(null);
  const isFirstRender = useRef(true);

  // Debounce typing so each keystroke does not hit the API.
  useEffect(() => {
    const next = search.trim();
    if (next === query) return;
    const t = setTimeout(() => {
      setQuery(next);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search, query]);

  // Removing the only game on the last page leaves that page empty: step back one.
  if (data.total > 0 && data.page > data.totalPages && page === data.page) {
    setPage(data.totalPages);
  }

  useEffect(() => {
    // The server already rendered page 1 with the default filters.
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    const params = new URLSearchParams({ sort, page: String(page), pageSize: String(initialPage.pageSize) });
    if (status !== "ALL") params.set("status", status);
    if (query) params.set("q", query);

    const controller = new AbortController();
    setLoading(true);
    setError(null);
    fetch(`/api/users/${encodeURIComponent(userId)}/library?${params}`, { signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw new Error(`Request failed (${res.status})`);
        return res.json() as Promise<LibraryPage>;
      })
      .then(setData)
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError("Could not load this page of the library.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [userId, status, query, sort, page, reloadKey, refreshSignal, initialPage.pageSize]);

  const totalForSearch = Object.values(data.counts).reduce((a, b) => a + b, 0);

  return (
    <div className="w-full">
      <div className="flex flex-col gap-4 mb-6">
        <div role="tablist" aria-label="Filter by status" className="flex flex-wrap gap-2">
          {TABS.map((tab) => {
            const count = tab.id === "ALL" ? totalForSearch : data.counts[tab.id];
            const active = status === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setStatus(tab.id);
                  setPage(1);
                }}
                className={`px-3 py-1.5 rounded-full text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500 ${
                  active ? "bg-zinc-100 text-zinc-900" : "bg-zinc-800 text-zinc-400 hover:text-zinc-100"
                }`}
              >
                {tab.label} <span className="tabular-nums opacity-70">{count}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-col sm:flex-row gap-3 sm:items-center">
          <label className="relative flex-1">
            <span className="sr-only">Search this library</span>
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" aria-hidden />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by title"
              maxLength={100}
              className="w-full pl-9 pr-3 py-2 rounded-lg bg-zinc-900 border border-zinc-700 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-blue-500"
            />
          </label>

          <div className="flex items-center gap-3">
            <select
              value={sort}
              aria-label="Sort games by"
              onChange={(e) => {
                setSort(e.target.value as Sort);
                setPage(1);
              }}
              className="p-2 rounded-lg border border-zinc-700 bg-zinc-900 text-sm text-zinc-100"
            >
              <option value="updated">Recently updated</option>
              <option value="name">Name</option>
              <option value="rating">Rating</option>
            </select>

            <div className="flex items-center gap-1 bg-zinc-800 rounded-lg p-1" role="group" aria-label="Card size">
              {SIZE_LABELS.map((label, i) => (
                <button
                  key={label}
                  onClick={() => setCardSize(i)}
                  aria-pressed={cardSize === i}
                  title={label}
                  className={`px-2 py-1 rounded text-xs ${cardSize === i ? "bg-zinc-600 text-white" : "text-zinc-400 hover:text-zinc-100"}`}
                >
                  {label[0]}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="relative min-h-[200px]" aria-busy={loading}>
        {loading && (
          <div className="absolute inset-0 z-10 flex items-start justify-center pt-16 bg-[#202020]/60">
            <Loader2 className="w-6 h-6 animate-spin text-zinc-400" aria-label="Loading" />
          </div>
        )}

        {error ? (
          <p className="py-16 text-center text-sm text-red-400">{error}</p>
        ) : data.items.length === 0 ? (
          <p className="py-16 text-center text-sm text-zinc-500">
            {query || status !== "ALL"
              ? "No games match these filters."
              : isOwner
                ? "Your library is empty. Search for a game on the home page to add it."
                : "This library is empty."}
          </p>
        ) : (
          <ul className={`grid gap-4 w-full ${GRID_CLASS[cardSize]}`}>
            {data.items.map((game) => (
              <li key={game.id}>
                <button
                  onClick={() => setSelectedGame(game)}
                  className="w-full text-left flex flex-col rounded-lg border border-zinc-800 bg-zinc-900/50 overflow-hidden shadow-sm hover:shadow-md transition-all hover:scale-[1.02] group focus-visible:outline-2 focus-visible:outline-blue-500"
                >
                  <div className="relative aspect-[3/4] w-full bg-zinc-800">
                    {game.coverUrl ? (
                      <Image src={game.coverUrl} alt="" fill sizes="(min-width: 768px) 160px, 30vw" className="object-cover" />
                    ) : (
                      <div className="flex items-center justify-center h-full text-zinc-500 text-xs">No Image</div>
                    )}
                    {game.rating !== null && (
                      <div className="absolute top-1 right-1 bg-yellow-500 text-black font-bold text-[10px] px-1.5 py-0.5 rounded shadow-sm">
                        ★ {game.rating / 20}
                      </div>
                    )}
                  </div>
                  {cardSize > 0 ? (
                    <div className="p-3 flex flex-col gap-1 flex-1">
                      <h4 className="font-bold text-sm leading-tight line-clamp-2 text-zinc-100 group-hover:text-blue-400 transition-colors">
                        {game.name}
                      </h4>
                      {game.review && (
                        <p className="text-xs text-zinc-400 line-clamp-1 italic">&ldquo;{game.review}&rdquo;</p>
                      )}
                    </div>
                  ) : (
                    <span className="sr-only">{game.name}</span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {data.totalPages > 1 && (
        <nav className="flex items-center justify-between mt-6 text-sm text-zinc-400" aria-label="Library pages">
          <button
            onClick={() => setPage((p) => p - 1)}
            disabled={page <= 1 || loading}
            className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <ChevronLeft className="w-4 h-4" aria-hidden /> Previous
          </button>
          <span className="tabular-nums">
            Page {data.page} of {data.totalPages} · {data.total} games
          </span>
          <button
            onClick={() => setPage((p) => p + 1)}
            disabled={page >= data.totalPages || loading}
            className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Next <ChevronRight className="w-4 h-4" aria-hidden />
          </button>
        </nav>
      )}

      {selectedGame && (
        <GameDetailsModal
          game={selectedGame}
          onClose={(changed) => {
            setSelectedGame(null);
            if (changed) {
              setReloadKey((k) => k + 1);
              router.refresh();
            }
          }}
        />
      )}
    </div>
  );
}
