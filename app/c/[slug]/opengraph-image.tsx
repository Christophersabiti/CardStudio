import { getCardBySlug } from "@/lib/cards";
import { brandedImage, loadCardImage, OG_CONTENT_TYPE, OG_SIZE, ogNotFound, ogResponse } from "@/lib/og";
import { cardShareName } from "@/lib/share";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;
export const alt = "Digital business card";

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const card = await getCardBySlug((await params).slug).catch(() => null);
  if (!card) return ogNotFound();
  const d = card.data;
  const photo = await loadCardImage(d.photo || d.logo, card.owner_id).catch(() => null);
  return ogResponse(
    await brandedImage({ title: cardShareName(d), subtitle: [d.title, d.organization].filter(Boolean).join(" · ") || d.tagline, photo }),
  );
}
