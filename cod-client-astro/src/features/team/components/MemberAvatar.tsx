import { Initial } from "@/components/ui";
import { useMemberPhotos } from "@/features/team/photos";

/** A team member's photo, or their initial, where only their id and name are known. */
export function MemberAvatar({ userId, name, className }: { userId: string | null | undefined; name: string; className?: string }) {
  const photos = useMemberPhotos();
  return <Initial name={name} photo={userId ? photos.get(userId) : null} className={className} />;
}
