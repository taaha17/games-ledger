import { auth, clerkClient } from "@clerk/nextjs/server";
import { notFound } from "next/navigation";
import ProfileView from "@/components/profile-view";
import { prisma } from "@/lib/db";
import { getFavorites, getLibraryStats, getRecentReviews, listLibrary } from "@/lib/library";
import { libraryQuerySchema } from "@/lib/validation";

export default async function PublicProfilePage({ params }: PageProps<"/u/[userId]">) {
  const { userId } = await params;
  const { userId: currentUserId } = await auth();

  let clerkUser;
  try {
    const client = await clerkClient();
    clerkUser = await client.users.getUser(userId);
  } catch {
    notFound();
  }

  const [profile, stats, favorites, recentReviews, firstPage] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, omit: { email: true } }),
    getLibraryStats(userId),
    getFavorites(userId),
    getRecentReviews(userId),
    listLibrary(userId, libraryQuerySchema.parse({})),
  ]);

  return (
    <ProfileView
      user={{
        id: clerkUser.id,
        imageUrl: clerkUser.imageUrl,
        fullName: clerkUser.fullName,
        username: clerkUser.username,
      }}
      profile={profile}
      stats={stats}
      favorites={favorites}
      recentReviews={recentReviews}
      firstPage={firstPage}
      isOwner={currentUserId === userId}
    />
  );
}
