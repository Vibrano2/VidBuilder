import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { PwaClient } from "@/components/pwa/pwa-client";
import { THEME_COLOR } from "@/lib/pwa/logic";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });

const description =
  "VidBuilder is an AI short-video generator in development: turn a topic into a ready-to-post short for YouTube, TikTok, and Instagram. Early access coming soon.";

export const metadata: Metadata = {
  title: {
    default: "VidBuilder — AI Short Video Generator (Coming Soon)",
    template: "%s — VidBuilder",
  },
  description,
  keywords: [
    "AI video generator",
    "short-form video",
    "YouTube Shorts",
    "TikTok",
    "Instagram Reels",
    "video automation",
  ],
  openGraph: {
    title: "VidBuilder — AI Short Video Generator (Coming Soon)",
    description,
    siteName: "VidBuilder",
    type: "website",
  },
  twitter: {
    card: "summary",
    title: "VidBuilder — AI Short Video Generator (Coming Soon)",
    description,
  },
  robots: {
    index: true,
    follow: true,
  },
  // PWA (Slice 8): manifest comes from app/manifest.ts; these cover
  // iOS home-screen installs, which ignore parts of the manifest.
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "VidBuilder",
    statusBarStyle: "black-translucent",
  },
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  themeColor: THEME_COLOR,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`dark ${inter.variable}`}>
      <body className="font-sans antialiased bg-background text-foreground">
        {children}
        <PwaClient />
      </body>
    </html>
  );
}
