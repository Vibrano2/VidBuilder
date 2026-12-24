import type { Metadata } from "next";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { EditorApp } from "@/components/editor/editor-app";

export const metadata: Metadata = {
  title: "Editor (local beta)",
  description: "Build a short in your browser — 9:16, 1:1 or 16:9: script, scenes, voiceover, captions, MP4 export. Projects save on your device.",
};

export default function EditorPage() {
  return (
    <div className="relative flex min-h-screen flex-col">
      <SiteHeader />
      <main className="flex-1">
        <EditorApp />
      </main>
      <SiteFooter />
    </div>
  );
}
