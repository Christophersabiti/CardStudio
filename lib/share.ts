import type { Metadata } from "next";
import { activeBrand } from "@/lib/brand";
import type { CardData, GroupData } from "@/lib/types";

/** Trims to a single preview-length line. */
export function shareText(value: string | undefined, max = 200) {
  const s = (value || "").replace(/\s+/g, " ").trim();
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
}

export const cardShareName = (d: CardData) =>
  `${d.firstName} ${d.lastName}`.trim() || d.organization || "Digital business card";

export const groupShareDescription = (d: GroupData) =>
  [`${d.members.length} ${d.members.length === 1 ? "contact" : "contacts"}`, d.organization, d.tagline].filter(Boolean).join(" · ");

/**
 * Link-preview metadata for a public page. The og:image itself comes from the
 * route's opengraph-image file. Public pages stay out of search indexes.
 */
export function shareMetadata({ title, description, path }: { title: string; description: string; path: string }): Metadata {
  const desc = shareText(description) || activeBrand.tagline;
  return {
    title: `${title} · ${activeBrand.name}`,
    description: desc,
    robots: { index: false, follow: false },
    alternates: { canonical: path },
    openGraph: { type: "website", url: path, siteName: activeBrand.name, title, description: desc },
    twitter: { card: "summary_large_image", title, description: desc },
  };
}
