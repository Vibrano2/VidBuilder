import { NextRequest, NextResponse } from "next/server";
import { jsonError, requireUser } from "@/lib/server/http";
import { isError } from "@/lib/server/services";
import { uploadToYoutube, YOUTUBE_MAX_UPLOAD_BYTES } from "@/lib/server/youtube";

export async function POST(req: NextRequest) {
  const auth = await requireUser(req);
  if (auth instanceof NextResponse) return auth;
  let form: FormData;
  try { form = await req.formData(); }
  catch { return jsonError(400, "Upload the exported MP4 as a file."); }
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return jsonError(400, "Choose the exported MP4 file to upload.");
  }
  if (file.size > YOUTUBE_MAX_UPLOAD_BYTES) {
    return jsonError(400, `File is over ${YOUTUBE_MAX_UPLOAD_BYTES / 1048576} MB — export at the 720 tier or upload manually in YouTube Studio.`);
  }
  const privacyRaw = String(form.get("privacy") ?? "private");
  const privacy = privacyRaw === "public" || privacyRaw === "unlisted" ? privacyRaw : "private";
  const publishAt = String(form.get("publishAt") ?? "") || null;
  const result = await uploadToYoutube(auth.store, auth.config, auth.user, {
    title: String(form.get("title") ?? ""),
    description: String(form.get("description") ?? ""),
    tags: String(form.get("tags") ?? "").split(/[,\s]+/).map((t) => t.replace(/^#/, "")).filter(Boolean),
    privacy,
    publishAt,
    mime: file.type || "video/mp4",
    bytes: new Uint8Array(await file.arrayBuffer()),
  });
  if (isError(result)) return jsonError(result.status, result.error);
  return NextResponse.json(result, { status: 201 });
}
