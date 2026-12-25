"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { LoadingSkeleton } from "@/components/ui/skeleton";
import { fetchMe, type MeState } from "@/components/auth/account-menu";
import { storeWorkspaceId } from "@/components/workspaces/workspace-switcher";

interface InvitePreview {
  workspaceName: string;
  role: string;
  invitedEmail: string;
  expiresAt: string;
  emailMatches: boolean;
  alreadyMember: boolean;
}

function AcceptForm() {
  const params = useSearchParams();
  const token = params.get("token") ?? "";
  const [me, setMe] = useState<MeState | null>(null);
  const [preview, setPreview] = useState<InvitePreview | null>(null);
  const [error, setError] = useState("");
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      const meState = await fetchMe();
      setMe(meState);
      if (!token) {
        setError("This invite link is missing its token. Ask the workspace owner for a fresh link.");
        return;
      }
      if (!meState.user) return;
      const res = await fetch(`/api/workspaces/accept?token=${encodeURIComponent(token)}`)
        .catch(() => null);
      const data = res ? await res.json().catch(() => ({})) : {};
      if (res?.ok) setPreview(data.invite);
      else setError(data.error ?? "This invite link is not valid.");
    })();
  }, [token]);

  const accept = async () => {
    setBusy(true);
    const res = await fetch("/api/workspaces/accept", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    setBusy(false);
    if (res?.ok) {
      storeWorkspaceId(data.workspace.id);
      setDone(data.workspace.name);
    } else {
      setError(data.error ?? "Could not accept this invite.");
    }
  };

  if (!me) return <LoadingSkeleton label="Loading invite…" />;
  if (!me.cloudConfigured) {
    return (
      <p className="text-muted-foreground">
        Cloud accounts are not available right now, so team
        invites cannot be accepted here. The local editor still works.
      </p>
    );
  }
  if (done) {
    return (
      <div className="space-y-3">
        <p>
          You joined <strong>{done}</strong>. It is now your active workspace
          in the editor and schedule — switch back to Personal any time.
        </p>
        <span className="flex gap-2">
          <Button asChild size="sm"><Link href="/editor">Open editor</Link></Button>
          <Button asChild size="sm" variant="outline"><Link href="/workspaces">View workspaces</Link></Button>
        </span>
      </div>
    );
  }
  if (!me.user) {
    return (
      <div className="space-y-3">
        <p className="text-muted-foreground">
          Sign in with the email address this invite was sent to, then open
          this link again to accept.
        </p>
        <Button asChild size="sm">
          <Link href={`/login?next=${encodeURIComponent(`/workspaces/accept?token=${token}`)}`}>
            Sign in
          </Link>
        </Button>
      </div>
    );
  }
  if (error) return <p className="text-muted-foreground">{error}</p>;
  if (!preview) return <p className="text-muted-foreground">Checking invite…</p>;
  if (preview.alreadyMember) {
    return (
      <p className="text-muted-foreground">
        You are already a member of <strong>{preview.workspaceName}</strong>.{" "}
        <Link href="/workspaces" className="vb-link underline underline-offset-4">View your workspaces</Link>
      </p>
    );
  }
  if (!preview.emailMatches) {
    return (
      <p className="text-muted-foreground">
        This invite was sent to <strong>{preview.invitedEmail}</strong>, but
        you are signed in as {me.user.email}. Sign out and sign in with the
        invited address to accept.
      </p>
    );
  }
  return (
    <div className="space-y-3">
      <p>
        Join <strong>{preview.workspaceName}</strong> as{" "}
        {preview.role === "viewer" ? "a viewer (read-only)" : "an editor"}?
        You will see its shared cloud projects, media and posting schedule.
        Your personal projects stay private.
      </p>
      <p className="text-sm text-muted-foreground">
        Invite expires {new Date(preview.expiresAt).toLocaleString()} and
        works once.
      </p>
      <Button size="sm" disabled={busy} onClick={accept}>
        Accept invite
      </Button>
    </div>
  );
}

export function AcceptClient() {
  return (
    <Suspense fallback={<LoadingSkeleton label="Loading invite…" />}>
      <AcceptForm />
    </Suspense>
  );
}
