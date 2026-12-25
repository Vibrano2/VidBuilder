"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Menu, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AccountMenu } from "@/components/auth/account-menu";
import { SiteLogo } from "@/components/site-logo";

const NAV = [
  { href: "/#features", label: "Features" },
  { href: "/#how-it-works", label: "How it works" },
  { href: "/pricing", label: "Pricing" },
  { href: "/schedule", label: "Schedule" },
  { href: "/#early-access", label: "Early access" },
];

export function SiteHeader() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <header className="sticky top-0 z-50 w-full border-b border-border/60 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80">
      <div className="container flex h-14 max-w-screen-2xl items-center gap-1 sm:gap-3">
        <Link href="/" aria-label="VidBuilder home" onClick={() => setOpen(false)}
          className="shrink-0 rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#38BDF8]">
          <SiteLogo />
        </Link>
        <nav aria-label="Main" className="ml-2 hidden items-center gap-3 text-sm font-medium min-[769px]:flex xl:ml-4 xl:gap-5">
          {NAV.map((item) => (
            <Link key={item.href} href={item.href}
              className="whitespace-nowrap text-foreground/70 transition-colors hover:text-foreground">
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex shrink-0 items-center gap-1 sm:gap-2">
          <AccountMenu />
          <Button asChild size="sm" className="px-2 text-[13px] sm:px-3 sm:text-sm">
            <Link href="/editor">Open editor</Link>
          </Button>
          <button type="button" onClick={() => setOpen((v) => !v)}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-foreground hover:bg-accent focus-visible:outline-2 focus-visible:outline-[#38BDF8] min-[769px]:hidden"
            aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} aria-controls="mobile-nav">
            {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>
      {open && (
        <nav id="mobile-nav" aria-label="Mobile" className="vb-panel border-t border-border/60 bg-background min-[769px]:hidden">
          <ul className="container flex max-w-screen-2xl flex-col py-2">
            {[...NAV,
              { href: "/editor?onboarding=1", label: "Guide — 3-step sample" },
              { href: "/workspaces", label: "Team workspaces" },
              { href: "/billing", label: "Billing — your plan" },
            ].map((item) => (
              <li key={item.href}>
                <Link href={item.href} onClick={() => setOpen(false)}
                  className="block rounded-md px-2 py-2.5 text-sm font-medium text-foreground/80 hover:bg-accent hover:text-foreground">
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </header>
  );
}
