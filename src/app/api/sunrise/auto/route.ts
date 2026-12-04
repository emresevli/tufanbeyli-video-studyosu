import { z } from "zod";
import { handle } from "@/server/lib/api";
import { createSunriseProject, submitSunriseScript, sunriseChain, sunriseProjects } from "@/server/services/sunrise-auto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** The Sunrise Lands projeleri (yeniden eskiye). */
export async function GET() {
  return handle(async () => ({ projects: await sunriseProjects() }));
}

const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), title: z.string().trim().min(3).max(120), topic: z.string().max(400).optional() }),
  z.object({ action: z.literal("submit"), projectId: z.string().max(40), produce: z.boolean().optional(), publishAt: z.string().datetime().nullable().optional() }),
  // Ses hazir projede gorsellerden devam (istemler longform/istemler-yazar.md)
  z.object({ action: z.literal("images"), projectId: z.string().max(40), publishAt: z.string().datetime().nullable().optional() }),
]);

/** { action: "create" } proje + brif · { action: "submit" } ses → Flow → video → yayin · { action: "images" } gorselden devam */
export async function POST(request: Request) {
  return handle(async () => {
    const body = bodySchema.parse(await request.json());
    if (body.action === "create") return createSunriseProject(body);
    if (body.action === "submit") return submitSunriseScript(body.projectId, { produce: body.produce, publishAt: body.publishAt ?? null });
    void sunriseChain(body.projectId, { publishAt: body.publishAt ?? null, fromStep: "images" });
    return { started: true };
  });
}
