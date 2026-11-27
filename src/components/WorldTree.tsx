import { useEffect, useRef } from 'react';
import { treeShape, type TreeVariant } from '../lib/tree';

/**
 * When a poster is hovered or focused, the two or three aurora streaks nearest to it brighten a little,
 * so the tree feels connected to the poster's glow.
 */
function useNearestGlow(svg: React.RefObject<SVGSVGElement>) {
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const lit = new Set<Element>();
    const clear = () => {
      lit.forEach((v) => v.classList.remove('lit'));
      lit.clear();
    };
    const light = (e: Event) => {
      const card = (e.target as Element | null)?.closest?.('.card');
      clear();
      if (!card) return;
      const box = card.getBoundingClientRect();
      const ctm = el.getScreenCTM();
      if (!ctm) return;
      const pt = new DOMPoint(box.x + box.width / 2, box.y + box.height / 2).matrixTransform(ctm.inverse());
      const veils = [...el.querySelectorAll('.tree-veils rect')].map((v) => {
        const b = (v as SVGRectElement).getBBox();
        return { v, d: Math.hypot(b.x + b.width / 2 - pt.x, b.y + b.height - pt.y) };
      });
      veils.sort((a, b) => a.d - b.d).slice(0, 3).filter((x) => x.d < 420).forEach((x) => {
        x.v.classList.add('lit');
        lit.add(x.v);
      });
    };
    document.addEventListener('pointerover', light);
    document.addEventListener('focusin', light);
    return () => {
      document.removeEventListener('pointerover', light);
      document.removeEventListener('focusin', light);
    };
  }, [svg]);
}

/** The large, faint Yggdrasil behind the content. */
export function WorldTree({ variant }: { variant: TreeVariant }) {
  const t = treeShape(variant);
  const ref = useRef<SVGSVGElement>(null);
  useNearestGlow(ref);
  return (
    <svg ref={ref} className={`world-tree tree-${variant}`} viewBox={t.viewBox ?? '0 0 1000 1000'} aria-hidden focusable="false">
      <defs>
        <filter id="tree-mist" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="40" />
        </filter>
        <filter id="tree-glow" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="7" />
        </filter>
        <filter id="tree-veil" x="-100%" y="-20%" width="300%" height="140%">
          <feGaussianBlur stdDeviation="5" />
        </filter>
        {['#2DD4BF', '#4ADE80', '#60A5FA', '#A78BFA'].map((c) => (
          <linearGradient key={c} id={`veil-${c.slice(1)}`} x1="0" y1="1" x2="0" y2="0">
            <stop offset="0" stopColor={c} stopOpacity="0" />
            <stop offset="0.18" stopColor={c} stopOpacity="1" />
            <stop offset="0.5" stopColor={c} stopOpacity="0.45" />
            <stop offset="1" stopColor={c} stopOpacity="0" />
          </linearGradient>
        ))}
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
        <g className="tree-veils" filter="url(#tree-veil)">
          {t.veils.map((v, i) => (
            <rect key={i} x={v.x} y={v.y} width={v.w} height={v.h} fill={`url(#veil-${v.color.slice(1)})`} style={{ ['--o' as string]: v.opacity }} />
          ))}
        </g>
      )}
      <g className="tree-body">
        {t.parts.map((p, i) => (
          <path key={i} d={p.d} fill={p.fill} />
        ))}
        {t.joints?.map((j, i) => (
          <circle key={`j${i}`} cx={j.x} cy={j.y} r={j.r} fill={j.fill} />
        ))}
      </g>
      <g className="tree-tips" filter="url(#tree-glow)">
        {t.tips.map((p, i) => (
          <circle key={i} cx={p.x} cy={p.y} r={p.r} fill={p.fill} />
        ))}
      </g>
    </svg>
  );
}

/** The small tree in the logo: a miniature of the big tree, with two or three faint aurora streaks. */
export function TreeIcon({ size = 26, mono = false }: { variant?: TreeVariant; size?: number; mono?: boolean }) {
  const t = treeShape('b');
  const limbs = t.parts.filter((p) => (p.depth ?? 0) <= 4);
  // Streaks from the highest tips, so they read at small sizes.
  const streaks = mono ? [] : [...(t.veils ?? [])].sort((a, b) => a.y - b.y).slice(0, 3);
  return (
    <svg className="tree-icon" width={size} height={size} viewBox={t.viewBox} aria-hidden focusable="false">
      <defs>
        <linearGradient id="icon-streak" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0" stopColor="#5EEAD4" stopOpacity="0" />
          <stop offset="0.25" stopColor="#5EEAD4" stopOpacity="0.9" />
          <stop offset="1" stopColor="#C4B5FD" stopOpacity="0" />
        </linearGradient>
      </defs>
      {streaks.map((v, i) => (
        <rect key={i} x={v.x - 14} y={v.y - 60} width={34} height={v.h + 80} fill="url(#icon-streak)" opacity={0.6} />
      ))}
      <g fill="currentColor" stroke="currentColor" strokeLinejoin="round">
        {limbs.map((p, i) => (
          <path key={i} d={p.d} strokeWidth={Math.max(0, 16 - (p.depth ?? 0) * 3)} />
        ))}
      </g>
    </svg>
  );
}
