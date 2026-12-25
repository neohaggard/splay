/** Working: a small hand opening and closing. */
export function Riffle({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" className={className} aria-hidden>
      {[-1, 0, 1].map(i => <rect key={i} x="6" y="3.5" width="8" height="12" rx="1.8" fill="var(--fan-paper, var(--raise))" stroke="currentColor" strokeWidth="1.25" style={{ transformOrigin: "10px 18.5px", "--from": `${i * 6}deg`, "--to": `${i * 32}deg`, animation: "riffle 1100ms ease-in-out infinite" } as React.CSSProperties} />)}
    </svg>
  )
}
