import { z } from "zod";
import { handle } from "@/server/lib/api";
import { courtLoreProjects, createTennisProject, submitTennisScript } from "@/server/services/tennis-auto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Court Lore projeleri (yeniden eskiye). */
export async function GET() {
  return handle(async () => ({ projects: await courtLoreProjects() }));
}

const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), title: z.string().trim().min(3).max(120), series: z.enum(["legends", "weekly"]), topic: z.string().max(400).optional() }),
  z.object({ action: z.literal("submit"), projectId: z.string().max(40), produce: z.boolean().optional(), publishAt: z.string().datetime().nullable().optional() }),
]);

/** { action: "create", title, series } proje + brif · { action: "submit", projectId } kartlar + ses + render + Shorts (YouTube'a yüklemez) */
export async function POST(request: Request) {
  return handle(async () => {
    const body = bodySchema.parse(await request.json());
    if (body.action === "create") return createTennisProject(body);
    return submitTennisScript(body.projectId, { produce: body.produce, publishAt: body.publishAt ?? null });
  });
}
