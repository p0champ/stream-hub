// Procedural Yggdrasil trees, drawn once into SVG path data (deterministic, seeded).
// Branches are tapered filled shapes (not strokes) that fade from a dark solid trunk into faint
// aurora colours at the tips. Three variants exist so they can be compared on the real screen.

export type TreeVariant = 'a' | 'b' | 'c';

export interface TreeShape {
  /** Tapered branch shapes, drawn back to front. */
  parts: { d: string; fill: string; depth?: number; end?: { x: number; y: number }; grad?: { x1: number; y1: number; x2: number; y2: number; from: string; to: string } }[];
  /** Soft glowing points at the branch tips (drawn blurred). */
  tips: { x: number; y: number; r: number; fill: string }[];
  /** Large blurred aurora mist shapes behind the canopy (variant b). */
  mist: { cx: number; cy: number; rx: number; ry: number; fill: string }[];
  /** Thin hair-fine strands (variant b) and arcs (variant c). */
  strands: { d: string; stroke: string; width: number }[];
  /** Soft vertical curtains of aurora light rising from the outer tips. */
  veils?: { x: number; y: number; w: number; h: number; color: string; opacity: number; tilt?: number; cluster?: number }[];
  /** Small discs that round off joints so limbs read as continuous. */
  joints?: { x: number; y: number; r: number; fill: string }[];
  /** SVG viewBox that fits the whole drawing. */
  viewBox?: string;
}

/** Bounding box of everything drawn, so the tree is never clipped. */
function fitBox(shape: TreeShape, pad = 40): string {
  const xs: number[] = [];
  const ys: number[] = [];
  const scan = (d: string) => {
    const n = d.match(/-?\d+(\.\d+)?/g)?.map(Number) ?? [];
    for (let i = 0; i + 1 < n.length; i += 2) {
      xs.push(n[i]);
      ys.push(n[i + 1]);
    }
  };
  shape.parts.forEach((p) => scan(p.d));
  shape.strands.forEach((p) => scan(p.d));
  for (const v of shape.veils ?? []) {
    xs.push(v.x - v.w, v.x + v.w);
    ys.push(v.y - v.h, v.y);
  }
  const x0 = Math.min(...xs) - pad;
  const y0 = Math.min(...ys) - pad;
  const w = Math.max(...xs) - x0 + pad;
  const h = Math.max(...ys) - y0 + pad;
  return `${f(x0)} ${f(y0)} ${f(w)} ${f(h)}`;
}

const AURORA = ['#A78BFA', '#60A5FA', '#2DD4BF', '#4ADE80'];
const BARK = '#1E2B40';
const LIMB = '#34506F';

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
function mix(a: string, b: string, t: number, alpha: number) {
  const [r1, g1, b1] = hex(a);
  const [r2, g2, b2] = hex(b);
  const c = (x: number, y: number) => Math.round(x + (y - x) * t);
  return `rgba(${c(r1, r2)},${c(g1, g2)},${c(b1, b2)},${alpha.toFixed(3)})`;
}

/** Aurora colour for a position: violet on the left through blue and teal to green on the right. */
function auroraAt(x: number, y: number) {
  const u = Math.min(0.999, Math.max(0, x / 1000 + (y - 400) / 3000));
  const i = Math.floor(u * (AURORA.length - 1));
  return { a: AURORA[i], b: AURORA[i + 1], t: u * (AURORA.length - 1) - i };
}
const auroraHex = (x: number, y: number) => {
  const { a, b, t } = auroraAt(x, y);
  const [r1, g1, b1] = hex(a);
  const [r2, g2, b2] = hex(b);
  const c = (p: number, q: number) => Math.round(p + (q - p) * t).toString(16).padStart(2, '0');
  return `#${c(r1, r2)}${c(g1, g2)}${c(b1, b2)}`;
};

const f = (n: number) => n.toFixed(1);

