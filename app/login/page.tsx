"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { LoadingSkeleton } from "@/components/ui/skeleton";
import { fetchMe, type MeState } from "@/components/auth/account-menu";

const inputCls = "w-full rounded-md border border-border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring";

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get("next")?.startsWith("/") ? params.get("next")! : "/editor";
  const [me, setMe] = useState<MeState | null>(null);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => { fetchMe().then(setMe); }, []);

  const requestCode = async () => {
    setBusy(true); setError(""); setNotice("");
    try {
      const res = await fetch("/api/auth/request-code", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(data.error ?? "Could not send a code.");
      else { setStep("code"); setNotice(data.message ?? "Check your email for a 6-digit code."); }
    } catch {
      setError("Network error — check your connection and try again.");
    } finally { setBusy(false); }
  };

  const verify = async () => {
    setBusy(true); setError("");
    try {
      const res = await fetch("/api/auth/verify", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, code }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(data.error ?? "Sign-in failed.");
      else router.push(next);
    } catch {
      setError("Network error — check your connection and try again.");
    } finally { setBusy(false); }
  };

  return (
    <div className="mx-auto w-full max-w-md px-4 py-16">
      <h1 className="font-heading text-3xl">Sign in to VidBuilder</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        Email code sign-in — no password. An account syncs your projects to the
        cloud; the editor also works without one, saving in your browser.
      </p>

      {me && !me.cloudConfigured && (
        <div className="mt-6 rounded-md border border-border bg-muted/40 p-4 text-sm">
          Cloud accounts are not configured on this deployment yet, so sign-in is
          unavailable. You can still use the{" "}
          <Link href="/editor" className="underline">local editor</Link> — projects
          save in your browser.
        </div>
      )}
      {me?.cloudConfigured && !me.emailConfigured && (
        <div className="mt-6 rounded-md border border-border bg-muted/40 p-4 text-sm">
          Email sign-in is not configured on this deployment yet. The{" "}
          <Link href="/editor" className="underline">local editor</Link> still works.
        </div>
      )}
      {me?.inviteOnly && me.cloudConfigured && (
        <p className="mt-4 rounded-md border border-border bg-muted/40 p-3 text-sm">
          Accounts are invite-only during the beta. If your email was invited,
          request a code below.
        </p>
      )}
      {me?.user && (
        <p className="mt-4 text-sm">
          You are signed in as <strong>{me.user.email}</strong>.{" "}
          <Link href="/editor" className="underline">Open the editor</Link>
        </p>
      )}

      {me?.cloudConfigured && me.emailConfigured && !me.user && (
        <div className="mt-6 space-y-3">
          {step === "email" ? (
            <>
              <label className="block text-xs font-medium uppercase tracking-wide text-muted-foreground">Email</label>
              <input className={inputCls} type="email" autoComplete="email" value={email}
                onChange={(e) => setEmail(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && requestCode()}
                placeholder="you@example.com" />
              <Button className="w-full" disabled={busy || !email.includes("@")} onClick={requestCode}>
                {busy ? "Sending…" : "Email me a sign-in code"}
              </Button>
            </>
          ) : (
            <>
              {notice && <p className="text-sm text-muted-foreground">{notice}</p>}
              <label className="block text-xs font-medium uppercase tracking-wide text-muted-foreground">6-digit code</label>
              <input className={inputCls} inputMode="numeric" autoComplete="one-time-code" maxLength={6}
                value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                onKeyDown={(e) => e.key === "Enter" && verify()} placeholder="123456" />
              <Button className="w-full" disabled={busy || code.length !== 6} onClick={verify}>
                {busy ? "Signing in…" : "Sign in"}
              </Button>
              <button className="text-sm underline" onClick={() => { setStep("email"); setCode(""); }}>
                Use a different email or request a new code
              </button>
            </>
          )}
          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>
      )}
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<LoadingSkeleton label="Loading sign-in…" className="mx-auto w-full max-w-md px-4 py-6" />}>
      <LoginForm />
    </Suspense>
  );
}
