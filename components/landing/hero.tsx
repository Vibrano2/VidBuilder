import Link from "next/link"
import { Button } from "@/components/ui/button"
import { ArrowRight, Play, Sparkles } from "lucide-react"

export function Hero() {
    return (
        <section className="space-y-6 pb-8 pt-6 md:pb-12 md:pt-10 lg:py-32">
            <div className="container flex max-w-[64rem] flex-col items-center gap-4 text-center">
                <Link
                    href="#"
                    className="rounded-2xl bg-muted px-4 py-1.5 text-sm font-medium"
                    target="_blank"
                >
                    Follow along on Twitter
                </Link>
                <h1 className="font-heading text-3xl sm:text-5xl md:text-6xl lg:text-7xl font-bold tracking-tight">
                    Create Viral Shorts with AI <span className="text-primary">10x Faster</span>
                </h1>
                <p className="max-w-[42rem] leading-normal text-muted-foreground sm:text-xl sm:leading-8">
                    VidBuilder autoschedules AI-generated videos for YouTube, TikTok, and Instagram.
                    Turn text into engaging content in seconds.
                </p>
                <div className="space-x-4">
                    <Button size="lg" className="h-11 px-8">
                        Start Creating for Free <ArrowRight className="ml-2 h-4 w-4" />
                    </Button>
                    <Button size="lg" variant="outline" className="h-11 px-8">
                        View Demo <Play className="ml-2 h-4 w-4" />
                    </Button>
                </div>
            </div>

            {/* Dashboard Simulation */}
            <div className="container max-w-6xl mt-16 px-4">
                <div className="rounded-xl border border-border bg-card shadow-2xl relative overflow-hidden">
                    {/* Window Controls */}
                    <div className="h-10 border-b border-border bg-muted/30 flex items-center px-4 space-x-2">
                        <div className="w-3 h-3 rounded-full bg-red-500/20 md:bg-red-500"></div>
                        <div className="w-3 h-3 rounded-full bg-yellow-500/20 md:bg-yellow-500"></div>
                        <div className="w-3 h-3 rounded-full bg-green-500/20 md:bg-green-500"></div>
                    </div>

                    {/* App UI */}
                    <div className="grid grid-cols-12 h-[500px] md:h-[600px] bg-background">
                        {/* Sidebar */}
                        <div className="hidden md:flex col-span-2 border-r border-border flex-col p-4 gap-4">
                            <div className="h-8 w-24 bg-muted rounded-md animate-pulse"></div>
                            <div className="space-y-2 mt-8">
                                <div className="h-4 w-full bg-muted/50 rounded animate-pulse"></div>
                                <div className="h-4 w-3/4 bg-muted/50 rounded animate-pulse"></div>
                                <div className="h-4 w-5/6 bg-muted/50 rounded animate-pulse"></div>
                            </div>
                        </div>

                        {/* Main Content */}
                        <div className="col-span-12 md:col-span-7 p-6 flex flex-col gap-6">
                            {/* Input Area */}
                            <div className="space-y-2">
                                <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                                    <Sparkles className="w-4 h-4 text-primary" />
                                    AI Script Generator
                                </div>
                                <div className="h-24 w-full border border-border rounded-lg p-4 bg-muted/10 relative">
                                    <span className="text-muted-foreground/50">Describe your video topic...</span>
                                    <div className="absolute bottom-4 right-4 h-8 w-24 bg-primary/20 rounded-md"></div>
                                </div>
                            </div>

                            {/* Timeline visualization */}
                            <div className="flex-1 border border-border rounded-lg bg-muted/10 p-4 relative overflow-hidden">
                                <div className="absolute inset-0 flex items-center justify-center">
                                    <div className="text-center space-y-2">
                                        <div className="text-sm text-muted-foreground">Generating Timeline...</div>
                                        <div className="h-2 w-48 bg-muted rounded-full overflow-hidden">
                                            <div className="h-full w-2/3 bg-primary rounded-full"></div>
                                        </div>
                                    </div>
                                </div>

                                {/* Fake tracks */}
                                <div className="mt-auto space-y-2 opacity-30">
                                    <div className="h-12 w-full bg-blue-500/20 rounded-md border border-blue-500/30"></div>
                                    <div className="h-12 w-[80%] bg-purple-500/20 rounded-md border border-purple-500/30"></div>
                                    <div className="h-12 w-[90%] bg-orange-500/20 rounded-md border border-orange-500/30"></div>
                                </div>
                            </div>
                        </div>

                        {/* Properties / Preview */}
                        <div className="hidden md:flex col-span-3 border-l border-border flex-col p-4 gap-4 bg-muted/5">
                            <div className="aspect-[9/16] bg-black rounded-lg border border-border relative overflow-hidden shadow-inner">
                                <div className="absolute inset-0 flex items-center justify-center text-muted-foreground text-xs">
                                    Mobile Preview
                                </div>
                                {/* Fake video content overlays */}
                                <div className="absolute bottom-8 left-4 right-4 h-4 bg-white/20 rounded"></div>
                                <div className="absolute bottom-14 left-4 h-8 w-8 rounded-full bg-white/20"></div>
                                <div className="absolute top-4 right-4 h-6 w-16 bg-red-500 rounded text-white text-[10px] flex items-center justify-center">LIVE</div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </section>
    )
}
