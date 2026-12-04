import { z } from "zod";
import { handle } from "@/server/lib/api";
import { autoRegistry, markSkipped, prepareMatch, scanFinishedMatches, submitWrittenScript } from "@/server/services/sports-auto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Otomatik mac sonu hatti: kayit listesi. */
export async function GET() {
  return handle(async () => ({ entries: autoRegistry() }));
}

const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("scan"), days: z.number().int().min(1).max(10).optional() }),
  z.object({
    action: z.literal("prepare"),
    eventId: z.string().regex(/^\d{4,12}$/),
    league: z.string().max(40),
    projectId: z.string().max(40).optional(),
  }),
  z.object({ action: z.literal("submit"), projectId: z.string().max(40), produce: z.boolean().optional() }),
  z.object({ action: z.literal("skip"), eventId: z.string().regex(/^\d{4,12}$/), note: z.string().max(300).default("") }),
]);

/**
 * { action: "scan" } biten maclar · { action: "prepare", eventId, league } proje + veri + grafik + brif ·
 * { action: "submit", projectId } yazarin senaryosu → ses + render + Shorts · { action: "skip", eventId }
 */
export async function POST(request: Request) {
  return handle(async () => {
    const body = bodySchema.parse(await request.json());
    if (body.action === "scan") return { matches: await scanFinishedMatches(body.days ?? 3) };
    if (body.action === "prepare") return prepareMatch(body);
    if (body.action === "submit") return submitWrittenScript(body.projectId, { produce: body.produce });
    return markSkipped(body.eventId, body.note);
  });
}
