import { Button } from "@/components/ui/button"
import { ArrowUpRight } from "lucide-react"

export function EarlyAccess() {
    return (
        <section id="early-access" className="container pb-24 md:pb-32">
            <div className="vb-reveal mx-auto max-w-[64rem] rounded-xl border border-border bg-card px-6 py-12 text-center shadow-2xl md:px-12">
                <h2 className="font-heading text-3xl leading-[1.1] md:text-5xl">
                    Try the editor — beta
                </h2>
                <p className="mx-auto mt-4 max-w-[42rem] leading-normal text-muted-foreground sm:text-lg sm:leading-7">
                    The first piece of VidBuilder is live: a browser editor that turns a
                    script, your voiceover, and visuals into a captioned MP4 — 9:16, 1:1 or 16:9.
                    No account needed — projects save in your browser, on your device,
                    and a dismissible 3-step guide with an editable sample project
                    takes first-time users to a first export.
                    Optional beta accounts sync projects to the cloud, and AI assist
                    (script, voice, caption timing) works with your own OpenAI, Gemini,
                    or ElevenLabs key — usage billed to your provider account.
                    A posting schedule planner (calendar, bulk queue, packs,
                    WoopSocial handoff) helps you plan uploads — VidBuilder
                    does not auto-post to TikTok or Instagram. Creator/Pro
                    paid plans (higher cloud limits, monthly or annual
                    with two months free) are priced on the Pricing page;
                    payments open soon.
                </p>
                <div className="mt-8 flex flex-wrap justify-center gap-3">
                    <Button asChild size="lg" className="h-11 px-8">
                        <a href="/editor?onboarding=1">Start with the guided sample</a>
                    </Button>
                    <Button asChild size="lg" variant="outline" className="h-11 px-8">
                        <a
                            href="https://github.com/Vibrano2/VidBuilder"
                            target="_blank"
                            rel="noreferrer"
                        >
                            Follow on GitHub <ArrowUpRight className="ml-2 h-4 w-4" />
                        </a>
                    </Button>
                </div>
            </div>
        </section>
    )
}
