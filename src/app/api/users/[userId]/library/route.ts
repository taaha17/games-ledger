import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { listLibrary } from "@/lib/library";
import { libraryQuerySchema } from "@/lib/validation";

/**
 * GET /api/users/:userId/library?status=COMPLETED&q=zelda&sort=rating&page=2&pageSize=24
 * Public, paginated view of a user's library (profiles are public).
 */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/users/[userId]/library">) {
  const { userId } = await ctx.params;
  const parsed = libraryQuerySchema.safeParse(Object.fromEntries(request.nextUrl.searchParams));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid query", issues: z.flattenError(parsed.error).fieldErrors },
      { status: 400 },
    );
  }
  return NextResponse.json(await listLibrary(userId, parsed.data));
}
