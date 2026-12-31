import type { StructuredNode } from "@lusor/format";

type Rect = { left: number; top: number; right: number; bottom: number };

function drawingOrder(n: StructuredNode | undefined): number | undefined {
  const o = n?.drawing_order;
  return typeof o === "number" && Number.isFinite(o) && o > 0 ? o : undefined;
}

export function paintedAbove(a: StructuredNode | undefined, b: StructuredNode | undefined): boolean | undefined {
  const oa = drawingOrder(a);
  const ob = drawingOrder(b);
  return oa === undefined || ob === undefined || oa === ob ? undefined : oa > ob;
}

function treeLinks(nodes: readonly StructuredNode[]): { parent: number[]; last: number[] } {
  const parent: number[] = [];
  const last: number[] = [];
  const stack: number[] = [];
  nodes.forEach((n, k) => {
    while (stack.length && nodes[stack[stack.length - 1]!]!.depth >= n.depth) last[stack.pop()!] = k;
    parent.push(n.depth > 0 && stack.length ? stack[stack.length - 1]! : -1);
    stack.push(k);
  });
  for (const k of stack) last[k] = nodes.length;
  return { parent, last };
}

const HIDDEN_COVER = 0.9;
const HIDDEN_LAYER = 0.25;
const GRID = 20;

function coveredShare(r: Rect, covers: readonly Rect[]): number {
  let inside = 0;
  for (let gx = 0; gx < GRID; gx++) for (let gy = 0; gy < GRID; gy++) {
    const x = r.left + ((gx + 0.5) * (r.right - r.left)) / GRID;
    const y = r.top + ((gy + 0.5) * (r.bottom - r.top)) / GRID;
    if (covers.some((b) => x >= b.left && x <= b.right && y >= b.top && y <= b.bottom)) inside++;
  }
  return inside / (GRID * GRID);
}

const VISUAL_CLASS = /(?:ImageView|ImageButton|VideoView|SurfaceView|TextureView)$/;

function occluded(b: Rect, covers: readonly Rect[]): boolean {
  const cx = (b.left + b.right) / 2;
  const cy = (b.top + b.bottom) / 2;
  let near: Rect[] | undefined;
  for (const c of covers) {
    if (b.left >= c.right || b.right <= c.left || b.top >= c.bottom || b.bottom <= c.top) continue;
    if (cx >= c.left && cx <= c.right && cy >= c.top && cy <= c.bottom) return true;
    if (c.left <= b.left && c.top <= b.top && c.right >= b.right && c.bottom >= b.bottom) return true;
    (near ??= []).push(c);
  }
  return near !== undefined && coveredShare(b, near) >= HIDDEN_COVER;
}

function distinctZones(points: readonly { x: number; y: number }[], width: number, height: number): boolean {
  if (points.length < 2 || width <= 0 || height <= 0) return false;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return height >= width ? maxY - minY >= height / 2 : maxX - minX >= width / 2;
}

