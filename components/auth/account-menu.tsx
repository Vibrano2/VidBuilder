"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

export interface MeState {
  user: { id: string; email: string; role: string } | null;
  cloudConfigured: boolean;
  emailConfigured: boolean;
  storageConfigured: boolean;
  inviteOnly: boolean;
  billingConfigured?: boolean;
  paystackConfigured?: boolean;
  stripeConfigured?: boolean;
}

export async function fetchMe(): Promise<MeState> {
  try {
    const res = await fetch("/api/auth/me");
    if (res.ok) return (await res.json()) as MeState;
  } catch { /* offline — treat as local mode */ }
  return { user: null, cloudConfigured: false, emailConfigured: false, storageConfigured: false, inviteOnly: false };
}

export function AccountMenu() {
  const [me, setMe] = useState<MeState | null>(null);
  useEffect(() => { fetchMe().then(setMe); }, []);
  if (!me) return null;
  if (!me.user) {
    return (
      <Button asChild size="sm" variant="ghost" className="px-2 text-[13px] sm:px-3 sm:text-sm">
        <Link href="/login">Sign in</Link>
      </Button>
    );
  }
  return (
    <span className="flex items-center gap-2 text-sm">
      <span className="hidden max-w-40 truncate text-muted-foreground lg:inline">{me.user.email}</span>
      <Link href="/workspaces" className="hidden text-foreground/70 hover:text-foreground md:inline">Team</Link>
      <Link href="/billing" className="hidden text-foreground/70 hover:text-foreground md:inline">Billing</Link>
      {me.user.role === "admin" && (
        <Link href="/admin" className="hidden text-foreground/70 hover:text-foreground md:inline">Admin</Link>
      )}
      <Button
        size="sm" variant="ghost" className="px-2 text-[13px] sm:px-3 sm:text-sm"
        onClick={async () => {
          await fetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
          window.location.reload();
        }}
      >
        Sign out
      </Button>
    </span>
  );
}
