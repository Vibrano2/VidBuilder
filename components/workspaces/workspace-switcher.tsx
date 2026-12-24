"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import type { BrandKit, WorkspaceRole } from "@/lib/workspaces/brand";

/** Workspace summary as returned by /api/workspaces (Slice 6). */
export interface WorkspaceSummary {
  id: string;
  name: string;
  role: WorkspaceRole;
  memberCount: number;
  ownerEmail: string | null;
  seatLimit: number;
  ownerPlanName: string | null;
  projectCount: number;
  maxProjects: number | null;
  scheduledCount: number;
  maxScheduledPosts: number | null;
  storageBytes: number;
  maxStorageBytes: number | null;
  brandKit: BrandKit;
  createdAt: string;
  updatedAt: string;
}

const STORAGE_KEY = "vb_workspace";

/** Remembered active workspace (null = personal). Stored per browser;
 * validated against the membership list on load, so a removed member
 * silently falls back to personal instead of erroring. */
export function storedWorkspaceId(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}
export function storeWorkspaceId(id: string | null) {
  try {
    if (id) window.localStorage.setItem(STORAGE_KEY, id);
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch { /* private mode — selection just won't persist */ }
}

export async function fetchWorkspaces(): Promise<WorkspaceSummary[]> {
  try {
    const res = await fetch("/api/workspaces");
    if (res.ok) return ((await res.json()).workspaces ?? []) as WorkspaceSummary[];
  } catch { /* offline — personal scope still works locally */ }
  return [];
}

/**
 * Scope picker shared by the editor and schedule: Personal (the
 * original behaviour) or one of the user's team workspaces, with the
 * role shown so viewer read-only is never a surprise.
 */
export function WorkspaceSwitcher({
  workspaces, activeId, onChange,
}: {
  workspaces: WorkspaceSummary[];
  activeId: string | null;
  onChange: (id: string | null) => void;
}) {
  return (
    <span className="flex flex-wrap items-center gap-2 text-sm">
      <label className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
        Workspace
      </label>
      <select
        aria-label="Active workspace"
        className="rounded-md border border-border bg-background px-2 py-1 text-sm outline-none focus:ring-2 focus:ring-ring"
        value={activeId ?? ""}
        onChange={(e) => onChange(e.target.value || null)}
      >
        <option value="">Personal</option>
        {workspaces.map((w) => (
          <option key={w.id} value={w.id}>
            {w.name} ({w.role})
          </option>
        ))}
      </select>
      <Link href="/workspaces" className="text-xs underline">
        {workspaces.length ? "Manage team" : "Create a team workspace"}
      </Link>
    </span>
  );
}

/** Load memberships + restore the remembered selection. */
export function useWorkspaces(signedIn: boolean) {
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  const refresh = useCallback(async () => {
    const list = await fetchWorkspaces();
    setWorkspaces(list);
    setActiveId((prev) => {
      const wanted = prev ?? storedWorkspaceId();
      const valid = wanted && list.some((w) => w.id === wanted) ? wanted : null;
      if (valid !== wanted) storeWorkspaceId(valid);
      return valid;
    });
    setLoaded(true);
    return list;
  }, []);

  // Load memberships once signed in; refresh only sets state after awaits.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (signedIn) void refresh(); }, [signedIn, refresh]);

  const select = useCallback((id: string | null) => {
    setActiveId(id);
    storeWorkspaceId(id);
  }, []);

  const active = workspaces.find((w) => w.id === activeId) ?? null;
  return { workspaces, active, activeId, select, refresh, loaded };
}
