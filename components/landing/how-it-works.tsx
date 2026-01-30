
export function HowItWorks() {
    return (
        <section id="how-it-works" className="container py-24 md:py-32">
            <div className="mx-auto flex max-w-[58rem] flex-col items-center space-y-4 text-center mb-16">
                <h2 className="font-heading text-3xl leading-[1.1] sm:text-3xl md:text-6xl">
                    How it Works
                </h2>
                <p className="max-w-[85%] leading-normal text-muted-foreground sm:text-lg sm:leading-7">
                    Three simple steps to viral content.
                </p>
            </div>

            <div className="grid md:grid-cols-3 gap-8 relative px-4">
                {/* Connector Line (Desktop) */}
                <div className="hidden md:block absolute top-12 left-[16%] right-[16%] h-0.5 bg-gradient-to-r from-border via-primary/50 to-border border-t border-dashed border-border z-0"></div>

                {[
                    { step: 1, title: "Input Topic", desc: "Type a topic, paste a URL, or forward an email." },
                    { step: 2, title: "AI Generates", desc: "Our engine writes scripts, picks footage, and adds voiceovers." },
                    { step: 3, title: "Auto-Schedule", desc: "Review the output and schedule for all platforms in one click." }
                ].map((item) => (
                    <div key={item.step} className="relative z-10 flex flex-col items-center text-center">
                        <div className="w-24 h-24 rounded-full bg-background border-4 border-muted flex items-center justify-center text-4xl font-bold text-primary shadow-lg mb-6">
                            {item.step}
                        </div>
                        <h3 className="text-xl font-bold mb-2">{item.title}</h3>
                        <p className="text-muted-foreground">{item.desc}</p>
                    </div>
                ))}
            </div>
        </section>
    )
}
