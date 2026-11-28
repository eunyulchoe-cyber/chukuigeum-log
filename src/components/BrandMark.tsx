// 마음장부 mark: an open ledger with a single heart. Geometry is shared with scripts/make-brand-assets.mjs.
const LEFT = "M256 176 C222 156 168 152 120 168 L120 352 C168 336 222 340 256 362 Z";
const RIGHT = "M256 176 C290 156 344 152 392 168 L392 352 C344 336 290 340 256 362 Z";
const HEART = "M324 288 C294 266 288 240 304 228 C315 220 324 226 324 236 C324 226 333 220 344 228 C360 240 354 266 324 288 Z";

type Props = { size?: number; animated?: boolean; className?: string };

export function BrandMark({ size = 120, animated = false, className = "" }: Props) {
  return (
    <svg
      className={`brand-mark${animated ? " is-animated" : ""} ${className}`.trim()}
      viewBox="96 132 320 256"
      width={size}
      height={size * 0.8}
      aria-hidden="true"
      focusable="false"
    >
      <g fill="none" stroke="currentColor" strokeWidth={9} strokeLinejoin="round" strokeLinecap="round">
        <path className="bm-page bm-l" d={LEFT} pathLength={1} />
        <path className="bm-page bm-r" d={RIGHT} pathLength={1} />
        <g className="bm-lines">
          <g opacity={0.28}>
            <path d="M150 222 H226" />
            <path d="M150 254 H226" />
            <path d="M150 286 H200" />
          </g>
        </g>
      </g>
      <path className="bm-heart" d={HEART} fill="var(--gold, #6c1d2c)" />
    </svg>
  );
}
