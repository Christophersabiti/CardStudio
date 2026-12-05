import { readFile } from "node:fs/promises";
import path from "node:path";
import fontkit from "@pdf-lib/fontkit";

// Server rendering runs where no system fonts exist (e.g. Vercel), so SVG
// <text> rasterizes as empty boxes. Text is outlined with the bundled Noto Sans
// instead. Routes using this must trace ./assets/print-package/*.ttf.

type Font = ReturnType<typeof fontkit.create>;
const fontFile = (name: string) => path.join(process.cwd(), "assets", "print-package", name);
let fonts: Promise<{ regular: Font; bold: Font }> | undefined;
export function loadOutlineFonts() {
  return (fonts ||= Promise.all([readFile(fontFile("NotoSans-Regular.ttf")), readFile(fontFile("NotoSans-Bold.ttf"))])
    .then(([a, b]) => ({ regular: fontkit.create(a), bold: fontkit.create(b) }))
    .catch((error) => {
      fonts = undefined;
      throw error;
    }));
}

const n = (v: number) => Number(v.toFixed(2));

/** Advance width of `text` at `size`, in output units. */
export function measure(font: Font, text: string, size: number) {
  const run = font.layout(text), s = size / font.unitsPerEm;
  return run.glyphs.reduce((w, g, k) => w + (g.id === 0 ? font.unitsPerEm * 0.5 : run.positions[k].xAdvance) * s, 0);
}

/** Greedy word wrap by measured width; over-long words are split. */
export function wrapText(font: Font, text: string, size: number, maxWidth: number, maxLines = Infinity) {
  const out: string[] = [];
  let line = "";
  for (const word of text.trim().split(/\s+/).filter(Boolean)) {
    let rest = word;
    while (rest) {
      const next = line ? `${line} ${rest}` : rest;
      if (measure(font, next, size) <= maxWidth) {
        line = next;
        rest = "";
      } else if (line) {
        out.push(line);
        line = "";
      } else {
        let k = rest.length;
        while (k > 1 && measure(font, rest.slice(0, k), size) > maxWidth) k--;
        out.push(rest.slice(0, k));
        rest = rest.slice(k);
      }
    }
  }
  if (line) out.push(line);
  if (out.length > maxLines) {
    const kept = out.slice(0, maxLines);
    let last = kept[maxLines - 1];
    while (last && measure(font, `${last}…`, size) > maxWidth) last = last.slice(0, -1);
    kept[maxLines - 1] = `${last.trimEnd()}…`;
    return kept;
  }
  return out;
}

/**
 * One line of text as SVG paths. `x` is the anchor point (per `anchor`), `y`
 * the baseline. Unsupported characters keep their spacing but draw nothing.
 */
export function textPath(
  font: Font,
  text: string,
  { x, y, size, fill, anchor = "start" }: { x: number; y: number; size: number; fill: string; anchor?: "start" | "middle" | "end" },
) {
  const run = font.layout(text), s = size / font.unitsPerEm;
  const width = measure(font, text, size);
  let cursor = anchor === "middle" ? x - width / 2 : anchor === "end" ? x - width : x;
  let body = "";
  run.glyphs.forEach((g, k) => {
    const d = g.id === 0 ? "" : g.path.toSVG();
    if (d) body += `<path transform="translate(${n(cursor + run.positions[k].xOffset * s)} ${n(y)}) scale(${n(s * 1000) / 1000} ${-n(s * 1000) / 1000})" d="${d}"/>`;
    cursor += (g.id === 0 ? font.unitsPerEm * 0.5 : run.positions[k].xAdvance) * s;
  });
  return body ? `<g fill="${fill}">${body}</g>` : "";
}
