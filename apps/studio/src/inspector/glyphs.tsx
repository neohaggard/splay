/** Small drawings for layout controls: they show the arrangement itself, turned to match the direction things flow. */

const Svg = ({ children, turn = 0 }: { children: React.ReactNode; turn?: number }) => <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" style={{ rotate: `${turn}deg` }} aria-hidden>{children}</svg>

export const FlowGlyph = ({ row }: { row: boolean }) => <Svg turn={row ? -90 : 0}><rect x="3.5" y="2" width="9" height="3" rx="1" /><rect x="3.5" y="7" width="9" height="3" rx="1" /><path d="M8 12v2.2M6.3 12.8L8 14.5l1.7-1.7" /></Svg>
export const WrapGlyph = () => <Svg><path d="M2.5 4h11M2.5 8h8.3a2.2 2.2 0 010 4.4H8M9.7 10.6L7.9 12.4l1.8 1.8" /></Svg>
export const HugGlyph = ({ tall }: { tall?: boolean }) => <Svg turn={tall ? 90 : 0}><path d="M1.5 8H5M3.3 6.2L5.1 8 3.3 9.8M14.5 8H11M12.7 6.2L10.9 8l1.8 1.8M8 5v6" /></Svg>
export const FillGlyph = ({ tall }: { tall?: boolean }) => <Svg turn={tall ? 90 : 0}><path d="M1.8 3v10M14.2 3v10M4 8h8M5.7 6.3L4 8l1.7 1.7M10.3 6.3L12 8l-1.7 1.7" /></Svg>
export const FixedGlyph = ({ tall }: { tall?: boolean }) => <Svg turn={tall ? 90 : 0}><path d="M2 5.5v5M14 5.5v5M2 8h12" /></Svg>
export const TextAlignGlyph = ({ to }: { to: string }) => { const w = [11, 7, 9]; return <Svg>{w.map((x, i) => { const at = to === "right" ? 13.5 - x : to === "center" ? 8 - x / 2 : 2.5; return <path key={i} d={`M${at} ${4 + i * 4}h${x}`} /> })}</Svg> }
