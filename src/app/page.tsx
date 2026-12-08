import GameSearch from "@/components/game-search";

export default function Home() {
  return (
    <div className="flex justify-center min-h-screen px-4 pt-12 pb-20 sm:px-8 sm:pt-16 font-[family-name:var(--font-geist-sans)]">
      <main className="flex flex-col gap-8 items-center w-full max-w-4xl">
        <div className="text-center">
          <h1 className="text-4xl font-bold mb-2 text-balance">Track every game you play</h1>
          <p className="text-lg text-gray-600 dark:text-gray-400 text-balance">
            Search any game, log it as playing, completed or dropped, and share your library.
          </p>
        </div>

        <GameSearch />
      </main>
    </div>
  );
}
