import { Video } from "lucide-react";
import { cn } from "@/lib/utils";

/** VidBuilder logo: sky-to-deep-blue gradient mark + always-visible wordmark. */
export function SiteLogo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-2", className)}>
      <span
        aria-hidden="true"
        className="vb-logo-gradient flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[#04263B]"
      >
        <Video className="h-4 w-4" />
      </span>
      <span className="whitespace-nowrap text-sm font-bold tracking-tight sm:text-base">
        VidBuilder
      </span>
    </span>
  );
}
