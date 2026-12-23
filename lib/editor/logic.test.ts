import { describe, expect, it } from "vitest";
import {
  countWords,
  distributeDurations,
  estimateDurationSec,
  packagingText,
  sceneAtTime,
  scenesFromScript,
  splitScript,
  totalDurationSec,
} from "./logic";
import { emptyProject } from "./types";

describe("script splitting", () => {
  it("splits by sentence", () => {
    expect(splitScript("One fact here. Another one! Really? Yes…")).toEqual([
      "One fact here.",
      "Another one!",
      "Really?",
      "Yes…",
    ]);
  });
  it("handles empty and punctuation-free scripts", () => {
    expect(splitScript("")).toEqual([]);
    expect(splitScript("just some words")).toEqual(["just some words"]);
  });
  it("counts words and estimates duration at 2.25 wps", () => {
    expect(countWords("  a b  c ")).toBe(3);
    expect(estimateDurationSec("one two three four five six seven eight nine")).toBeCloseTo(4);
  });
});

describe("timing", () => {
  it("distributes durations proportionally, summing exactly", () => {
    const scenes = scenesFromScript("Short. This sentence has quite a few more words in it.");
    const out = distributeDurations(scenes, 10);
    expect(totalDurationSec(out)).toBeCloseTo(10, 5);
    expect(out[1].durationSec).toBeGreaterThan(out[0].durationSec);
    expect(out[0].durationSec).toBeGreaterThanOrEqual(0.8);
  });
  it("finds the active scene and progress", () => {
    const scenes = scenesFromScript("First scene here. Second scene follows.");
    scenes[0].durationSec = 2;
    scenes[1].durationSec = 4;
    expect(sceneAtTime(scenes, 1)?.index).toBe(0);
    expect(sceneAtTime(scenes, 3)?.index).toBe(1);
    expect(sceneAtTime(scenes, 3)?.progress).toBeCloseTo(0.25);
    expect(sceneAtTime([], 0)).toBeNull();
  });
  it("preserves media/duration when re-splitting", () => {
    const scenes = scenesFromScript("Hello world. Bye now.");
    scenes[0].durationSec = 5;
    const again = scenesFromScript("Hello world! Bye now.", scenes);
    expect(again[0].durationSec).toBe(5);
    expect(again[0].id).toBe(scenes[0].id);
  });
});

describe("packaging", () => {
  it("includes title, hashtags and stock credits", () => {
    const p = emptyProject();
    p.title = "Rabbit story";
    p.packaging = { title: "The rabbit", caption: "Wild.", hashtags: "#history" };
    p.scenes = scenesFromScript("A rabbit charged.");
    p.scenes[0].media = {
      mediaId: "m1", kind: "video", name: "field.mp4", mime: "video/mp4", size: 1,
      source: "pexels", author: "Jane", sourceUrl: "https://www.pexels.com/video/1",
    };
    const text = packagingText(p);
    expect(text).toContain("Title: The rabbit");
    expect(text).toContain("#history");
    expect(text).toContain("by Jane (Pexels:");
  });
});
