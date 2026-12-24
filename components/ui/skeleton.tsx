import { cn } from "@/lib/utils";

/** Loading placeholder with a CSS shimmer sweep (transform-only,
 * disabled under prefers-reduced-motion — see .vb-skeleton in
 * globals.css). The label stays available to assistive tech and as
 * visible text; the bars are decorative. */
export function LoadingSkeleton({
  label,
  className,
}: {
  label: string;
  className?: string;
}) {
  return (
    <div role="status" aria-label={label} className={cn("space-y-3", className)}>
      <div aria-hidden className="vb-skeleton h-6 w-56 max-w-full rounded-md" />
      <div aria-hidden className="vb-skeleton h-24 w-full rounded-lg" />
      <div aria-hidden className="vb-skeleton h-24 w-full rounded-lg" />
      <p className="text-sm text-muted-foreground">{label}</p>
    </div>
  );
}
