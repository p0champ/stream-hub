import { forwardRef, useLayoutEffect, useRef, useState } from 'react';
import { limbsBox, treeShape, type TreeVariant } from '../lib/tree';

/** The background tree, drawn once into a picture per variant (blob URL), shared by every page. */
const pictures = new Map<TreeVariant, string>();

/** Turn the live tree into a stand-alone SVG picture: page CSS doesn't reach inside an image, so inline it. */
function toPicture(svg: SVGSVGElement): string {
  const copy = svg.cloneNode(true) as SVGSVGElement;
  copy.querySelectorAll<SVGElement>('[style]').forEach((el) => {
    const o = el.style.getPropertyValue('--o');
    if (o) el.setAttribute('opacity', o);
    el.removeAttribute('style');
  });
  copy.removeAttribute('class');
  const markup = new XMLSerializer().serializeToString(copy);
  return URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml' }));
}

/**
 * The large, faint Yggdrasil behind the content. As a background it is shown as a picture drawn once: as a live
 * SVG (941 shapes with blurs) the browser redrew it while scrolling, which cost about a third of the frames.
 */
export function WorldTree({ variant, inline = false, dim = false }: { variant: TreeVariant; inline?: boolean; dim?: boolean }) {
  const ref = useRef<SVGSVGElement>(null);
  const [picture, setPicture] = useState(() => (inline ? null : pictures.get(variant) ?? null));
  useLayoutEffect(() => {
    if (inline || picture || !ref.current) return;
    const url = toPicture(ref.current);
    pictures.set(variant, url);
    setPicture(url);
  }, [inline, picture, variant]);
  const className = `${inline ? 'tree-art' : 'world-tree'}${dim ? ' dim' : ''} tree-${variant}`;
  if (picture) return <img className={className} src={picture} alt="" aria-hidden decoding="async" />;
  return <TreeSvg ref={ref} variant={variant} className={className} />;
}

const TreeSvg = forwardRef<SVGSVGElement, { variant: TreeVariant; className: string }>(function TreeSvg({ variant, className }, ref) {
  const t = treeShape(variant);
  return (
    <svg ref={ref} className={className} viewBox={t.viewBox ?? '0 0 1000 1000'} aria-hidden focusable="false">
      <defs>
        <filter id="tree-mist" filterUnits="userSpaceOnUse" x="-1500" y="-1500" width="4000" height="4000">
          <feGaussianBlur stdDeviation="70" />
        </filter>
        {/* The foot of the trunk fades into the ground instead of ending on a hard edge. */}
        <linearGradient id="tree-foot" gradientUnits="userSpaceOnUse" x1="0" y1="790" x2="0" y2="932">
          <stop offset="0" stopColor="#fff" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <mask id="tree-foot-mask" maskUnits="userSpaceOnUse" x="-2000" y="-2000" width="5000" height="5000">
          <rect x="-2000" y="-2000" width="5000" height="5000" fill="url(#tree-foot)" />
        </mask>
        <filter id="tree-glow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="7" />
        </filter>
        <filter id="tree-veil" x="-50%" y="-30%" width="200%" height="160%">
          <feGaussianBlur stdDeviation="3.5 2.5" />
        </filter>
        {['#2DD4BF', '#4ADE80', '#60A5FA', '#A78BFA'].map((c) => (
          <linearGradient key={c} id={`veil-${c.slice(1)}`} x1="0" y1="1" x2="0" y2="0">
            <stop offset="0" stopColor={c} stopOpacity="0" />
            <stop offset="0.08" stopColor={c} stopOpacity="0.35" />
            <stop offset="0.22" stopColor={c} stopOpacity="1" />
            <stop offset="0.5" stopColor={c} stopOpacity="0.4" />
            <stop offset="1" stopColor={c} stopOpacity="0" />
          </linearGradient>
        ))}
        <linearGradient id="veil-sides" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="1" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <mask id="veil-soft" maskContentUnits="objectBoundingBox">
          <rect width="1" height="1" fill="url(#veil-sides)" />
        </mask>
        {t.parts.map((p, i) =>
          p.grad ? (
            <linearGradient key={`g${i}`} id={`limb-${i}`} gradientUnits="userSpaceOnUse" x1={p.grad.x1} y1={p.grad.y1} x2={p.grad.x2} y2={p.grad.y2}>
              <stop offset="0" stopColor={p.grad.from} />
              <stop offset="1" stopColor={p.grad.to} />
            </linearGradient>
          ) : null,
        )}
      </defs>
      {t.mist.length > 0 && (
        <g className="tree-mist" filter="url(#tree-mist)">
          {t.mist.map((m, i) => (
            <ellipse key={i} {...m} />
          ))}
        </g>
      )}
      <g className="tree-strands" fill="none" strokeLinecap="round">
        {t.strands.map((s, i) => (
          <path key={i} d={s.d} stroke={s.stroke} strokeWidth={s.width} />
        ))}
      </g>
      {t.veils && (
        <g className="tree-veils">
          {[0, 1, 2].map((c) => (
            <g key={c} filter="url(#tree-veil)">
          {(t.veils ?? []).filter((v) => (v.cluster ?? 0) === c).map((v, i) => (
            <rect
              key={i}
              x={v.x - v.w / 2}
              y={v.y - v.h + 6}
              width={v.w}
              height={v.h}
              transform={`rotate(${v.tilt ?? 0} ${v.x} ${v.y})`}
              fill={`url(#veil-${v.color.slice(1)})`}
              style={{ ['--o' as string]: v.opacity }}
            />
          ))}
            </g>
          ))}
        </g>
      )}
      <g className="tree-body" mask="url(#tree-foot-mask)">
        {t.joints?.map((j, i) => (
          <circle key={`j${i}`} cx={j.x} cy={j.y} r={j.r} fill={j.fill} />
        ))}
        {t.parts.map((p, i) => (
          <path key={i} d={p.d} fill={p.grad ? `url(#limb-${i})` : p.fill} data-d={p.depth} />
        ))}
      </g>
      <g className="tree-tips" filter="url(#tree-glow)">
        {t.tips.map((p, i) => (
          <circle key={i} cx={p.x} cy={p.y} r={p.r} fill={p.fill} />
        ))}
      </g>
    </svg>
  );
});

