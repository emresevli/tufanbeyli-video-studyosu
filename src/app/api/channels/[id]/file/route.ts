import fs from "node:fs";
import { resolveChannelFile } from "@/server/services/channel-setup";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Kanal gorselleri (secili + adaylar). Yalnizca bilinen adlar servis edilir. */
export async function GET(request: Request, { params }: Params) {
  const { id } = await params;
  const name = new URL(request.url).searchParams.get("name") || "";
  let file: string | null = null;
  try {
    file = resolveChannelFile(id, name);
  } catch {
    file = null;
  }
  if (!file) return new Response("Dosya bulunamadi", { status: 404 });
  const download = new URL(request.url).searchParams.get("indir") === "1";
  return new Response(fs.readFileSync(file), {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "no-store",
      ...(download ? { "Content-Disposition": `attachment; filename="${name.replace(/^adaylar\//, "")}"` } : {}),
    },
  });
}
