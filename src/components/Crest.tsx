/** The Don't Try crest: a shield with a single candle over an open book (one thing at a time, in its own
 * light), laurel branches, and the motto Age quod agis on a ribbon. Drawn in one colour (currentColor). */
import { useId } from 'react'

export function Crest({ size = 120, motto = true }: { size?: number; motto?: boolean }) {
  const rid = 'ribbon' + useId().replace(/:/g, '')
  return (
    <svg width={size} height={size * (motto ? 1.12 : 0.98)} viewBox={`0 0 200 ${motto ? 224 : 196}`} fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round" aria-label="Don't Try crest">
      {/* Laurel branches: leaves set along the stem's curve, pointing up it, smaller towards the tip */}
      {[-1, 1].map((side) => (
        <g key={side} transform={side === 1 ? 'translate(200 0) scale(-1 1)' : undefined}>
          <path d="M84 178 C46 168 24 132 34 70" strokeWidth="2.2" />
          {LEAVES.map(([x, y, a, sc, out], i) => (
            <path
              key={i}
              d="M0 0 C-4.5 -6 -4 -14 0 -19 C4 -14 4.5 -6 0 0Z"
              fill="currentColor"
              stroke="none"
              transform={`translate(${x} ${y}) rotate(${a + (out ? -38 : 38)}) scale(${sc})`}
            />
          ))}
        </g>
      ))}
      {/* Shield */}
      <path d="M100 40 L150 52 C150 104 140 140 100 164 C60 140 50 104 50 52 Z" strokeWidth="3.2" />
      <path d="M100 47 L143 57 C143 103 134 135 100 156 C66 135 57 103 57 57 Z" strokeWidth="1.2" />
      {/* Candle and flame */}
      <path d="M100 63 C95 70 96 76 100 79 C104 76 105 70 100 63 Z" fill="currentColor" stroke="none" />
      <rect x="95" y="82" width="10" height="26" rx="1" strokeWidth="2.2" />
      <path d="M88 108 H112" strokeWidth="2.2" />
      {/* Rays */}
      <path d="M82 68 l-6 -4 M118 68 l6 -4 M80 80 h-7 M120 80 h7" strokeWidth="1.6" />
      {/* Open book */}
      <g transform="translate(100 132) scale(0.84) translate(-100 -132)">
      <path d="M100 124 C90 118 78 117 70 119 V140 C78 138 90 139 100 145 C110 139 122 138 130 140 V119 C122 117 110 118 100 124 Z" strokeWidth="2.2" />
      <path d="M100 124 V145" strokeWidth="1.8" />
      <path d="M76 125 C83 124 90 125 95 128 M76 131 C83 130 90 131 95 134 M124 125 C117 124 110 125 105 128 M124 131 C117 130 110 131 105 134" strokeWidth="1.1" />
      </g>
      {motto && (
        <>
          {/* Ribbon */}
          <path d="M22 186 L38 179 C74 193 126 193 162 179 L178 186 L169 196 L178 207 L160 207 C124 217 76 217 40 207 L22 207 L31 196 Z" fill="var(--crest-bg, transparent)" strokeWidth="2.2" />
          <path id={rid} d="M36 199 C74 210 126 210 164 199" stroke="none" />
          <text fontFamily="'EB Garamond', Georgia, serif" fontSize="11.5" letterSpacing="1.6" fill="currentColor" stroke="none" fontWeight="600">
            <textPath href={`#${rid}`} startOffset="50%" textAnchor="middle">
              AGE QVOD AGIS
            </textPath>
          </text>
        </>
      )}
    </svg>
  )
}

// Points along the stem (cubic Bézier 84,178 → 34,70): position, tangent angle, size, and which side.
const LEAVES: [number, number, number, number, boolean][] = (() => {
  const P = [
    [84, 178],
    [46, 168],
    [24, 132],
    [34, 70],
  ]
  const at = (t: number) => {
    const u = 1 - t
    const x = u * u * u * P[0][0] + 3 * u * u * t * P[1][0] + 3 * u * t * t * P[2][0] + t * t * t * P[3][0]
    const y = u * u * u * P[0][1] + 3 * u * u * t * P[1][1] + 3 * u * t * t * P[2][1] + t * t * t * P[3][1]
    const dx = -3 * u * u * P[0][0] + 3 * (u * u - 2 * u * t) * P[1][0] + 3 * (2 * u * t - t * t) * P[2][0] + 3 * t * t * P[3][0]
    const dy = -3 * u * u * P[0][1] + 3 * (u * u - 2 * u * t) * P[1][1] + 3 * (2 * u * t - t * t) * P[2][1] + 3 * t * t * P[3][1]
    return [x, y, (Math.atan2(dy, dx) * 180) / Math.PI + 90] as const
  }
  const out: [number, number, number, number, boolean][] = []
  for (let i = 0; i < 9; i++) {
    const t = 0.1 + i * 0.1
    const [x, y, a] = at(t)
    const sc = 1.05 - i * 0.05
    out.push([+x.toFixed(1), +y.toFixed(1), +a.toFixed(1), +sc.toFixed(2), true])
    out.push([+x.toFixed(1), +y.toFixed(1), +a.toFixed(1), +(sc * 0.92).toFixed(2), false])
  }
  const [x, y, a] = at(1)
  out.push([+x.toFixed(1), +y.toFixed(1), +a.toFixed(1), 0.8, true])
  return out
})()
