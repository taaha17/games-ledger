import { afterAll, beforeEach, inject } from "vitest";

process.env.DATABASE_URL = inject("databaseUrl");

const { prisma } = await import("@/lib/db");

beforeEach(async () => {
  await prisma.$executeRawUnsafe('TRUNCATE "Game", "User" CASCADE');
});

afterAll(async () => {
  await prisma.$disconnect();
});
