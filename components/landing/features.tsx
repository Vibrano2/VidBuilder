import { Calendar, Captions, Clapperboard, Mail, Smartphone, Zap } from "lucide-react"

const features = [
    {
        icon: Clapperboard,
        title: "AI Assist (your key)",
        description: "AI script, voiceover, exact caption timing, stock suggestions, and packaging — using your own OpenAI, Gemini, or ElevenLabs key.",
        status: "Beta",
    },
    {
        icon: Calendar,
        title: "Posting Schedule",
        description: "Calendar and bulk one-per-day queue with posting packs and a WoopSocial handoff. You upload; optional YouTube upload beta can schedule publish.",
        status: "Beta",
    },
    {
        icon: Smartphone,
        title: "Multi-Platform",
        description: "Output sized and formatted for YouTube Shorts, TikTok, and Instagram Reels.",
    },
    {
        icon: Mail,
        title: "Email to Video",
        description: "Turn a newsletter issue into a short video recap.",
    },
    {
        icon: Zap,
        title: "Fast Rendering",
        description: "Cloud rendering designed to take a video from prompt to finished file quickly.",
    },
    {
        icon: Captions,
        title: "Captions & Branding",
        description: "Burned-in subtitles, translations, and your own branding on every video.",
    },
]

export function Features() {
    return (
        <section id="features" className="container space-y-6 py-8 md:py-12 lg:py-24">
            <div className="mx-auto flex max-w-[58rem] flex-col items-center space-y-4 text-center">
                <h2 className="font-heading text-3xl leading-[1.1] sm:text-3xl md:text-6xl">
                    What we&apos;re building
                </h2>
                <p className="max-w-[85%] leading-normal text-muted-foreground sm:text-lg sm:leading-7">
                    The editor, bring-your-own-key AI assist, and posting
                    schedule planner are in beta. Auto-posting to TikTok and
                    Instagram is not part of the service.
                </p>
            </div>
            <div className="mx-auto grid justify-center gap-4 sm:grid-cols-2 md:max-w-[64rem] md:grid-cols-3">
                {features.map((feature) => (
                    <div key={feature.title} className="relative overflow-hidden rounded-lg border bg-background p-2">
                        <div className="flex h-[200px] flex-col justify-between rounded-md p-6">
                            <div className="flex items-start justify-between">
                                <feature.icon className="h-12 w-12 text-primary" />
                                <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground">
                                    {"status" in feature ? feature.status : "Planned"}
                                </span>
                            </div>
                            <div className="space-y-2">
                                <h3 className="font-bold">{feature.title}</h3>
                                <p className="text-sm text-muted-foreground">{feature.description}</p>
                            </div>
                        </div>
                    </div>
                ))}
            </div>
        </section>
    )
}
