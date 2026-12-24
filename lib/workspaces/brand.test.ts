import { describe, expect, it } from "vitest";
import {
  EMPTY_BRAND_KIT, applyBrandKit, brandAccent, parseHexColor, roleAtLeast,
  type BrandKit,
} from "./brand";
import { emptyProject } from "@/lib/editor/types";
import { normalizeProject } from "@/lib/editor/logic";

const kit: BrandKit = {
  logo: { assetId: "asset-1", name: "logo.png", mime: "image/png", sizeBytes: 1234 },
  primaryColor: "#111111",
  accentColor: "#22cc88",
  defaultCaptionStyle: "karaoke",
  defaultTemplate: "news-flash",
};

describe("brand kit application", () => {
  it("applies logo, accent, template and caption defaults to a new project", () => {
    const p = applyBrandKit(emptyProject(), kit);
    expect(p.watermark).toMatchObject({
      kind: "image", name: "logo.png", cloudAssetId: "asset-1",
    });
    expect(p.settings.accentColor).toBe("#22cc88");
    expect(p.settings.template).toBe("news-flash");
    expect(p.settings.captionStyle).toBe("karaoke");
    // Template brings its caption position (news-flash = bottom).
    expect(p.settings.captionPosition).toBe("bottom");
  });

  it("falls back to primary colour and template caption style", () => {
    const p = applyBrandKit(emptyProject(), {
      ...EMPTY_BRAND_KIT, primaryColor: "#abcdef", defaultTemplate: "tutorial",
    });
    expect(brandAccent({ ...EMPTY_BRAND_KIT, primaryColor: "#abcdef" })).toBe("#abcdef");
    expect(p.settings.accentColor).toBe("#abcdef");
    expect(p.settings.captionStyle).toBe("highlight-box"); // tutorial preset
    expect(p.watermark).toBeUndefined();
  });

  it("empty kit leaves a new project exactly as before (personal regression)", () => {
    const base = emptyProject();
    const p = applyBrandKit(base, EMPTY_BRAND_KIT);
    expect(p.settings).toEqual(base.settings);
    expect(p.watermark).toBeUndefined();
    expect(p.settings.accentColor).toBeUndefined();
  });

  it("does not mutate the input project", () => {
    const base = emptyProject();
    applyBrandKit(base, kit);
    expect(base.settings.template).toBe("faceless-story");
    expect(base.watermark).toBeUndefined();
  });

  it("accent override survives normalize; invalid values drop to template accent", () => {
    const p = emptyProject();
    p.settings.accentColor = "#22CC88";
    expect(normalizeProject(p).settings.accentColor).toBe("#22cc88");
    p.settings.accentColor = "red; background:url(x)";
    expect(normalizeProject(p).settings.accentColor).toBeUndefined();
    delete p.settings.accentColor;
    expect(normalizeProject(p).settings.accentColor).toBeUndefined();
  });
});

describe("brand kit parsing + roles", () => {
  it("parseHexColor distinguishes leave/clear/set/invalid", () => {
    expect(parseHexColor(undefined)).toBeUndefined();
    expect(parseHexColor(null)).toBeNull();
    expect(parseHexColor("")).toBeNull();
    expect(parseHexColor("#AABBCC")).toBe("#aabbcc");
    expect(parseHexColor("aabbcc")).toBe("invalid");
    expect(parseHexColor("#abc")).toBe("invalid");
    expect(parseHexColor(42)).toBe("invalid");
  });

  it("role ranking: viewer < editor < owner", () => {
    expect(roleAtLeast("viewer", "editor")).toBe(false);
    expect(roleAtLeast("editor", "editor")).toBe(true);
    expect(roleAtLeast("owner", "editor")).toBe(true);
    expect(roleAtLeast("editor", "owner")).toBe(false);
  });
});
