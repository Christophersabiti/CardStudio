import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { renderQr } from "../lib/qr-studio/render";
import { shareMetadata, shareText } from "../lib/share";

test("QR card export outlines title and footer so they never depend on server fonts", async () => {
  const { svg, png } = await renderQr({
    url: "https://example.test/q/abc123",
    color: "#202520",
    title: "Annual Members’ Mixer — Kampala",
    caption: "Scan for event details",
    card: true,
  });
  assert.ok(!svg.includes("<text"), "no SVG text elements remain");
  assert.ok((svg.match(/<path /g) || []).length >= 30, "letters are drawn as outlines");
  assert.ok(png.length > 0);
});

test("share metadata uses the item's own title and a bounded description", () => {
  const m = shareMetadata({ title: "Annual Mixer", description: "x ".repeat(300), path: "/view/abc" });
  const og = m.openGraph as { title: string; description: string; url: string };
  assert.equal(og.title, "Annual Mixer");
  assert.equal(og.url, "/view/abc");
  assert.ok(og.description.length <= 200);
  assert.deepEqual(m.robots, { index: false, follow: false });
  assert.equal((m.twitter as { card: string }).card, "summary_large_image");
  assert.equal(shareText("  a \n b  "), "a b");
});

test("preview images are 1200×630 JPEGs under WhatsApp's ~300 KB budget", () => {
  const output = execFileSync(process.execPath, ["--conditions=react-server", "--import", "tsx", "-e", `
    const sharp = require('sharp');
    const { bannerImage, brandedImage } = require('./lib/og.ts');
    (async () => {
      const noise = Buffer.alloc(2400 * 1600 * 3); for (let i = 0; i < noise.length; i++) noise[i] = Math.random() * 255;
      const cover = await sharp(noise, { raw: { width: 2400, height: 1600, channels: 3 } }).png().toBuffer();
      const photo = await sharp({ create: { width: 400, height: 400, channels: 3, background: '#c08040' } }).png().toBuffer();
      const out = [];
      for (const img of [await bannerImage(cover), await brandedImage({ title: 'A very long event title that needs to wrap across lines', subtitle: 'Kampala · 12 Dec', photo })]) {
        const m = await sharp(img).metadata(); out.push({ format: m.format, width: m.width, height: m.height, bytes: img.length });
      }
      console.log(JSON.stringify(out));
    })().catch(e => { console.error(e); process.exit(1); });
  `], { cwd: process.cwd(), encoding: "utf8", env: { ...process.env, NEXT_PUBLIC_SUPABASE_URL: "", SUPABASE_SERVICE_ROLE_KEY: "" } });
  for (const r of JSON.parse(output.trim().split("\n").pop()!)) {
    assert.equal(r.format, "jpeg");
    assert.equal(r.width, 1200);
    assert.equal(r.height, 630);
    assert.ok(r.bytes < 300_000, `${r.bytes} bytes`);
  }
});
