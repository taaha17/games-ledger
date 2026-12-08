import { NextResponse, type NextRequest } from "next/server";
import { getLibraryStats } from "@/lib/library";

/** GET /api/users/:userId/stats: status counts, average rating and top genres. */
export async function GET(_request: NextRequest, ctx: RouteContext<"/api/users/[userId]/stats">) {
  const { userId } = await ctx.params;
  return NextResponse.json(await getLibraryStats(userId));
}
