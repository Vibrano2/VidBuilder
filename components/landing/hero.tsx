import Link from "next/link"
import { Button } from "@/components/ui/button"
import { ArrowRight, Sparkles } from "lucide-react"

export function Hero() {
    return (
        <section className="space-y-6 pb-8 pt-6 md:pb-12 md:pt-10 lg:py-32">
            <div className="container flex max-w-[64rem] flex-col items-center gap-4 text-center">
                <Link
                    href="#early-access"
                    className="vb-enter rounded-2xl bg-muted px-4 py-1.5 text-sm font-medium"
                >
                    In development — early access coming soon
                </Link>
                <h1 className="vb-enter vb-enter-1 font-heading text-3xl sm:text-5xl md:text-6xl lg:text-7xl font-bold tracking-tight">
                    Create viral shorts with AI, <span className="text-primary">from a single idea</span>
                </h1>
                <p className="vb-enter vb-enter-2 max-w-[42rem] leading-normal text-muted-foreground sm:text-xl sm:leading-8">
                    VidBuilder is being built to turn a topic into a ready-to-post short video —
                    script, voiceover, visuals, and scheduling for YouTube, TikTok, and Instagram.
                    It is not open yet; early access is coming soon.
                </p>
                <div className="vb-enter vb-enter-3 flex flex-wrap justify-center gap-4">
                    <Button asChild size="lg" className="h-11 px-8">
                        <Link href="#early-access">
                            Get early-access updates <ArrowRight className="ml-2 h-4 w-4" />
                        </Link>
                    </Button>
                    <Button asChild size="lg" variant="outline" className="h-11 px-8">
                        <Link href="#features">See what&apos;s planned</Link>
                    </Button>
                </div>
            </div>

            {/* Concept preview of the planned dashboard — not the live product */}
            <div className="vb-enter vb-enter-4 container max-w-6xl mt-16 px-4">
                <p className="mb-3 text-center text-xs font-medium uppercase tracking-widest text-muted-foreground">
                    Concept preview — the product is still in development
                </p>
                <div className="rounded-xl border border-border bg-card shadow-2xl relative overflow-hidden">
                    <div className="h-10 border-b border-border bg-muted/30 flex items-center px-4 space-x-2">
                        <div className="w-3 h-3 rounded-full bg-red-500/20 md:bg-red-500"></div>
                        <div className="w-3 h-3 rounded-full bg-yellow-500/20 md:bg-yellow-500"></div>
                        <div className="w-3 h-3 rounded-full bg-green-500/20 md:bg-green-500"></div>
                        <span className="pl-3 text-xs text-muted-foreground">VidBuilder dashboard — concept</span>
                    </div>

                    <div className="grid grid-cols-12 h-[500px] md:h-[600px] bg-background">
                        {/* Sidebar */}
                        <div className="hidden md:flex col-span-2 border-r border-border flex-col p-4 gap-4">
                            <div className="text-sm font-bold">VidBuilder</div>
                            <div className="space-y-3 mt-8 text-sm text-muted-foreground">
                                <div>Create</div>
                                <div className="text-muted-foreground/60">Library</div>
                                <div className="text-muted-foreground/60">Schedule</div>
                                <div className="text-muted-foreground/60">Channels</div>
                            </div>
                        </div>

                        {/* Main Content */}
                        <div className="col-span-12 md:col-span-7 p-6 flex flex-col gap-6">
                            <div className="space-y-2">
                                <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                                    <Sparkles className="w-4 h-4 text-primary" />
                                    AI Script Generator (planned)
                                </div>
                                <div className="h-24 w-full border border-border rounded-lg p-4 bg-muted/10 relative">
                                    <span className="text-muted-foreground/50">Describe your video topic...</span>
                                    <div className="absolute bottom-4 right-4 h-8 px-3 flex items-center bg-primary/20 rounded-md text-xs text-muted-foreground">
                                        Generate
                                    </div>
                                </div>
                            </div>

                            {/* Planned timeline */}
                            <div className="flex-1 border border-border rounded-lg bg-muted/10 p-4 relative overflow-hidden flex flex-col">
                                <div className="text-sm text-muted-foreground mb-4">Planned editing timeline</div>
                                <div className="mt-auto space-y-2">
                                    <div className="h-12 w-full bg-blue-500/20 rounded-md border border-blue-500/30 flex items-center px-3 text-xs text-muted-foreground">Script</div>
                                    <div className="h-12 w-[80%] bg-purple-500/20 rounded-md border border-purple-500/30 flex items-center px-3 text-xs text-muted-foreground">Voiceover</div>
                                    <div className="h-12 w-[90%] bg-orange-500/20 rounded-md border border-orange-500/30 flex items-center px-3 text-xs text-muted-foreground">Visuals &amp; captions</div>
                                </div>
                            </div>
                        </div>

                        {/* Preview */}
                        <div className="hidden md:flex col-span-3 border-l border-border flex-col p-4 gap-4 bg-muted/5">
                            <div className="aspect-[9/16] bg-black rounded-lg border border-border relative overflow-hidden shadow-inner">
                                <div className="absolute inset-0 flex items-center justify-center text-muted-foreground text-xs text-center px-4">
                                    9:16 mobile preview (concept)
                                </div>
                                <div className="absolute bottom-8 left-4 right-4 h-4 bg-white/20 rounded"></div>
                                <div className="absolute bottom-14 left-4 h-8 w-8 rounded-full bg-white/20"></div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </section>
    )
}