/** A tapered shape along a quadratic curve from p0 (width w0) to p1 (width w1). */
function taper(x0: number, y0: number, cx: number, cy: number, x1: number, y1: number, w0: number, w1: number, n = 9) {
  const left: string[] = [];
  const right: string[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const mt = 1 - t;
    const px = mt * mt * x0 + 2 * mt * t * cx + t * t * x1;
    const py = mt * mt * y0 + 2 * mt * t * cy + t * t * y1;
    const dx = 2 * mt * (cx - x0) + 2 * t * (x1 - cx);
    const dy = 2 * mt * (cy - y0) + 2 * t * (y1 - cy);
    const len = Math.hypot(dx, dy) || 1;
    // Ease the taper so limbs stay full then narrow quickly near the end.
    const w = (w0 + (w1 - w0) * Math.pow(t, 0.8)) / 2;
    const nx = (-dy / len) * w;
    const ny = (dx / len) * w;
    left.push(`${f(px + nx)} ${f(py + ny)}`);
    right.unshift(`${f(px - nx)} ${f(py - ny)}`);
  }
  return `M${left.join('L')}L${right.join('L')}Z`;
}

/** Colour of a branch by depth: dark bark → cool limb → aurora at the tips. */
function branchFill(depth: number, max: number, x: number, y: number, fade = 1) {
  const t = depth / max;
  if (t < 0.35) return mix(BARK, LIMB, t / 0.35, 0.95 - t * 0.5);
  const tip = auroraHex(x, y);
  const u = (t - 0.35) / 0.65;
  return mix(LIMB, tip, Math.pow(u, 0.9), (0.62 - u * 0.36) * fade);
}

/* ---------------- Variant A: the living tree (recursive, fine branching) ---------------- */

function variantA(): TreeShape {
  const r = rng(7);
  const parts: TreeShape['parts'] = [];
  const tips: TreeShape['tips'] = [];
  const MAX = 8;

  function grow(x: number, y: number, ang: number, len: number, w: number, depth: number) {
    // Keep the crown rounded: gently pull branches back towards upright as they go out.
    const x1 = x + Math.cos(ang) * len;
    const y1 = y + Math.sin(ang) * len;
    const bend = (r() - 0.5) * 0.45;
    const cx = (x + x1) / 2 - Math.sin(ang) * len * bend * 0.35;
    const cy = (y + y1) / 2 + Math.cos(ang) * len * bend * 0.35;
    parts.push({ d: taper(x, y, cx, cy, x1, y1, w, w * 0.66), fill: branchFill(depth, MAX, x1, y1) });
    if (depth === MAX) {
      tips.push({ x: x1, y: y1, r: 7 + r() * 9, fill: auroraHex(x1, y1) });
      return;
    }
    const kids = depth < 2 ? 2 : r() < 0.28 ? 3 : 2;
    const spread = depth === 0 ? 0.5 : 0.34 + depth * 0.025;
    for (let k = 0; k < kids; k++) {
      const off = (k / (kids - 1) - 0.5) * spread * 2;
      const upright = (-Math.PI / 2 - ang) * (depth < 3 ? 0.18 : 0.06);
      grow(x1, y1, ang + off + upright + (r() - 0.5) * 0.22, len * (0.76 + r() * 0.07), w * 0.66, depth + 1);
    }
  }

  // Roots first (behind), spreading low and wide.
  const roots = rng(11);
  for (const a of [0.12, 0.42, 0.78, Math.PI - 0.78, Math.PI - 0.42, Math.PI - 0.12]) {
    const len = 90 + roots() * 50;
    const x1 = 500 + Math.cos(a) * len * 1.6;
    const y1 = 868 + Math.sin(a) * len * 0.45;
    parts.push({ d: taper(500, 852, 500 + Math.cos(a) * len * 0.5, 880, x1, y1, 26, 1.5), fill: mix(BARK, LIMB, 0.4, 0.55) });
  }
  grow(500, 870, -Math.PI / 2, 190, 54, 0);
  return { parts, tips, mist: [], strands: [] };
}

/* ---------------- Variant B: canopy of light ----------------
   Opaque fills mixed toward the night sky (so overlapping limbs never darken at joints), a slightly
   asymmetric crown taller than wide, fine light strands at the tips and curtains of aurora rising. */

const SKY = '#070B14';
const TRUNK = '#7F95B3';
const solid = (c: string, strength: number) => mix(SKY, c, strength, 1);
/** Blend two rgba() colours. */
function blend(a: string, b: string, t: number) {
  const pa = a.match(/[\d.]+/g)!.map(Number);
  const pb = b.match(/[\d.]+/g)!.map(Number);
  const c = (i: number) => Math.round(pa[i] + (pb[i] - pa[i]) * t);
  return `rgba(${c(0)},${c(1)},${c(2)},1)`;
}

