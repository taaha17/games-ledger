import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import type { TestProject } from "vitest/node";

declare module "vitest" {
  export interface ProvidedContext {
    databaseUrl: string;
  }
}

const PORT = 54329;

/**
 * Integration tests run against real PostgreSQL. CI passes TEST_DATABASE_URL
 * (a service container); locally we start a throwaway embedded Postgres 17.
 * Either way the schema is created by `prisma migrate deploy`, so the
 * committed migrations are exercised on every run.
 */
export default async function setup(project: TestProject) {
  let databaseUrl = process.env.TEST_DATABASE_URL;
  let pg: EmbeddedPostgres | undefined;
  let dataDir: string | undefined;

  if (!databaseUrl) {
    dataDir = mkdtempSync(path.join(tmpdir(), "gl-pg-"));
    pg = new EmbeddedPostgres({
      databaseDir: dataDir,
      port: PORT,
      user: "postgres",
      password: "postgres",
      persistent: false,
      onLog: () => {},
    });
    await pg.initialise();
    await pg.start();
    await pg.createDatabase("games_ledger_test");
    databaseUrl = `postgresql://postgres:postgres@localhost:${PORT}/games_ledger_test`;
  }

  execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"], {
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: "pipe",
  });

  project.provide("databaseUrl", databaseUrl);

  return async () => {
    if (pg) await pg.stop();
    if (dataDir) rmSync(dataDir, { recursive: true, force: true });
  };
}
