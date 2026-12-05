import "server-only";
import sharp from "sharp";
import { z } from "zod";
import { activeBrand } from "@/lib/brand";
import { loadOutlineFonts, textPath, wrapText } from "@/lib/outline-text";
import { createAdminClient } from "@/lib/supabase/server";
import { QR_BUCKET } from "@/lib/qr-studio/assets";

// Social link previews (WhatsApp, Facebook, LinkedIn, X, Slack). WhatsApp drops
// images over roughly 300 KB and WebP support varies between crawlers, so every
// preview is a 1200×630 JPEG kept under that budget.

export const OG_SIZE = { width: 1200, height: 630 };
export const OG_CONTENT_TYPE = "image/jpeg";
const BUDGET = 290_000;
const MEDIA_BUCKET = "card-studio-private";

async function jpeg(img: ReturnType<typeof sharp>) {
  const raw = await img.flatten({ background: "#ffffff" }).png().toBuffer();
  let out = Buffer.alloc(0);
  for (const quality of [82, 72, 62, 52]) {
    out = await sharp(raw).jpeg({ quality, mozjpeg: true }).toBuffer();
    if (out.length <= BUDGET) break;
  }
  return out;
}

/**
 * An uploaded banner. Close to the preview's 1.91:1 shape it fills the frame;
 * otherwise the whole banner is fitted over a blurred copy of itself, so text
 * near the banner's edges is never cropped away.
 */
export async function bannerImage(cover: Buffer) {
  const { width: W, height: H } = OG_SIZE;
  const src = sharp(cover).rotate();
  const meta = await src.metadata();
  const ratio = meta.width && meta.height ? (meta.autoOrient?.width ?? meta.width) / (meta.autoOrient?.height ?? meta.height) : W / H;
  if (Math.abs(ratio / (W / H) - 1) <= 0.08) return jpeg(src.clone().resize(W, H, { fit: "cover" }));
  const [backdrop, front] = await Promise.all([
    src.clone().resize(W, H, { fit: "cover" }).blur(28).modulate({ brightness: 0.85 }).png().toBuffer(),
    src.clone().resize(W, H, { fit: "inside" }).png().toBuffer(),
  ]);
  return jpeg(sharp(backdrop).composite([{ input: front, gravity: "center" }]));
}

/** Branded fallback: title, subtitle and an optional round photo. */
export async function brandedImage({ title, subtitle, photo }: { title: string; subtitle?: string; photo?: Buffer | null }) {
  const { regular, bold } = await loadOutlineFonts();
  const { width: W, height: H } = OG_SIZE;
  const c = activeBrand.colors;
  let avatar = "";
  let left = 96;
  if (photo) {
    try {
      const d = 300;
      const round = await sharp(photo)
        .rotate()
        .resize(d, d, { fit: "cover" })
        .composite([{ input: Buffer.from(`<svg width="${d}" height="${d}"><circle cx="${d / 2}" cy="${d / 2}" r="${d / 2}"/></svg>`), blend: "dest-in" }])
        .png()
        .toBuffer();
      avatar = `<circle cx="${96 + d / 2}" cy="${H / 2 - 20}" r="${d / 2 + 8}" fill="#ffffff" fill-opacity="0.18"/><image x="96" y="${H / 2 - 20 - d / 2}" width="${d}" height="${d}" href="data:image/png;base64,${round.toString("base64")}"/>`;
      left = 96 + d + 64;
    } catch {
      avatar = "";
    }
  }
  const maxWidth = W - left - 96;
  const titleSize = 68;
  const titles = wrapText(bold, title || activeBrand.name, titleSize, maxWidth, 3);
  const subs = subtitle?.trim() ? wrapText(regular, subtitle, 34, maxWidth, 2) : [];
  const block = titles.length * 80 + (subs.length ? 24 + subs.length * 46 : 0);
  let y = (H - 70) / 2 - block / 2 + 60;
  let text = "";
  for (const line of titles) {
    text += textPath(bold, line, { x: left, y, size: titleSize, fill: "#ffffff" });
    y += 80;
  }
  y += subs.length ? 24 - 80 + 46 : 0;
  for (const line of subs) {
    text += textPath(regular, line, { x: left, y, size: 34, fill: "#ffffff", anchor: "start" });
    y += 46;
  }
  const footer = textPath(bold, activeBrand.name, { x: 96, y: H - 44, size: 28, fill: "#ffffff" });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c.secondary}"/><stop offset="1" stop-color="${c.secondaryDeep}"/></linearGradient></defs>
<rect width="${W}" height="${H}" fill="url(#g)"/>
<circle cx="${W - 60}" cy="70" r="220" fill="${c.primary}" fill-opacity="0.22"/>
<rect x="0" y="${H - 12}" width="${W}" height="12" fill="${c.accent}"/>
${avatar}${text}${footer}</svg>`;
  return jpeg(sharp(Buffer.from(svg)));
}

export function ogResponse(body: Buffer) {
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": OG_CONTENT_TYPE,
      // Short shared cache so unpublishing stops serving the image soon after.
      "Cache-Control": "public, max-age=300, s-maxage=3600, stale-while-revalidate=600",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export const ogNotFound = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "private, no-store" } });

const qrAssetRef = /^\/api\/qr-assets\/([0-9a-f-]{36})$/;
/** A published QR's uploaded cover. Must belong to the QR's owner and be a ready image. */
export async function loadQrCover(ref: string, ownerId: string): Promise<Buffer | null> {
  const id = qrAssetRef.exec(ref)?.[1];
  if (!id || !z.uuid().safeParse(id).success) return null;
  const c = createAdminClient();
  const r = await c.from("qr_assets").select("path").eq("id", id).eq("owner_id", ownerId).eq("kind", "image").eq("state", "ready").maybeSingle();
  if (r.error || !r.data) return null;
  const file = await c.storage.from(QR_BUCKET).download(r.data.path);
  return file.error || !file.data ? null : Buffer.from(await file.data.arrayBuffer());
}

const mediaRef = /^\/api\/media\/([0-9a-f-]{36})$/;
/** A published card's photo: legacy data URL, or private media owned by the card's owner. */
export async function loadCardImage(value: string, ownerId: string | null): Promise<Buffer | null> {
  if (!value) return null;
  const data = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(value);
  if (data) return Buffer.from(data[2], "base64");
  const id = mediaRef.exec(value)?.[1];
  if (!id || !ownerId || !z.uuid().safeParse(id).success) return null;
  const c = createAdminClient();
  const r = await c.from("card_studio_media").select("path").eq("id", id).eq("owner_id", ownerId).maybeSingle();
  if (r.error || !r.data) return null;
  const file = await c.storage.from(MEDIA_BUCKET).download(r.data.path);
  return file.error || !file.data ? null : Buffer.from(await file.data.arrayBuffer());
}