function variantB(): TreeShape {
  const r = rng(23);
  const parts: TreeShape['parts'] = [];
  const joints: NonNullable<TreeShape['joints']> = [];
  const strands: TreeShape['strands'] = [];
  const veils: NonNullable<TreeShape['veils']> = [];
  const MAX = 6;
  const palette = ['#2DD4BF', '#60A5FA', '#A78BFA', '#4ADE80', '#2DD4BF', '#60A5FA'];
  const pick = () => palette[Math.floor(r() * palette.length)];

  /** Trunk strongest (~15% toward light slate), limbs fading to ~4% before the aurora takes over. */
  const strength = (depth: number) => 0.16 - (depth / MAX) * 0.12;

  const isOuter = (x: number, y: number) => Math.hypot((x - 500) / 1.3, y - 560) > 240;
  /** Colour at a point along the outer limbs: slate, easing into a softened aurora tint at the tips. */
  const tint = (depthPos: number, color: string) => {
    const base = solid(TRUNK, strength(Math.min(depthPos, MAX)));
    const u = Math.max(0, Math.min(1, (depthPos - (MAX - 1.6)) / 1.6));
    // Desaturate the tip colour by mixing a third of slate back in.
    const soft = blend(solid(color, 0.22), solid(TRUNK, 0.1), 0.3);
    return blend(base, soft, u * u * 0.85);
  };

  function grow(x: number, y: number, ang: number, len: number, w: number, depth: number, color: string, terminal = false) {
    if (depth >= 1 && depth <= 4 && Math.cos(ang) > 0.7) len *= Math.cos(ang) > 0.85 ? 0.72 : 0.85;
    const x1 = x + Math.cos(ang) * len;
    const y1 = y + Math.sin(ang) * len;
    const bend = (r() - 0.5) * (depth === 0 ? 0.12 : 0.35);
    let cx = (x + x1) / 2 - Math.sin(ang) * len * bend * 0.4;
    let cy = (y + y1) / 2 + Math.cos(ang) * len * bend * 0.4;
    if (terminal) cy -= len * 0.18; // twigs curve gently upward
    const endW = w * (depth === 0 ? 0.62 : 0.68);
    const outer = isOuter(x1, y1);
    const from = outer ? tint(depth, color) : solid(TRUNK, strength(depth));
    const to = outer ? tint(depth + 1, color) : solid(TRUNK, strength(Math.min(depth + 1, MAX)));
    parts.push({
      d: taper(x, y, cx, cy, x1, y1, w, endW, 14),
      fill: from,
      depth,
      end: { x: x1, y: y1 },
      grad: from !== to ? { x1: x, y1: y, x2: x1, y2: y1, from, to } : undefined,
    });
    // Joint discs sit underneath, in the colour where this branch ends and the next begins.
    joints.push({ x: x1, y: y1, r: endW / 2, fill: to });
    if (terminal || depth >= MAX) {
      tipsAt.push({ x: x1, y: y1, color, ang });
      return;
    }
    const spread = depth === 0 ? 0.78 : depth === 1 ? 0.62 : 0.48 + r() * 0.12;
    const upright = (-Math.PI / 2 - ang) * (depth < 2 ? 0.05 : 0.14);
    const leaderFirst = r() < 0.5 ? 1 : -1;
    if (depth === 0) {
      for (const k of [-1, 0, 1]) grow(x1, y1, ang + k * spread + (r() - 0.5) * 0.08, len * (k === 0 ? 0.62 : k === 1 ? 0.56 : 0.74), w * (k === 0 ? 0.58 : 0.66), depth + 1, palette[((k + 1) * 2) % palette.length]);
      return;
    }
    const drift = () => (r() < 0.3 ? pick() : color);
    if (depth === MAX - 1) {
      // Terminal twigs: two to four per fork, varied in angle and length, some asymmetric.
      const n = 2 + Math.floor(r() * 3);
      for (let k = 0; k < n; k++) {
        const a = ang + (r() - 0.5) * 1.2 + (-Math.PI / 2 - ang) * 0.2;
        grow(x1, y1, a, len * (0.45 + r() * 0.45), w * (0.45 + r() * 0.2), depth + 1, drift(), true);
      }
      return;
    }
    grow(x1, y1, ang + leaderFirst * spread * 0.4 + upright, len * (0.8 + r() * 0.06), w * 0.7, depth + 1, drift());
    grow(x1, y1, ang - leaderFirst * spread + upright, len * (0.7 + r() * 0.08), w * 0.6, depth + 1, drift());
  }

  const tipsAt: { x: number; y: number; color: string; ang: number }[] = [];

  // Trunk and crown as one continuous growth, leaning about 5 degrees; a soft flare at the foot.
  parts.push({ d: 'M440 930Q506 912 500 862L540 862Q534 912 604 930Z', fill: solid(TRUNK, strength(0)), depth: 0 });
  grow(520, 932, -Math.PI / 2 + 0.087, 215, 92, 0, '#2DD4BF');

  // Aurora as three soft curtains of fine rays along the top of the crown. Each ray starts clear at the
  // crown's edge, peaks a little above it and fades upward; heights vary smoothly and each curtain fades
  // out at its ends, so it reads as one veil of light rather than separate flames.
  const xs = tipsAt.map((t) => t.x);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const span = maxX - minX;
  /** Top edge of the crown near x (the highest twig end within reach). */
  const envelope = (x: number) => {
    const near = tipsAt.filter((t) => Math.abs(t.x - x) < 34);
    return near.length ? Math.min(...near.map((t) => t.y)) : null;
  };
  // [start, end, lean, colour from, colour to, height]: an uneven trio so the outline isn't symmetric.
  const curtains: [number, number, number, string, string, number][] = [
    [0.03, 0.33, -4, '#A78BFA', '#60A5FA', 1],
    [0.37, 0.57, 1, '#60A5FA', '#2DD4BF', 0.78],
    [0.6, 1.0, 4, '#2DD4BF', '#4ADE80', 0.86],
  ];
  /** The crown's top edge, smoothed so a curtain's base is one soft, gently waving line. */
  const smoothEnvelope = (x: number) => {
    let sum = 0;
    let n = 0;
    for (let dx = -60; dx <= 60; dx += 10) {
      const e = envelope(x + dx);
      if (e !== null) {
        const wgt = 1 - Math.abs(dx) / 70;
        sum += e * wgt;
        n += wgt;
      }
    }
    return n ? sum / n : null;
  };
  curtains.forEach(([from, to, lean, c1, c2, tall], cluster) => {
    const x0 = minX + span * from;
    const x1 = minX + span * to;
    const phase = r() * 6;
    // Fine rays (2–5 units wide) at uneven spacing; heights fold smoothly with a ragged top.
    for (let x = x0; x <= x1; x += 3 + r() * 4) {
      const base = smoothEnvelope(x);
      if (base === null) continue;
      const u = (x - x0) / (x1 - x0);
      const window = Math.sin(Math.PI * u);
      const fold = 0.55 + 0.45 * Math.sin(x * 0.04 + phase) * Math.sin(x * 0.013 + phase * 0.7);
      const ragged = 0.75 + r() * 0.5;
      veils.push({
        x,
        // An irregular base that dips between the twigs, so the light seems to come from inside the crown.
        y: base + 14 + Math.sin(x * 0.05 + phase) * 5 + r() * 16,
        w: 2 + r() * 3,
        h: (90 + 100 * fold) * ragged * (0.55 + 0.45 * window) * tall,
        color: u < 0.5 ? c1 : c2,
        opacity: (0.16 + 0.18 * fold) * Math.pow(window, 0.9),
        tilt: lean,
        cluster,
      });
    }
  });

  const mist: TreeShape['mist'] = [];

  const shape: TreeShape = { parts, tips: [], mist, strands, veils, joints };
  shape.viewBox = fitBox(shape);
  return shape;
}

