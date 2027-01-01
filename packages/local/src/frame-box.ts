import type { JevImage, JevQuestion, JevAnswer } from "./checker.js";
import { cutRegions } from "./image-regions.js";

export async function cropFrames(image: JevImage, frames: Record<string, readonly [number, number, number, number]>, space: { width: number; height: number },
  mayContinue: () => boolean): Promise<Record<string, JevImage> | null> {
  if (!mayContinue()) return null;
  const r = await cutRegions(image, Object.fromEntries(Object.entries(frames).map(([k, f]) => [k, { left: f[0], top: f[1], right: f[0] + f[2], bottom: f[1] + f[3] }])), space, mayContinue);
  if (r === "blocked" || "error" in r) return null;
  return Object.fromEntries(Object.entries(r.regions).map(([k, c]) => [k, c.image]));
}
export const BOX_TH = 0.33;

/** Whether the phone can take a touch at `point` once rounded to the pixel sent. Of an unknown size, only the lower bounds are checked. */
export function isTouchPoint(point: { x: number; y: number }, size: { width: number; height: number } | null): boolean {
  const x = Math.round(point.x), y = Math.round(point.y);
  if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0) return false;
  return !size || !(size.width > 0 && size.height > 0) || (x < size.width && y < size.height);
}

interface FrameBox {
  verdict: "found" | "unsure" | "hidden";
  x: number; y: number;
  w: number; h: number;
  confidence: number | null; noul: number | null;
}
export async function boxOnFrame(ask: (purpose: string, images: Record<string, JevImage>, qs: Record<string, JevQuestion>) => Promise<Record<string, JevAnswer>>,
  purpose: string, shot: JevImage, W: number, H: number, q: { row: string; vis?: string }, yes = JEV_YES): Promise<FrameBox> {
  const ownQs: Record<string, JevQuestion> = { row: { type: "box", instructions: q.row }, ...(q.vis !== undefined ? { vis: { type: "noul", instructions: q.vis } } : {}) };
  const ans = await ask(purpose, { screen: shot }, ownQs);
  const a = ans.row;
  const noul = typeof ans.vis?.noul === "number" ? ans.vis.noul : null, confidence = typeof a?.confidence === "number" ? a.confidence : null;
  if (q.vis !== undefined && !(noul !== null && noul >= yes)) return { verdict: "hidden", x: NaN, y: NaN, w: NaN, h: NaN, confidence, noul };
  const b = a?.box ?? {};
  const okBox = [b.left, b.right, b.top, b.bottom].every((v) => typeof v === "number" && Number.isFinite(v));
  const x = okBox ? Math.round(((b.left! + b.right!) / 2) * W * 10) / 10 : NaN, y = okBox ? Math.round(((b.top! + b.bottom!) / 2) * H * 10) / 10 : NaN;
  const w = okBox ? (b.right! - b.left!) * W : NaN, h = okBox ? (b.bottom! - b.top!) * H : NaN;
  const usable = okBox && w > 0 && h > 0 && isTouchPoint({ x, y }, { width: W, height: H });
  const sure = usable && confidence !== null && confidence >= BOX_TH;
  return { verdict: sure ? "found" : "unsure", x, y, w, h, confidence, noul };
}
export const JEV_YES = 0.5;

export const Q_ROW = (name: string, kind = "list item") =>
  `The ${name} ${kind} in \`screen\`. Select the ${kind === "list item" ? "full width area" : "area"} of the tappable ${kind}.`;
export const Q_TAP_SAFE = (image: string, kind = "list item") => `Is the point at the centre of \`${image}\` on a ${kind}, with nothing (a floating button, a bar, a banner, a keyboard or a menu) drawn over that point?`;