function squareBox(box: string) {
  const [x, y, w, h] = box.split(' ').map(Number);
  const side = Math.max(w, h);
  return `${x - (side - w) / 2} ${y - (side - h) / 2} ${side} ${side}`;
}

/** The small tree in the logo: a miniature of the big tree, with two or three faint aurora streaks. */
export function TreeIcon({ size = 26, mono = false }: { variant?: TreeVariant; size?: number; mono?: boolean }) {
  const t = treeShape('b');
  const limbs = t.parts.filter((p) => (p.depth ?? 0) <= 4);
  return (
    <svg className="tree-icon" width={size} height={size} viewBox={squareBox(limbsBox(t, 4))} aria-hidden focusable="false">
      <g strokeLinejoin="round">
        {limbs.map((p, i) => {
          const tip = !mono && (p.depth ?? 0) >= 3;
          const x = Number(p.d.slice(1).split(' ')[0]);
          const sweep = ['#9F93CF', '#86A9D6', '#73C2BA'];
          const c = tip ? sweep[Math.max(0, Math.min(2, Math.floor((x - 330) / 130)))] : 'currentColor';
          return <path key={i} d={p.d} fill={c} stroke={c} strokeWidth={Math.max(0, 16 - (p.depth ?? 0) * 3)} />;
        })}
      </g>
    </svg>
  );
}

/** The full, fine-branched tree as a flat engraving (no aurora), for the Hall doors. */
export function TreeEngraving({ size = 640 }: { size?: number }) {
  const t = treeShape('b');
  return (
    <svg className="tree-engraving" width={size} height={size} viewBox={limbsBox(t, 9)} aria-hidden focusable="false">
      <g fill="currentColor">
        {t.parts.map((p, i) => (
          <path key={i} d={p.d} />
        ))}
        {t.joints?.map((j, i) => (
          <circle key={`j${i}`} cx={j.x} cy={j.y} r={j.r} />
        ))}
      </g>
    </svg>
  );
}

/** The app-icon tree: main limbs, points of aurora light at their tips and a soft canopy glow. */
export function TreeGlyph({ className = '' }: { className?: string }) {
  const t = treeShape('b');
  const main = t.parts.filter((p) => (p.depth ?? 0) <= 4);
  const tips = main.filter((p) => p.depth === 4 && p.end).map((p) => p.end!);
  const xs = tips.map((p) => p.x);
  const lo = Math.min(...xs);
  const hi = Math.max(...xs);
  const sweep = (x: number) => {
    const u = (x - lo) / (hi - lo || 1);
    return u < 0.4 ? '#C9BFFF' : u < 0.62 ? '#B5D3FF' : '#A7F3E6';
  };
  const cx = xs.reduce((a, b) => a + b, 0) / (xs.length || 1);
  const cy = tips.reduce((a, p) => a + p.y, 0) / (tips.length || 1);
  const widths = [20, 16, 12, 9, 7];
  return (
    <svg className={`tree-glyph ${className}`} viewBox={limbsBox(t, 4)} aria-hidden focusable="false">
      <defs>
        <radialGradient id="glyph-canopy" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#5EEAD4" stopOpacity="0.5" />
          <stop offset="0.55" stopColor="#93C5FD" stopOpacity="0.25" />
          <stop offset="1" stopColor="#C4B5FD" stopOpacity="0" />
        </radialGradient>
        <filter id="glyph-soft" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="16" />
        </filter>
      </defs>
      <ellipse cx={cx} cy={cy + 20} rx={380} ry={250} fill="url(#glyph-canopy)" />
      <g>
        {main.map((p, i) => (
          <path key={i} d={p.d} fill="#C9D6E8" stroke="#C9D6E8" strokeWidth={widths[p.depth ?? 0]} strokeLinejoin="round" />
        ))}
      </g>
      <g filter="url(#glyph-soft)">
        {tips.map((p, i) => (
          <circle key={i} cx={p.x} cy={p.y} r={22} fill={sweep(p.x)} />
        ))}
      </g>
      <g>
        {tips.map((p, i) => (
          <circle key={i} cx={p.x} cy={p.y} r={10} fill={sweep(p.x)} />
        ))}
      </g>
    </svg>
  );
}
