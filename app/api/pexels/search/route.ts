import { NextRequest, NextResponse } from "next/server";

/**
 * Pexels stock search proxy. The API key lives server-side only
 * (PEXELS_API_KEY). Without a key this fails closed with an honest 503 —
 * the editor still works with uploaded media.
 */
export async function GET(req: NextRequest) {
  const key = process.env.PEXELS_API_KEY;
  if (!key) {
    return NextResponse.json(
      { error: "Stock search is not configured on this deployment (PEXELS_API_KEY is not set). Upload your own media instead." },
      { status: 503 },
    );
  }
  const q = req.nextUrl.searchParams.get("q")?.trim();
  const kind = req.nextUrl.searchParams.get("kind") === "photo" ? "photo" : "video";
  if (!q) return NextResponse.json({ error: "Missing search query." }, { status: 400 });

  const url =
    kind === "video"
      ? `https://api.pexels.com/videos/search?query=${encodeURIComponent(q)}&orientation=portrait&per_page=12`
      : `https://api.pexels.com/v1/search?query=${encodeURIComponent(q)}&orientation=portrait&per_page=12`;
  const res = await fetch(url, { headers: { Authorization: key } });
  if (!res.ok) {
    return NextResponse.json({ error: `Pexels search failed (${res.status}).` }, { status: 502 });
  }
  const data = (await res.json()) as Record<string, unknown>;

  if (kind === "video") {
    const videos = (data.videos as Array<Record<string, unknown>>) ?? [];
    return NextResponse.json({
      results: videos.map((v) => {
        const files = (v.video_files as Array<Record<string, unknown>>) ?? [];
        const file =
          files.filter((f) => (f.width as number) >= 720).sort((a, b) => (a.width as number) - (b.width as number))[0] ??
          files[0];
        const user = v.user as Record<string, unknown> | undefined;
        return {
          id: String(v.id),
          kind: "video",
          thumb: v.image,
          url: file?.link,
          author: user?.name,
          sourceUrl: v.url,
        };
      }).filter((r) => r.url),
    });
  }
  const photos = (data.photos as Array<Record<string, unknown>>) ?? [];
  return NextResponse.json({
    results: photos.map((p) => {
      const src = p.src as Record<string, string>;
      return {
        id: String(p.id),
        kind: "image",
        thumb: src.medium,
        url: src.large2x ?? src.large ?? src.original,
        author: p.photographer,
        sourceUrl: p.url,
      };
    }),
  });
}
