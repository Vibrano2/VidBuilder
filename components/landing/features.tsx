import { Calendar, Captions, Clapperboard, Download, Mail, Music, Smartphone, Users, Zap } from "lucide-react";

const available = [
  { icon: Clapperboard, title: "AI Assist (your key)",
    description: "Script, voice, caption timing and stock suggestions with your own OpenAI, Gemini or ElevenLabs key." },
  { icon: Captions, title: "Captions & Branding",
    description: "7 templates, 5 caption styles, transitions, overlays and your logo watermark." },
  { icon: Music, title: "Music & Sound Effects",
    description: "Built-in loops and per-scene effects, free to use. Or upload your own track." },
  { icon: Smartphone, title: "Multi-Platform Sizes",
    description: "9:16, 1:1 or 16:9. You upload the export — no auto-posting to TikTok or Instagram." },
  { icon: Calendar, title: "Posting Schedule",
    description: "Calendar, bulk one-per-day queue and posting packs to plan uploads." },
  { icon: Users, title: "Team Workspaces",
    description: "Shared cloud projects and schedule with owner, editor and viewer roles. Needs an invite-only cloud account." },
  { icon: Download, title: "Install & Offline",
    description: "Install to your home screen; the local editor and schedule work offline once loaded." },
];

const planned = [
  { icon: Mail, title: "Email to Video",
    description: "Turn a newsletter issue into a short video recap." },
  { icon: Zap, title: "Fast Cloud Rendering",
    description: "Cloud rendering from prompt to finished file. Today, exports render in your browser." },
];

function FeatureGrid({ items }: { items: typeof available }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {items.map((feature) => (
        <article key={feature.title}
          className="vb-reveal vb-card min-w-0 rounded-lg border border-border bg-card p-5 text-left">
          <feature.icon className="h-8 w-8 text-[#38BDF8]" aria-hidden="true" />
          <h3 className="mt-3 font-bold">{feature.title}</h3>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">{feature.description}</p>
        </article>
      ))}
    </div>
  );
}

export function Features() {
  return (
    <section id="features" className="container max-w-[64rem] space-y-10 py-10 md:py-16">
      <div className="vb-reveal max-w-[42rem] space-y-3 text-left">
        <h2 className="font-heading text-3xl leading-tight md:text-5xl">What you can use today</h2>
        <p className="leading-normal text-muted-foreground sm:text-lg sm:leading-7">
          The editor is free in your browser. Cloud accounts are invite-only,
          and paid plans are not open yet.
        </p>
      </div>
      <div className="space-y-4">
        <h3 className="text-sm font-semibold uppercase tracking-widest text-[#7ED3F7]">
          Available in beta
        </h3>
        <FeatureGrid items={available} />
      </div>
      <div className="space-y-4">
        <h3 className="text-sm font-semibold uppercase tracking-widest text-muted-foreground">
          Planned
        </h3>
        <FeatureGrid items={planned} />
      </div>
    </section>
  );
}
