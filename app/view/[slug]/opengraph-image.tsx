import { publicQr } from "@/lib/qr-studio/server";
import { bannerImage, brandedImage, loadQrCover, OG_CONTENT_TYPE, OG_SIZE, ogNotFound, ogResponse } from "@/lib/og";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;
export const alt = "Shared with Card Studio";

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const q = await publicQr((await params).slug).catch(() => null);
  if (!q) return ogNotFound();
  const cover = q.data.cover ? await loadQrCover(q.data.cover, q.owner_id).catch(() => null) : null;
  if (cover) {
    try {
      return ogResponse(await bannerImage(cover));
    } catch {
      // Unreadable banner: fall through to the branded default.
    }
  }
  return ogResponse(await brandedImage({ title: q.data.title, subtitle: q.data.caption || q.data.description }));
}
