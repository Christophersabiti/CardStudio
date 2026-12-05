import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { shareMetadata } from "@/lib/share";
import { publicQr } from "@/lib/qr-studio/server";
import Experience from "@/components/qr-studio/Experience";
import "@/components/qr-studio/qr-studio.css";
export const dynamic = "force-dynamic";
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const slug = (await params).slug;
  const q = await publicQr(slug).catch(() => null);
  if (!q) return { title: "Not found", robots: { index: false, follow: false } };
  return shareMetadata({ title: q.data.title, description: q.data.description || q.data.caption, path: `/view/${slug}` });
}
export default async function Page({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const q = await publicQr((await params).slug);
  if (!q) notFound();
  return (
    <main className="qr-public">
      <Experience data={q.data} slug={q.slug} />
    </main>
  );
}
