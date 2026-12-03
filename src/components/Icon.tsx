const P: Record<string, React.ReactNode> = {
  home: <path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z" />,
  library: (
    <>
      <path d="M4 5h4v15H4zM10 5h4v15h-4z" />
      <path d="m16 6.2 3.8-1 3 14.3-3.8 1z" transform="translate(-2.5 0)" />
    </>
  ),
  download: (
    <>
      <path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5" />
      <path d="M5 19.5h14" />
    </>
  ),
  cloud: (
    <>
      <path d="M7 18.5a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 9.5a4 4 0 0 1-.5 9" />
      <path d="M12 11v8m0 0-3-3m3 3 3-3" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8.5" r="3.8" />
      <path d="M4.5 20.5c1.2-3.6 4-5.5 7.5-5.5s6.3 1.9 7.5 5.5" />
    </>
  ),
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6.2" />
      <path d="m15.2 15.2 4.8 4.8" />
    </>
  ),
  play: <path d="M8 5.5v13l11-6.5z" fill="currentColor" />,
  pause: (
    <>
      <path d="M8 5.5h2.6v13H8zM13.4 5.5H16v13h-2.6z" fill="currentColor" />
    </>
  ),
  back10: (
    <>
      <path d="M12 5a7.5 7.5 0 1 1-7.3 9.2" />
      <path d="M12 2.5 9 5l3 2.5" />
      <text x="12" y="15.6" fontSize="6.6" textAnchor="middle" fill="currentColor" stroke="none" fontFamily="Montserrat, sans-serif" fontWeight="700">10</text>
    </>
  ),
  fwd10: (
    <>
      <path d="M12 5a7.5 7.5 0 1 0 7.3 9.2" />
      <path d="m12 2.5 3 2.5-3 2.5" />
      <text x="12" y="15.6" fontSize="6.6" textAnchor="middle" fill="currentColor" stroke="none" fontFamily="Montserrat, sans-serif" fontWeight="700">10</text>
    </>
  ),
  x: <path d="M6 6l12 12M18 6 6 18" />,
  left: <path d="M15 5l-7 7 7 7" />,
  right: <path d="m9 5 7 7-7 7" />,
  down: <path d="m6 9 6 6 6-6" />,
  plus: <path d="M12 5v14M5 12h14" />,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="8" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  headphones: (
    <>
      <path d="M4.5 16v-3.5a7.5 7.5 0 0 1 15 0V16" />
      <rect x="3.5" y="14" width="4" height="6" rx="1.2" />
      <rect x="16.5" y="14" width="4" height="6" rx="1.2" />
    </>
  ),
  video: (
    <>
      <rect x="3" y="6" width="13" height="12" rx="2" />
      <path d="m16 10.5 5-3v9l-5-3" />
    </>
  ),
  note: (
    <>
      <path d="M5 4.5h14v15H5z" />
      <path d="M8.5 9h7M8.5 12.5h7M8.5 16h4" />
    </>
  ),
  trash: <path d="M5 7h14M10 7V4.8h4V7M7 7l1 12.5h8L17 7" />,
  edit: <path d="M5 19h4L19.5 8.5l-4-4L5 15z" />,
  award: (
    <>
      <circle cx="12" cy="9" r="5.5" />
      <path d="m8.5 13.5-1.5 7 5-2.5 5 2.5-1.5-7" />
    </>
  ),
  expand: <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />,
  doc: (
    <>
      <path d="M6 3.5h8.5L19 8v12.5H6z" />
      <path d="M14 3.5V8.5h5M9 13h7M9 16.5h5" />
    </>
  ),
  quiz: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M9.6 9.6a2.5 2.5 0 1 1 3.4 2.3c-.6.3-1 .8-1 1.5v.6" />
      <circle cx="12" cy="17" r="0.4" fill="currentColor" />
    </>
  ),
}

export function Icon({ name, size = 22, stroke = 1.6, className }: { name: keyof typeof P | string; size?: number; stroke?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={stroke}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {P[name]}
    </svg>
  )
}
