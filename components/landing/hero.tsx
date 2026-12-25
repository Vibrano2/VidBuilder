import Link from "next/link";
import { Button } from "@/components/ui/button";
import { ArrowRight } from "lucide-react";

export function Hero() {
  return (
    <section className="pb-10 pt-8 md:pb-14 md:pt-14">
      <div className="container flex max-w-[64rem] flex-col items-center gap-4 text-center">
        <Link href="/editor"
          className="vb-enter rounded-full border border-border bg-card px-4 py-1.5 text-sm font-medium text-[#A5E3FF]">
          Free beta editor is live — no account needed
        </Link>
        <h1 className="vb-enter vb-enter-1 font-heading text-3xl font-bold tracking-tight sm:text-5xl md:text-6xl">
          Create viral shorts with AI,{" "}
          <span className="text-[#7ED3F7]">from a single idea</span>
        </h1>
        <p className="vb-enter vb-enter-2 max-w-[42rem] leading-normal text-muted-foreground sm:text-xl sm:leading-8">
          Turn a script, your voiceover and visuals into a captioned MP4
          for YouTube, TikTok and Instagram — right in your browser.
        </p>
        <div className="vb-enter vb-enter-3 flex flex-wrap justify-center gap-3">
          <Button asChild size="lg" className="h-11 px-6 sm:px-8">
            <Link href="/editor?onboarding=1">
              Try the free beta editor <ArrowRight className="ml-2 h-4 w-4" />
            </Link>
          </Button>
          <Button asChild size="lg" variant="outline" className="h-11 px-6 sm:px-8">
            <Link href="#early-access">Join early access</Link>
          </Button>
        </div>
        <p className="vb-enter vb-enter-3 text-sm text-muted-foreground">
          Free to start locally. Cloud sync is invite-only during the beta.
        </p>
      </div>

      {/* Small, honest preview built from the live editor's own labels and
          layout (script / scenes / 9:16 preview / export) — not a
          concept dashboard and not a playable video. */}
      <div className="vb-enter vb-enter-4 container mt-10 max-w-4xl">
        <p className="mb-3 text-left text-xs font-medium uppercase tracking-widest text-muted-foreground">
          Beta editor preview — illustrative layout of the live editor
        </p>
        <div className="overflow-hidden rounded-xl border border-border bg-card shadow-2xl">
          <div className="flex h-10 items-center gap-2 border-b border-border bg-muted/40 px-4">
            <span className="vb-logo-gradient h-3 w-3 rounded-full" aria-hidden="true" />
            <span className="min-w-0 truncate text-xs text-muted-foreground">
              VidBuilder Editor — local beta, projects save in this browser
            </span>
            <span className="ml-auto shrink-0 rounded-md bg-[#7ED3F7] px-2.5 py-1 text-xs font-medium text-[#04263B]">
              Export MP4
            </span>
          </div>
          <div className="grid gap-4 bg-background p-4 sm:grid-cols-[minmax(0,1fr)_150px] sm:p-5">
            <div className="min-w-0 space-y-3">
              <div className="rounded-lg border border-border p-3">
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Script</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  Each sentence becomes a scene. Around 70–90 words makes a
                  30–40 second short.
                </p>
              </div>
              <div className="space-y-2" aria-hidden="true">
                <div className="rounded-md border border-[#38BDF8]/50 bg-[#38BDF8]/15 px-3 py-2 text-xs">#1 Scene — caption text</div>
                <div className="w-[85%] rounded-md border border-border bg-muted/50 px-3 py-2 text-xs text-muted-foreground">#2 Scene — voiceover</div>
                <div className="w-[92%] rounded-md border border-border bg-muted/50 px-3 py-2 text-xs text-muted-foreground">#3 Scene — visuals &amp; captions</div>
              </div>
              <p className="text-xs text-muted-foreground">
                Templates, caption styles, built-in music and transitions —
                rendered on your device.
              </p>
            </div>
            <div className="mx-auto w-[150px] shrink-0">
              {/* Neutral dark preview frame, as in the editor. Static:
                  deliberately no play button. */}
              <div className="flex aspect-[9/16] flex-col justify-end rounded-lg border border-border bg-[#111111] p-3">
                <p className="text-center text-xs font-medium leading-5 text-white">
                  Your caption appears here
                </p>
                <p className="mt-2 text-center text-[11px] text-white/60">9:16 preview</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
