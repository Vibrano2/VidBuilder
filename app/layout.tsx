import type { Metadata } from "next";
import { Inter } from "next/font/google";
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
      </body>
    </html>
  );
}
