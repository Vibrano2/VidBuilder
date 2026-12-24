/**
 * Workspace brand kit (Slice 6) — pure, shared client/server, no secrets.
 *
 * A workspace owner can set a logo, brand colours and default template /
 * caption style. New projects created while that workspace is active in
 * the editor start from the kit: logo → watermark, accent colour (or
 * primary) → the project's accent override, defaults → template/caption
 * style. Everything stays editable per project afterwards; the kit is a
 * starting point, never a lock. Existing projects are never rewritten.
 */
import {
  CAPTION_STYLE_IDS, TEMPLATES, TEMPLATE_IDS,
  type CaptionStyleId, type MediaRef, type Project, type TemplateId,
} from "@/lib/editor/types";

export type WorkspaceRole = "owner" | "editor" | "viewer";
export const WORKSPACE_ROLES: WorkspaceRole[] = ["owner", "editor", "viewer"];
export const isWorkspaceRole = (v: unknown): v is WorkspaceRole =>
  v === "owner" || v === "editor" || v === "viewer";
/** Roles an invite can grant. Ownership only moves by transfer. */
export const isInvitableRole = (v: unknown): v is "editor" | "viewer" =>
  v === "editor" || v === "viewer";

/** Viewer = read-only, editor = CRUD, owner = admin. Higher wins. */
export const ROLE_RANK: Record<WorkspaceRole, number> = {
  viewer: 0, editor: 1, owner: 2,
};
export const roleAtLeast = (role: WorkspaceRole, min: WorkspaceRole) =>
  ROLE_RANK[role] >= ROLE_RANK[min];

export interface BrandLogo {
  /** media_assets id, scoped to the workspace so members can download it. */
  assetId: string;
  name: string;
  mime: string;
  sizeBytes: number;
}

export interface BrandKit {
  logo: BrandLogo | null;
  primaryColor: string | null;
  accentColor: string | null;
  defaultCaptionStyle: CaptionStyleId | null;
  defaultTemplate: TemplateId | null;
}

export const EMPTY_BRAND_KIT: BrandKit = {
  logo: null, primaryColor: null, accentColor: null,
  defaultCaptionStyle: null, defaultTemplate: null,
};

const HEX_RE = /^#[0-9a-fA-F]{6}$/;
export const isHexColor = (v: unknown): v is string =>
  typeof v === "string" && HEX_RE.test(v);
/** Normalize a colour input: undefined = leave unchanged (PATCH),
 * null/"" = clear, valid hex = lowercased value, anything else = invalid. */
export function parseHexColor(
  v: unknown,
): string | null | undefined | "invalid" {
  if (v === undefined) return undefined;
  if (v === null || v === "") return null;
  return isHexColor(v) ? v.toLowerCase() : "invalid";
}
export const isCaptionStyleId = (v: unknown): v is CaptionStyleId =>
  typeof v === "string" && (CAPTION_STYLE_IDS as readonly string[]).includes(v);
export const isTemplateId = (v: unknown): v is TemplateId =>
  typeof v === "string" && (TEMPLATE_IDS as readonly string[]).includes(v);

/** The colour a new workspace project uses as its accent override. */
export const brandAccent = (kit: BrandKit): string | null =>
  kit.accentColor ?? kit.primaryColor;

/**
 * Apply a brand kit to a freshly created project. Pure: returns a new
 * project, never mutates the input. Only fields the kit actually sets
 * change — a kit with just colours leaves template/captions/logo alone.
 */
export function applyBrandKit(project: Project, kit: BrandKit): Project {
  const template = kit.defaultTemplate ?? project.settings.template;
  const tpl = TEMPLATES[template];
  const accent = brandAccent(kit);
  const watermark: MediaRef | undefined = kit.logo
    ? {
        // mediaId doubles as the local IndexedDB cache key; the file
        // itself downloads from cloud storage via cloudAssetId on first
        // open (same path as any cloud media reference).
        mediaId: `brand-${kit.logo.assetId}`,
        kind: "image",
        name: kit.logo.name || "Workspace logo",
        mime: kit.logo.mime || "image/png",
        size: kit.logo.sizeBytes || 0,
        source: "upload",
        cloudAssetId: kit.logo.assetId,
      }
    : project.watermark;
  return {
    ...project,
    watermark,
    settings: {
      ...project.settings,
      template,
      // A kit template brings its caption position; an explicit kit
      // caption style wins over the template's own preset.
      captionPosition: kit.defaultTemplate
        ? tpl.captionPosition
        : project.settings.captionPosition,
      captionStyle: kit.defaultCaptionStyle
        ?? (kit.defaultTemplate ? tpl.captionStyle : project.settings.captionStyle),
      accentColor: accent ?? project.settings.accentColor,
    },
  };
}