export function paintedUnder(nodes: readonly StructuredNode[], size?: { width: number; height: number }): Set<number> {
  const hidden = new Set<number>();
  if (!nodes.some((n) => drawingOrder(n) !== undefined)) return hidden;
  const clip = (b: Rect): Rect => size
    ? { left: Math.max(0, b.left), top: Math.max(0, b.top), right: Math.min(size.width, b.right), bottom: Math.min(size.height, b.bottom) }
    : b;
  const empty = (b: Rect) => b.right <= b.left || b.bottom <= b.top;
  const overlaps = (b: Rect, c: Rect) => b.left < c.right && b.right > c.left && b.top < c.bottom && b.bottom > c.top;
  const encloses = (b: Rect, c: Rect) => b.left <= c.left && b.top <= c.top && b.right >= c.right && b.bottom >= c.bottom;
  const hasLabel = (n: StructuredNode) => Boolean(n.text?.trim() || n.content_desc?.trim());
  const drawn = (n: StructuredNode) => Boolean(n.flags?.clickable || n.flags?.long_clickable || n.flags?.scrollable || hasLabel(n));
  const { parent, last } = treeLinks(nodes);
  const labels = nodes.map(hasLabel);
  const labelPrefix = new Array<number>(nodes.length + 1).fill(0);
  const drawnPrefix = new Array<number>(nodes.length + 1).fill(0);
  for (let k = 0; k < nodes.length; k++) {
    labelPrefix[k + 1] = labelPrefix[k]! + (labels[k] ? 1 : 0);
    drawnPrefix[k + 1] = drawnPrefix[k]! + (drawn(nodes[k]!) ? 1 : 0);
  }
  const showsAt = nodes.map((n, k) => Boolean(n.flags?.scrollable || hasLabel(n) ||
    ((n.flags?.clickable || n.flags?.long_clickable) && labelPrefix[last[k]!]! - labelPrefix[k + 1]! > 0)));
  const shows = (k: number) => showsAt[k] === true;
  const activeControl = (n: StructuredNode) => Boolean(n.flags?.enabled && (n.flags?.clickable || n.flags?.long_clickable) &&
    n.visibility_pct > 0 && hasLabel(n));
  const visualContent = (n: StructuredNode) => VISUAL_CLASS.test(n.class_name);
  const area = (b: Rect) => Math.max(0, b.right - b.left) * Math.max(0, b.bottom - b.top);
  // A fully overlaid panel can still have large gaps between its controls.
  // Only match distinct, actionable Android leaf buttons at identical bounds.
  const buttonSlot = (k: number, panel: Rect) => {
    const n = nodes[k]!;
    if (n.class_name !== "android.widget.Button" || !n.flags?.enabled || !n.flags.clickable ||
        !n.resource_id || !hasLabel(n) || last[k] !== k + 1 || n.visibility_pct !== 100) return;
    const b = n.bounds;
    if (!b || empty(b) || !encloses(panel, b)) return;
    return `${b.left},${b.top},${b.right},${b.bottom}`;
  };
  // A toolbar overflow button has no resource id to compare. Match it only to an
  // identical control, so the one on top still lists the same class and label.
  const unnamedSlot = (k: number, panel: Rect) => {
    const n = nodes[k]!;
    if (n.resource_id || !n.flags?.enabled || !n.flags.clickable || !hasLabel(n) || last[k] !== k + 1 || n.visibility_pct !== 100) return;
    const b = n.bounds;
    if (!b || empty(b) || !encloses(panel, b)) return;
    return JSON.stringify([b.left, b.top, b.right, b.bottom, n.class_name, n.text, n.content_desc]);
  };
  const rootOf = (k: number) => { while (parent[k]! >= 0) k = parent[k]!; return k; };
  const children = new Map<number, number[]>();
  nodes.forEach((_, k) => {
    const p = parent[k]!;
    if (p < 0) return;
    const list = children.get(p);
    if (list) list.push(k);
    else children.set(p, [k]);
  });
  for (const kids of children.values()) {
    if (kids.length < 2) continue;
    for (const c of kids) {
      if (hidden.has(c) || drawingOrder(nodes[c]) === undefined || !nodes[c]!.bounds) continue;
      const rc = clip(nodes[c]!.bounds);
      if (empty(rc) || area(rc) < HIDDEN_LAYER * area(clip(nodes[rootOf(c)]!.bounds))) continue;
      if (drawnPrefix[last[c]!]! - drawnPrefix[c]! === 0) continue;
      const covers: Rect[] = [];
      const richCovers: Rect[] = [];
      let buttons: Map<string, string | null> | undefined;
      let unnamed: Set<string> | undefined;
      for (const s of kids) {
        if (s === c || paintedAbove(nodes[s], nodes[c]) !== true || !nodes[s]!.bounds || !overlaps(clip(nodes[s]!.bounds), rc)) continue;
        const sb = clip(nodes[s]!.bounds);
        const overlaid = encloses(sb, rc);
        const local: Rect[] = [];
        const controls: { x: number; y: number }[] = [];
        for (let k = s; k < last[s]!; k++) {
          const n = nodes[k]!;
          if (!n.bounds || !(n.visibility_pct > 0)) continue;
          const b = clip(n.bounds);
          const shown = shows(k);
          const visual = visualContent(n);
          if ((shown || visual) && !empty(b) && overlaps(b, rc) && !encloses(b, rc)) {
            if (shown) covers.push(b);
            local.push(b);
          }
          if (activeControl(n) && !empty(b) && !encloses(b, rc)) controls.push({ x: (b.left + b.right) / 2, y: (b.top + b.bottom) / 2 });
          if (!shown) continue;
          const slot = overlaid && buttonSlot(k, rc);
          if (slot) {
            buttons ??= new Map();
            // Multiple candidates in the same slot are ambiguous.
            buttons.set(slot, buttons.has(slot) ? null : n.resource_id!);
          }
          const twin = overlaid && unnamedSlot(k, rc);
          if (twin) (unnamed ??= new Set()).add(twin);
        }
        const parentBounds = parent[c]! >= 0 ? nodes[parent[c]!]?.bounds : undefined;
        const fullScreen = overlaid && (!parentBounds || area(sb) >= HIDDEN_COVER * area(clip(parentBounds)));
        if (fullScreen && distinctZones(controls, sb.right - sb.left, sb.bottom - sb.top)) richCovers.push(...local);
      }
      if (buttons) {
        for (let k = c; k < last[c]!; k++) {
          const slot = buttonSlot(k, rc);
          const above = slot && buttons.get(slot);
          if (above && above !== nodes[k]!.resource_id) hidden.add(k);
        }
      }
      if (unnamed) {
        for (let k = c; k < last[c]!; k++) {
          const twin = unnamedSlot(k, rc);
          if (twin && unnamed.has(twin)) hidden.add(k);
        }
      }
      if (richCovers.length) {
        const gone = new Set<number>();
        for (let k = c; k < last[c]!; k++) {
          const b = nodes[k]!.bounds ? clip(nodes[k]!.bounds) : undefined;
          if (b && !empty(b) && occluded(b, richCovers)) gone.add(k);
        }
        const kept = new Set<number>();
        for (let k = c; k < last[c]!; k++) if (!gone.has(k)) for (let a = k; a >= c && !kept.has(a); a = parent[a]!) kept.add(a);
        for (const k of gone) if (!kept.has(k)) hidden.add(k);
      }
      if (!covers.length || coveredShare(rc, covers) < HIDDEN_COVER) continue;
      const gone = new Set<number>();
      for (let k = c; k < last[c]!; k++) {
        const b = nodes[k]!.bounds ? clip(nodes[k]!.bounds) : undefined;
        if (!b || empty(b) || coveredShare(b, covers) >= HIDDEN_COVER) gone.add(k);
      }
      const kept = new Set<number>();
      for (let k = c; k < last[c]!; k++) if (!gone.has(k)) for (let a = k; a >= c && !kept.has(a); a = parent[a]!) kept.add(a);
      for (const k of gone) if (!kept.has(k)) hidden.add(k);
    }
  }
  return hidden;
}
