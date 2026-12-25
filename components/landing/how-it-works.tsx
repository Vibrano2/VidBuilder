export function HowItWorks() {
  const steps = [
    { step: 1, title: "Write or edit a script",
      desc: "Start from the guided sample or a blank project. Each sentence becomes a scene." },
    { step: 2, title: "Add voice & visuals",
      desc: "Upload a voiceover and per-scene images or video. Captions, templates and music render in your browser." },
    { step: 3, title: "Export & plan the post",
      desc: "Export the MP4, download the packaging text, and plan the upload in the schedule. You post it yourself." },
  ];
  return (
    <section id="how-it-works" className="container max-w-[64rem] py-10 md:py-16">
      <div className="vb-reveal max-w-[42rem] space-y-3 text-left">
        <h2 className="font-heading text-3xl leading-tight md:text-5xl">How it works</h2>
        <p className="leading-normal text-muted-foreground sm:text-lg sm:leading-7">
          Three steps, with a guided sample project in the editor.
        </p>
      </div>
      <ol className="mt-10 grid gap-8 md:grid-cols-3">
        {steps.map((item) => (
          <li key={item.step} className="vb-reveal min-w-0 text-left">
            <div className="flex h-12 w-12 items-center justify-center rounded-full border-2 border-[#38BDF8]/60 bg-card text-xl font-bold text-[#7ED3F7]">
              {item.step}
            </div>
            <h3 className="mt-4 text-lg font-bold">{item.title}</h3>
            <p className="mt-1 leading-6 text-muted-foreground">{item.desc}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
