import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { handle } from "@/server/lib/api";
import { sniffError } from "@/server/lib/file-sniff";
import { prisma } from "@/server/db";
import { getPublishState, savePublish, sendFirstComment, startMainUpload } from "@/server/services/longform-publish";
import { longformDirs } from "@/server/services/longform";
import { assertPublishGate } from "@/server/services/publish-gate";

export const runtime = "nodejs";

type Params = { params: Promise<{ id: string }> };

/** Yayin paketi + YouTube durumu + yukleme ilerlemesi. */
export async function GET(_request: Request, { params }: Params) {
  return handle(async () => getPublishState((await params).id));
}

const saveSchema = z.object({
  title: z.string().min(1).max(100).optional(),
  description: z.string().max(5000).optional(),
  tags: z.array(z.string().max(100)).max(60).optional(),
  pinnedComment: z.string().max(2000).optional(),
  privacy: z.enum(["private", "unlisted", "public"]).optional(),
  publishAt: z.string().nullable().optional(),
  reset: z.boolean().optional(),
});

/** Duzenlenen yayin paketini kaydeder (reset: otomatik taslaga don). */
export async function PUT(request: Request, { params }: Params) {
  return handle(async () => savePublish((await params).id, saveSchema.parse(await request.json())));
}

/**
 * JSON { action: "upload" } → YouTube'a yukler · { action: "comment" } → yuklu ana videoya ilk yorumu gonderir (planliysa yayinda).
 * Form "thumbnail" (dosya) → kapak olarak kaydeder (output/publish/kapak.jpg|png).
 */
export async function POST(request: Request, { params }: Params) {
  return handle(async () => {
    const { id } = await params;
    const type = request.headers.get("content-type") || "";
    if (type.includes("multipart/form-data")) {
      const form = await request.formData();
      const file = form.get("thumbnail");
      if (!(file instanceof File)) throw new Error("thumbnail dosyasi gerekli");
      if (file.size > 2 * 1024 * 1024) throw new Error("Kapak 2 MB'tan kucuk olmali (YouTube siniri)");
      const ext = /\.png$/i.test(file.name) ? "png" : "jpg";
      const project = await prisma.project.findUniqueOrThrow({ where: { id } });
      const dir = longformDirs(project.slug).publish;
      fs.mkdirSync(dir, { recursive: true });
      for (const n of ["kapak.jpg", "kapak.png"]) fs.rmSync(path.join(dir, n), { force: true });
      const buffer = Buffer.from(await file.arrayBuffer());
      const bad = sniffError(buffer, ["image"], "Kapak");
      if (bad) throw new Error(bad);
      fs.writeFileSync(path.join(dir, `kapak.${ext}`), buffer);
      return getPublishState(id);
    }
    const body = z.object({ action: z.enum(["upload", "comment"]) }).parse(await request.json());
    if (body.action === "upload") {
      // Ajan/betik isteği (x-panel-key) → yayın kapısı; Emre'nin panelden elle yüklemesi etkilenmez (27.10.2026)
      if (request.headers.get("x-panel-key")) {
        const state = await getPublishState(id);
        if (state.video) assertPublishGate(state.video.path);
      }
      await startMainUpload(id);
    }
    if (body.action === "comment") await sendFirstComment(id);
    return getPublishState(id);
  });
}
