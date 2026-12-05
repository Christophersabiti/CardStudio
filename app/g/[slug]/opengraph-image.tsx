import { getGroupBySlug } from "@/lib/groups";
import { brandedImage, OG_CONTENT_TYPE, OG_SIZE, ogNotFound, ogResponse } from "@/lib/og";
import { groupShareDescription } from "@/lib/share";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;
export const alt = "Team contacts";

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const group = await getGroupBySlug((await params).slug).catch(() => null);
  if (!group) return ogNotFound();
  return ogResponse(await brandedImage({ title: group.data.name || group.data.organization, subtitle: groupShareDescription(group.data) }));
}
