// Starts a local PostgreSQL 17 for development without Docker or a system install.
// Data persists in .local-db/. Stop with Ctrl+C.
import { existsSync } from "node:fs";
import EmbeddedPostgres from "embedded-postgres";

const PORT = Number(process.env.LOCAL_DB_PORT ?? 5432);
const dataDir = new URL("../.local-db", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const firstRun = !existsSync(dataDir);

const pg = new EmbeddedPostgres({
  databaseDir: dataDir,
  port: PORT,
  user: "postgres",
  password: "postgres",
  persistent: true,
  onLog: () => {},
});

if (firstRun) await pg.initialise();
await pg.start();
if (firstRun) await pg.createDatabase("games_ledger");

console.log(`PostgreSQL ready: postgresql://postgres:postgres@localhost:${PORT}/games_ledger`);

const stop = async () => {
  await pg.stop();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