/* ---------------- Variant C: sweeping boughs and rings (graphic, iconic) ---------------- */

function variantC(): TreeShape {
  const r = rng(5);
  const parts: TreeShape['parts'] = [];
  const tips: TreeShape['tips'] = [];
  const strands: TreeShape['strands'] = [];

  // Faint cosmic rings behind the crown: the nine realms.
  for (let i = 0; i < 3; i++) {
    const rx = 300 + i * 70;
    const ry = 150 + i * 34;
    strands.push({
      d: `M${500 - rx} 380A${rx} ${ry} 0 0 1 ${500 + rx} 380`,
      stroke: `rgba(${i === 1 ? '96,165,250' : '45,212,191'},${(0.09 - i * 0.02).toFixed(3)})`,
      width: 1.2,
    });
  }

  // Trunk: two tapered halves that flare at the base.
  parts.push({ d: taper(500, 900, 494, 740, 500, 580, 64, 26), fill: mix(BARK, BARK, 0, 0.95) });

  // Boughs sweep from the top of the trunk out along an arc, each fading into the aurora.
  const N = 11;
  for (let i = 0; i < N; i++) {
    const th = Math.PI * (1.08 + (0.84 * i) / (N - 1)) + (r() - 0.5) * 0.05;
    const ex = 500 + Math.cos(th) * 400;
    const ey = 400 + Math.sin(th) * 200;
    // Boughs leave the trunk at different heights, rise, then arch outward like an elm's crown.
    const side = i < (N - 1) / 2 ? -1 : i > (N - 1) / 2 ? 1 : 0;
    const sy = 610 - Math.abs(i - (N - 1) / 2) * -8 - (1 - Math.abs(i - (N - 1) / 2) / ((N - 1) / 2)) * 90;
    const sx = 500 + side * 6;
    const cx = 500 + (ex - 500) * 0.55;
    const cy = Math.min(sy, ey) - 70 - (1 - Math.abs(i - (N - 1) / 2) / ((N - 1) / 2)) * 40;
    // Split the bough into segments so its colour can shift along its length.
    const SEG = 8;
    const pt = (t: number) => {
      const mt = 1 - t;
      return [mt * mt * sx + 2 * mt * t * cx + t * t * ex, mt * mt * sy + 2 * mt * t * cy + t * t * ey];
    };
    for (let s = 0; s < SEG; s++) {
      const [x0, y0] = pt(s / SEG);
      const [xm, ym] = pt((s + 0.5) / SEG);
      const [x1, y1] = pt((s + 1) / SEG);
      const w0 = 18 * (1 - s / SEG) + 1.2;
      const w1 = 18 * (1 - (s + 1) / SEG) + 1.2;
      parts.push({ d: taper(x0, y0, xm, ym, x1, y1, w0, w1, 3), fill: branchFill(s, SEG - 1, x1, y1) });
      // Small twigs off the outer half.
      if (s >= 4 && r() < 0.7) {
        const a = Math.atan2(y1 - y0, x1 - x0) + (r() < 0.5 ? -1 : 1) * (0.5 + r() * 0.4);
        const l = 30 + r() * 40;
        const tx = x1 + Math.cos(a) * l;
        const ty = y1 + Math.sin(a) * l;
        parts.push({ d: taper(x1, y1, (x1 + tx) / 2, (y1 + ty) / 2 - 6, tx, ty, w1 * 0.7, 0.8, 4), fill: branchFill(7, 8, tx, ty, 0.8) });
        tips.push({ x: tx, y: ty, r: 6 + r() * 6, fill: auroraHex(tx, ty) });
      }
    }
    tips.push({ x: ex, y: ey, r: 12 + r() * 8, fill: auroraHex(ex, ey) });
  }

  // Roots mirror the boughs, low and wide.
  for (const a of [0.08, 0.32, 0.62, Math.PI - 0.62, Math.PI - 0.32, Math.PI - 0.08]) {
    const ex = 500 + Math.cos(a) * 260;
    const ey = 900 + Math.sin(a) * 50;
    parts.push({ d: taper(500, 880, 500 + Math.cos(a) * 120, 905, ex, ey, 22, 1), fill: mix(BARK, LIMB, 0.5, 0.5) });
  }
  return { parts, tips, mist: [], strands };
}

/** A box around the branches only (no aurora), for the small logo. */
export function limbsBox(shape: TreeShape, maxDepth: number): string {
  return fitBox({ parts: shape.parts.filter((p) => (p.depth ?? 0) <= maxDepth), tips: [], mist: [], strands: [] }, 20);
}

const cache = new Map<TreeVariant, TreeShape>();
export function treeShape(v: TreeVariant): TreeShape {
  if (!cache.has(v)) cache.set(v, v === 'a' ? variantA() : v === 'b' ? variantB() : variantC());
  return cache.get(v)!;
}
