import { APP_MARK } from "../lib/copy";
type Props = { mark?: string; variant?: "hero" | "subtle" };

export function Atmosphere({ mark = APP_MARK, variant = "subtle" }: Props) {
  const glyph = (mark && mark.trim().charAt(0)) || APP_MARK;
  return (
    <div className={`page-mark${variant === "hero" ? " is-hero" : ""}`} aria-hidden="true">
      {glyph}
    </div>
  );
}
