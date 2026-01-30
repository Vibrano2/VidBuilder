import { Calendar, Clapperboard, Mail, Smartphone, Zap } from "lucide-react"

export function Features() {
    return (
        <section id="features" className="container space-y-6 bg-slate-50 py-8 dark:bg-transparent md:py-12 lg:py-24">
            <div className="mx-auto flex max-w-[58rem] flex-col items-center space-y-4 text-center">
                <h2 className="font-heading text-3xl leading-[1.1] sm:text-3xl md:text-6xl">
                    Complete Video Automation
                </h2>
                <p className="max-w-[85%] leading-normal text-muted-foreground sm:text-lg sm:leading-7">
                    From idea to published video on all your channels. VidBuilder handles the heavy lifting.
                </p>
            </div>
            <div className="mx-auto grid justify-center gap-4 sm:grid-cols-2 md:max-w-[64rem] md:grid-cols-3">
                <div className="relative overflow-hidden rounded-lg border bg-background p-2">
                    <div className="flex h-[180px] flex-col justify-between rounded-md p-6">
                        <Clapperboard className="h-12 w-12 text-primary" />
                        <div className="space-y-2">
                            <h3 className="font-bold">AI Video Generator</h3>
                            <p className="text-sm text-muted-foreground">
                                Convert text prompts into professionally edited videos with stock footage and voiceovers.
                            </p>
                        </div>
                    </div>
                </div>
                <div className="relative overflow-hidden rounded-lg border bg-background p-2">
                    <div className="flex h-[180px] flex-col justify-between rounded-md p-6">
                        <Calendar className="h-12 w-12 text-primary" />
                        <div className="space-y-2">
                            <h3 className="font-bold">Auto-Scheduling</h3>
                            <p className="text-sm text-muted-foreground">
                                Plan your content calendar for months in advance. We post for you automatically.
                            </p>
                        </div>
                    </div>
                </div>
                <div className="relative overflow-hidden rounded-lg border bg-background p-2">
                    <div className="flex h-[180px] flex-col justify-between rounded-md p-6">
                        <Smartphone className="h-12 w-12 text-primary" />
                        <div className="space-y-2">
                            <h3 className="font-bold">Multi-Platform</h3>
                            <p className="text-sm text-muted-foreground">
                                Optimized for YouTube Shorts, TikTok, and Instagram Reels aspect ratios.
                            </p>
                        </div>
                    </div>
                </div>
                <div className="relative overflow-hidden rounded-lg border bg-background p-2">
                    <div className="flex h-[180px] flex-col justify-between rounded-md p-6">
                        <Mail className="h-12 w-12 text-primary" />
                        <div className="space-y-2">
                            <h3 className="font-bold">Email to Video</h3>
                            <p className="text-sm text-muted-foreground">
                                Turn your newsletters into engaging video recaps automatically.
                            </p>
                        </div>
                    </div>
                </div>
                <div className="relative overflow-hidden rounded-lg border bg-background p-2">
                    <div className="flex h-[180px] flex-col justify-between rounded-md p-6">
                        <Zap className="h-12 w-12 text-primary" />
                        <div className="space-y-2">
                            <h3 className="font-bold">Lightning Fast</h3>
                            <p className="text-sm text-muted-foreground">
                                Generate videos in under 60 seconds using our distributed cloud rendering.
                            </p>
                        </div>
                    </div>
                </div>
                <div className="relative overflow-hidden rounded-lg border bg-background p-2">
                    <div className="flex h-[180px] flex-col justify-between rounded-md p-6">
                        <div className="h-12 w-12 rounded-full bg-primary/10 flex items-center justify-center font-bold text-primary text-xl">
                            +
                        </div>
                        <div className="space-y-2">
                            <h3 className="font-bold">And much more</h3>
                            <p className="text-sm text-muted-foreground">
                                Subtitles, translations, dubbing, and custom branding.
                            </p>
                        </div>
                    </div>
                </div>
            </div>
        </section>
    )
}
