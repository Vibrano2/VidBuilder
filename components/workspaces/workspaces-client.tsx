"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { LoadingSkeleton } from "@/components/ui/skeleton";
import { fetchMe, type MeState } from "@/components/auth/account-menu";
import {
  fetchWorkspaces, storeWorkspaceId, type WorkspaceSummary,
} from "@/components/workspaces/workspace-switcher";
import {
  CAPTION_STYLES, CAPTION_STYLE_IDS, TEMPLATES, TEMPLATE_IDS,
} from "@/lib/editor/types";
import type { WorkspaceRole } from "@/lib/workspaces/brand";

const inputCls = "w-full rounded-md border border-border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring";
const labelCls = "text-xs font-medium uppercase tracking-wide text-muted-foreground";

interface Member { userId: string; email: string; role: WorkspaceRole; joinedAt: string }
interface Invite { id: string; email: string; role: string; expiresAt: string; createdAt: string }

async function api(path: string, init?: RequestInit) {
  const res = await fetch(path, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  }).catch(() => null);
  const data = res ? await res.json().catch(() => ({})) : {};
  return { ok: Boolean(res?.ok), status: res?.status ?? 0, data };
}

export function WorkspacesClient() {
  const router = useRouter();
  const [me, setMe] = useState<MeState | null>(null);
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState("");
  const [newName, setNewName] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<"editor" | "viewer">("editor");
  const [lastInvite, setLastInvite] = useState<{
    acceptUrl: string; emailSent: boolean; emailNote: string | null; betaWarning: string | null;
  } | null>(null);
  const [brandDraft, setBrandDraft] = useState<{
    primaryColor: string; accentColor: string;
    defaultCaptionStyle: string; defaultTemplate: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    setWorkspaces(await fetchWorkspaces());
  }, []);

  useEffect(() => {
    (async () => {
      const meState = await fetchMe();
      setMe(meState);
      if (meState.user) await refresh();
      setLoading(false);
    })();
  }, [refresh]);

  const open = workspaces.find((w) => w.id === openId) ?? null;

  const loadDetail = useCallback(async (ws: WorkspaceSummary) => {
    const m = await api(`/api/workspaces/${ws.id}/members`);
    if (m.ok) setMembers(m.data.members ?? []);
    if (ws.role === "owner") {
      const i = await api(`/api/workspaces/${ws.id}/invites`);
      if (i.ok) setInvites(i.data.invites ?? []);
    } else {
      setInvites([]);
    }
    setBrandDraft({
      primaryColor: ws.brandKit.primaryColor ?? "",
      accentColor: ws.brandKit.accentColor ?? "",
      defaultCaptionStyle: ws.brandKit.defaultCaptionStyle ?? "",
      defaultTemplate: ws.brandKit.defaultTemplate ?? "",
    });
  }, []);

  const toggleOpen = async (ws: WorkspaceSummary) => {
    if (openId === ws.id) { setOpenId(null); return; }
    setOpenId(ws.id);
    setLastInvite(null);
    await loadDetail(ws);
  };

  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    try { await fn(); } finally { setBusy(false); }
  };

  const create = () => act(async () => {
    const r = await api("/api/workspaces", {
      method: "POST", body: JSON.stringify({ name: newName }),
    });
    if (!r.ok) { setNotice(r.data.error ?? "Could not create the workspace."); return; }
    setNewName("");
    setNotice(`Workspace "${r.data.workspace.name}" created. Invite your team below — shared projects, media and schedule live under it in the editor and planner.`);
    await refresh();
    setOpenId(r.data.workspace.id);
    await loadDetail(r.data.workspace as WorkspaceSummary);
  });

  const invite = (ws: WorkspaceSummary) => act(async () => {
    const r = await api(`/api/workspaces/${ws.id}/invites`, {
      method: "POST", body: JSON.stringify({ email: inviteEmail, role: inviteRole }),
    });
    if (!r.ok) { setNotice(r.data.error ?? "Could not create that invite."); return; }
    setInviteEmail("");
    setLastInvite(r.data);
    setNotice(r.data.emailSent
      ? `Invite emailed to ${r.data.invite.email}. The link below also works if they need it resent.`
      : "Invite created — share the link below with them.");
    await loadDetail(ws);
  });

  const saveBrand = (ws: WorkspaceSummary) => act(async () => {
    if (!brandDraft) return;
    const r = await api(`/api/workspaces/${ws.id}`, {
      method: "PATCH",
      body: JSON.stringify({
        brand: {
          primaryColor: brandDraft.primaryColor || null,
          accentColor: brandDraft.accentColor || null,
          defaultCaptionStyle: brandDraft.defaultCaptionStyle || null,
          defaultTemplate: brandDraft.defaultTemplate || null,
        },
      }),
    });
    if (!r.ok) { setNotice(r.data.error ?? "Could not save the brand kit."); return; }
    setNotice("Brand kit saved. New projects created in this workspace will start from it; existing projects are unchanged.");
    await refresh();
  });

  const uploadLogo = (ws: WorkspaceSummary, file: File) => act(async () => {
    if (!file.type.startsWith("image/")) {
      setNotice("The workspace logo must be an image file (PNG with transparency works best).");
      return;
    }
    if (!me?.storageConfigured) {
      setNotice("Cloud media storage is not available yet, so a shared logo cannot be uploaded. Colours and defaults below still work.");
      return;
    }
    const presign = await api("/api/media/presign", {
      method: "POST",
      body: JSON.stringify({
        mime: file.type, sizeBytes: file.size, workspaceId: ws.id,
        licence: { name: file.name },
      }),
    });
    if (!presign.ok) { setNotice(presign.data.error ?? "Logo upload could not start."); return; }
    const put = await fetch(presign.data.uploadUrl, {
      method: "PUT", headers: { "Content-Type": file.type }, body: file,
    }).catch(() => null);
    if (!put?.ok) { setNotice("Logo upload failed — nothing was changed."); return; }
    const r = await api(`/api/workspaces/${ws.id}`, {
      method: "PATCH", body: JSON.stringify({ brand: { logoAssetId: presign.data.assetId } }),
    });
    if (!r.ok) { setNotice(r.data.error ?? "Logo uploaded but could not be set as the brand logo."); return; }
    setNotice("Brand logo set. New projects in this workspace will use it as their watermark.");
    await refresh();
  });

  if (loading) return <LoadingSkeleton label="Loading workspaces…" />;
  if (!me?.cloudConfigured) {
    return (
      <p className="text-muted-foreground">
        Team workspaces need an invite-only cloud account, which is not
        available right now. The free beta editor keeps working without an account.
      </p>
    );
  }
  if (!me.user) {
    return (
      <p className="text-muted-foreground">
        <Link href="/login?next=/workspaces" className="vb-link underline underline-offset-4">Sign in</Link>{" "}
        to create or join a team workspace. If you were invited, open your
        invite link after signing in with the invited email address.
      </p>
    );
  }

  return (
    <div className="space-y-6">
      {notice && (
        <div className="rounded-md border border-border bg-muted/40 px-3 py-2 text-sm">{notice}</div>
      )}

      <section className="space-y-3 rounded-lg border border-border p-4">
        <h2 className="font-semibold">Create a team workspace</h2>
        <p className="text-sm text-muted-foreground">
          Shared cloud projects, media and posting schedule for your team.
          Viewers are read-only, editors can create and edit, the owner
          manages members and the brand kit. Seats follow the owner&apos;s
          plan (Creator 3, Pro 10; while payments are closed the beta gate
          allows Creator-level seats). Your personal projects stay personal.
        </p>
        <div className="flex flex-wrap gap-2">
          <input
            className={`${inputCls} max-w-xs`} placeholder="Workspace name"
            value={newName} onChange={(e) => setNewName(e.target.value)}
          />
          <Button size="sm" disabled={busy || !newName.trim()} onClick={create}>
            Create workspace
          </Button>
        </div>
      </section>

      {workspaces.length === 0 && (
        <p className="text-sm text-muted-foreground">
          You are not in any team workspace yet. Create one above, or accept
          an invite link someone sent you.
        </p>
      )}

      {workspaces.map((ws) => (
        <section key={ws.id} className="space-y-3 rounded-lg border border-border p-4">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-semibold">{ws.name}</h2>
            <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium">
              {ws.role}
            </span>
            <span className="text-sm text-muted-foreground">
              {ws.memberCount}/{ws.seatLimit} seats · owner {ws.ownerEmail}
              {ws.ownerPlanName ? ` (${ws.ownerPlanName} plan)` : ""} ·{" "}
              {ws.projectCount}{ws.maxProjects ? `/${ws.maxProjects}` : ""} projects ·{" "}
              {ws.scheduledCount}{ws.maxScheduledPosts ? `/${ws.maxScheduledPosts}` : ""} scheduled
            </span>
            <span className="ml-auto flex gap-2">
              <Button size="sm" variant="outline" onClick={() => {
                storeWorkspaceId(ws.id);
                router.push("/editor");
              }}>
                Open in editor
              </Button>
              <Button size="sm" variant="outline" onClick={() => toggleOpen(ws)}>
                {openId === ws.id ? "Hide" : "Manage"}
              </Button>
            </span>
          </div>

          {open?.id === ws.id && (
            <div className="space-y-5">
              {/* Members */}
              <div className="space-y-2">
                <h3 className="text-sm font-semibold">Members</h3>
                {members.map((m) => (
                  <div key={m.userId} className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-medium">{m.email}</span>
                    <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{m.role}</span>
                    {ws.role === "owner" && m.role !== "owner" && (
                      <>
                        <select
                          aria-label={`Role for ${m.email}`}
                          className="rounded-md border border-border bg-background px-2 py-1 text-sm"
                          value={m.role}
                          disabled={busy}
                          onChange={(e) => act(async () => {
                            const r = await api(`/api/workspaces/${ws.id}/members/${m.userId}`, {
                              method: "PATCH", body: JSON.stringify({ role: e.target.value }),
                            });
                            setNotice(r.ok ? `${m.email} is now ${e.target.value}.` : (r.data.error ?? "Role change failed."));
                            await loadDetail(ws);
                          })}
                        >
                          <option value="editor">editor</option>
                          <option value="viewer">viewer</option>
                        </select>
                        <button
                          className="vb-link underline underline-offset-4" disabled={busy}
                          onClick={() => {
                            if (!window.confirm(`Make ${m.email} the owner of "${ws.name}"? You stay on as an editor, and their plan will govern seats and quotas.`)) return;
                            void act(async () => {
                              const r = await api(`/api/workspaces/${ws.id}/transfer`, {
                                method: "POST", body: JSON.stringify({ userId: m.userId }),
                              });
                              setNotice(r.ok ? `Ownership transferred to ${m.email}.` : (r.data.error ?? "Transfer failed."));
                              await refresh();
                              setOpenId(null);
                            });
                          }}
                        >
                          Make owner
                        </button>
                        <button
                          className="vb-link underline underline-offset-4" disabled={busy}
                          onClick={() => {
                            if (!window.confirm(`Remove ${m.email} from "${ws.name}"? They immediately lose access to its shared projects, media and schedule. Their personal data is untouched.`)) return;
                            void act(async () => {
                              const r = await api(`/api/workspaces/${ws.id}/members/${m.userId}`, { method: "DELETE" });
                              setNotice(r.ok ? `${m.email} removed.` : (r.data.error ?? "Removal failed."));
                              await refresh();
                              await loadDetail(ws);
                            });
                          }}
                        >
                          Remove
                        </button>
                      </>
                    )}
                  </div>
                ))}
                {ws.role !== "owner" && (
                  <button
                    className="vb-link text-sm underline underline-offset-4" disabled={busy}
                    onClick={() => {
                      if (!window.confirm(`Leave "${ws.name}"? You will lose access to its shared projects, media and schedule.`)) return;
                      void act(async () => {
                        const r = await api(`/api/workspaces/${ws.id}/leave`, { method: "POST" });
                        setNotice(r.ok ? `You left "${ws.name}".` : (r.data.error ?? "Could not leave."));
                        await refresh();
                        setOpenId(null);
                      });
                    }}
                  >
                    Leave workspace
                  </button>
                )}
              </div>

              {/* Invites (owner) */}
              {ws.role === "owner" && (
                <div className="space-y-2">
                  <h3 className="text-sm font-semibold">Invite by email</h3>
                  <div className="flex flex-wrap gap-2">
                    <input
                      className={`${inputCls} max-w-xs`} type="email"
                      placeholder="teammate@example.com"
                      value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)}
                    />
                    <select
                      aria-label="Invite role"
                      className="rounded-md border border-border bg-background px-2 py-1 text-sm"
                      value={inviteRole}
                      onChange={(e) => setInviteRole(e.target.value as "editor" | "viewer")}
                    >
                      <option value="editor">editor</option>
                      <option value="viewer">viewer</option>
                    </select>
                    <Button size="sm" disabled={busy || !inviteEmail.trim()} onClick={() => invite(ws)}>
                      Send invite
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {me.emailConfigured
                      ? "The invite is emailed and the link is also shown here to copy."
                      : "Invite email is not available right now, so invites are not emailed — copy the link shown here and share it yourself."}{" "}
                    Links expire, work once, and only for the invited email address.
                  </p>
                  {lastInvite && (
                    <div className="space-y-1 rounded-md border border-border bg-muted/40 px-3 py-2 text-sm">
                      <p className="break-all">
                        Invite link: <span className="font-mono text-xs">{lastInvite.acceptUrl}</span>{" "}
                        <button
                          className="vb-link underline underline-offset-4"
                          onClick={() => {
                            void navigator.clipboard?.writeText(lastInvite.acceptUrl)
                              .then(() => setNotice("Invite link copied."))
                              .catch(() => setNotice("Copy failed — select the link text manually."));
                          }}
                        >
                          Copy
                        </button>
                      </p>
                      {lastInvite.emailNote && <p>{lastInvite.emailNote}</p>}
                      {lastInvite.betaWarning && <p>{lastInvite.betaWarning}</p>}
                    </div>
                  )}
                  {invites.length > 0 && (
                    <div className="space-y-1 text-sm">
                      <p className={labelCls}>Pending invites</p>
                      {invites.map((i) => (
                        <div key={i.id} className="flex flex-wrap items-center gap-2">
                          <span>{i.email}</span>
                          <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{i.role}</span>
                          <span className="text-muted-foreground">
                            expires {new Date(i.expiresAt).toLocaleDateString()}
                          </span>
                          <button
                            className="vb-link underline underline-offset-4" disabled={busy}
                            onClick={() => act(async () => {
                              const r = await api(`/api/workspaces/${ws.id}/invites/${i.id}`, { method: "DELETE" });
                              setNotice(r.ok ? `Invite for ${i.email} revoked.` : (r.data.error ?? "Revoke failed."));
                              await loadDetail(ws);
                            })}
                          >
                            Revoke
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Brand kit */}
              <div className="space-y-2">
                <h3 className="text-sm font-semibold">Brand kit</h3>
                <p className="text-sm text-muted-foreground">
                  New projects created while this workspace is active start
                  with the logo as watermark, the accent colour, and the
                  default template/caption style. Everything stays editable
                  per project; existing projects never change.
                  {ws.brandKit.logo
                    ? ` Current logo: ${ws.brandKit.logo.name}.`
                    : " No logo set yet."}
                </p>
                {ws.role === "owner" && brandDraft ? (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-end gap-3">
                      <label className="space-y-1">
                        <span className={labelCls}>Primary colour</span>
                        <span className="flex items-center gap-2">
                          <input
                            type="color" aria-label="Primary colour picker"
                            value={brandDraft.primaryColor || "#f59e0b"}
                            onChange={(e) => setBrandDraft({ ...brandDraft, primaryColor: e.target.value })}
                          />
                          <input
                            className={`${inputCls} w-28`} placeholder="#f59e0b"
                            value={brandDraft.primaryColor}
                            onChange={(e) => setBrandDraft({ ...brandDraft, primaryColor: e.target.value })}
                          />
                        </span>
                      </label>
                      <label className="space-y-1">
                        <span className={labelCls}>Accent colour</span>
                        <span className="flex items-center gap-2">
                          <input
                            type="color" aria-label="Accent colour picker"
                            value={brandDraft.accentColor || "#38bdf8"}
                            onChange={(e) => setBrandDraft({ ...brandDraft, accentColor: e.target.value })}
                          />
                          <input
                            className={`${inputCls} w-28`} placeholder="#38bdf8"
                            value={brandDraft.accentColor}
                            onChange={(e) => setBrandDraft({ ...brandDraft, accentColor: e.target.value })}
                          />
                        </span>
                      </label>
                      <label className="space-y-1">
                        <span className={labelCls}>Default template</span>
                        <select
                          className={inputCls} value={brandDraft.defaultTemplate}
                          onChange={(e) => setBrandDraft({ ...brandDraft, defaultTemplate: e.target.value })}
                        >
                          <option value="">No default</option>
                          {TEMPLATE_IDS.map((id) => (
                            <option key={id} value={id}>{TEMPLATES[id].name}</option>
                          ))}
                        </select>
                      </label>
                      <label className="space-y-1">
                        <span className={labelCls}>Default caption style</span>
                        <select
                          className={inputCls} value={brandDraft.defaultCaptionStyle}
                          onChange={(e) => setBrandDraft({ ...brandDraft, defaultCaptionStyle: e.target.value })}
                        >
                          <option value="">No default</option>
                          {CAPTION_STYLE_IDS.map((id) => (
                            <option key={id} value={id}>{CAPTION_STYLES[id].name}</option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" disabled={busy} onClick={() => saveBrand(ws)}>
                        Save brand kit
                      </Button>
                      <label className="inline-flex cursor-pointer items-center rounded-md border border-border px-3 py-1.5 text-sm">
                        {ws.brandKit.logo ? "Replace logo" : "Upload logo"}
                        <input
                          type="file" accept="image/*" className="hidden"
                          onChange={(e) => e.target.files?.[0] && uploadLogo(ws, e.target.files[0])}
                        />
                      </label>
                      {ws.brandKit.logo && (
                        <button
                          className="vb-link text-sm underline underline-offset-4" disabled={busy}
                          onClick={() => act(async () => {
                            const r = await api(`/api/workspaces/${ws.id}`, {
                              method: "PATCH", body: JSON.stringify({ brand: { logoAssetId: null } }),
                            });
                            setNotice(r.ok ? "Brand logo removed." : (r.data.error ?? "Could not remove the logo."));
                            await refresh();
                          })}
                        >
                          Remove logo
                        </button>
                      )}
                    </div>
                    {!me.storageConfigured && (
                      <p className="text-xs text-muted-foreground">
                        Cloud media storage is not available yet, so a shared logo
                        cannot be uploaded yet — colours and defaults still work.
                      </p>
                    )}
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    {ws.brandKit.accentColor || ws.brandKit.primaryColor
                      ? `Accent ${ws.brandKit.accentColor ?? ws.brandKit.primaryColor}`
                      : "No brand colours set"}
                    {ws.brandKit.defaultTemplate
                      ? ` · default template ${TEMPLATES[ws.brandKit.defaultTemplate].name}` : ""}
                    {ws.brandKit.defaultCaptionStyle
                      ? ` · captions ${CAPTION_STYLES[ws.brandKit.defaultCaptionStyle].name}` : ""}
                    . Only the owner can change the brand kit.
                  </p>
                )}
              </div>

              {ws.role === "owner" && (
                <p className="text-xs text-muted-foreground">
                  Workspace deletion is not available yet. To hand this
                  workspace over, make another member the owner above; an
                  unused workspace costs nothing.
                </p>
              )}
            </div>
          )}
        </section>
      ))}
    </div>
  );
}
