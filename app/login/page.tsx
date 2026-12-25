"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { LoadingSkeleton } from "@/components/ui/skeleton";
import { fetchMe, type MeState } from "@/components/auth/account-menu";
import { SiteLogo } from "@/components/site-logo";
import { ArrowLeft } from "lucide-react";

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
    <div className="mx-auto w-full max-w-md px-4 py-10 sm:py-16">
      <Link href="/" aria-label="VidBuilder home" className="inline-flex rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#38BDF8]">
        <SiteLogo />
      </Link>
      <p className="mt-4">
        <Link href="/" className="vb-link inline-flex items-center gap-1 text-sm font-medium underline-offset-4 hover:underline">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to home
        </Link>
      </p>
      <h1 className="mt-6 font-heading text-3xl">Sign in to VidBuilder</h1>
      <p className="mt-2 text-sm leading-6 text-muted-foreground">
        Email code sign-in — no password. Cloud accounts are{" "}
        <strong className="text-foreground">invite-only</strong> during the
        beta: only invited emails can sign in. No invite yet? The{" "}
        <Link href="/editor" className="vb-link font-medium underline underline-offset-4">
          free beta editor
        </Link>{" "}
        works without an account, saving in your browser.
      </p>
      <div id="request-access" className="mt-4 scroll-mt-20 rounded-md border border-border bg-card p-4 text-sm leading-6">
        <p className="font-medium">Request access</p>
        <p className="mt-1 text-muted-foreground">
          Email{" "}
          <a href="mailto:vidbuilder@gadwaytech.com?subject=VidBuilder%20early%20access"
            className="vb-link font-medium underline underline-offset-4 break-all">
            vidbuilder@gadwaytech.com
          </a>{" "}
          from the address you want invited, and we will add you as places open.
        </p>
      </div>

      {me && !me.cloudConfigured && (
        <div className="mt-6 rounded-md border border-border bg-muted/40 p-4 text-sm">
          Cloud sign-in is not available right now. You can still use the{" "}
          <Link href="/editor" className="vb-link underline underline-offset-4">free beta editor</Link> — projects
          save in your browser.
        </div>
      )}
      {me?.cloudConfigured && !me.emailConfigured && (
        <div className="mt-6 rounded-md border border-border bg-muted/40 p-4 text-sm">
          Email sign-in is not available right now. The{" "}
          <Link href="/editor" className="vb-link underline underline-offset-4">free beta editor</Link> still works.
        </div>
      )}
      {me?.inviteOnly && me.cloudConfigured && (
        <p className="mt-4 rounded-md border border-border bg-muted/40 p-3 text-sm">
          Your email must be on the invite list to sign in. If you were
          invited, request a code below; otherwise use Request access above.
        </p>
      )}
      {me?.user && (
        <p className="mt-4 text-sm">
          You are signed in as <strong>{me.user.email}</strong>.{" "}
          <Link href="/editor" className="vb-link underline underline-offset-4">Open the editor</Link>
        </p>
      )}

      {me?.cloudConfigured && me.emailConfigured && !me.user && (
        <div className="mt-6 space-y-3">
          {step === "email" ? (
            <>
              <label htmlFor="login-email" className="block text-xs font-medium uppercase tracking-wide text-muted-foreground">Email</label>
              <input id="login-email" className={inputCls} type="email" autoComplete="email" value={email}
                onChange={(e) => setEmail(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && requestCode()}
                placeholder="you@example.com" />
              <Button className="w-full" disabled={busy || !email.includes("@")} onClick={requestCode}
                aria-describedby="send-code-help">
                {busy ? "Sending…" : "Send code"}
              </Button>
              <p id="send-code-help" className="text-xs leading-5 text-muted-foreground">
                {busy
                  ? "Sending your code…"
                  : !email.includes("@")
                    ? "Enter your invited email address to enable Send code."
                    : "We will email a 6-digit code to this address."}{" "}
                Codes expire in 10 minutes. If it does not arrive, check your
                spam or junk folder before requesting a new one.
              </p>
            </>
          ) : (
            <>
              {notice && <p className="text-sm text-muted-foreground">{notice}</p>}
              <label htmlFor="login-code" className="block text-xs font-medium uppercase tracking-wide text-muted-foreground">6-digit code</label>
              <input id="login-code" className={inputCls} inputMode="numeric" autoComplete="one-time-code" maxLength={6}
                value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                onKeyDown={(e) => e.key === "Enter" && verify()} placeholder="123456" />
              <Button className="w-full" disabled={busy || code.length !== 6} onClick={verify}
                aria-describedby="code-help">
                {busy ? "Signing in…" : "Sign in"}
              </Button>
              <p id="code-help" className="text-xs leading-5 text-muted-foreground">
                {code.length !== 6
                  ? "Enter all 6 digits to enable Sign in. "
                  : ""}
                The code expires 10 minutes after it was sent — check spam or
                junk if you cannot find it, then request a new code if it has expired.
              </p>
              <button className="vb-link text-sm underline underline-offset-4" onClick={() => { setStep("email"); setCode(""); }}>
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
