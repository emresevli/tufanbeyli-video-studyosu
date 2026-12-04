import { z } from "zod";
import { handle } from "@/server/lib/api";
import { prisma } from "@/server/db";
import { assignProject, moveProject } from "@/lib/channels";
import { loadChannelStore, updateChannelStore } from "@/server/services/channels";
import { applyChannelDefaults, readChannelProfile } from "@/server/services/channel-setup";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Anlatinin kanali ve sira numarasi (yoksa null). */
export async function GET(_request: Request, { params }: Params) {
  return handle(async () => {
    const { id } = await params;
    const store = await loadChannelStore();
    const assignment = store.assignments[id];
    if (!assignment) return { channel: null, number: null, format: null };
    const channel = store.channels.find((c) => c.id === assignment.channelId) ?? null;
    const format = channel ? readChannelProfile(channel.id).format : null;
    return { channel, number: assignment.number, format };
  });
}

const putSchema = z.union([
  z.object({ move: z.union([z.literal(-1), z.literal(1)]) }),
  z.object({ channelId: z.string().min(1).nullable(), number: z.number().int().min(1).max(9999).optional() }),
]);

/** Kanala bagla / kanaldan cikar / numarayi degistir / bir yukari-asagi tasi. */
export async function PUT(request: Request, { params }: Params) {
  return handle(async () => {
    const { id } = await params;
    const body = putSchema.parse(await request.json());
    await prisma.project.findUniqueOrThrow({ where: { id }, select: { id: true } });
    const store = await updateChannelStore((s) =>
      "move" in body ? moveProject(s, id, body.move) : assignProject(s, id, body.channelId, body.number)
    );
    const assignment = store.assignments[id] ?? null;
    // Stil referansi olmayan anlatiya kanal stili konur (varsa dokunulmaz)
    if (assignment && !("move" in body)) await applyChannelDefaults(assignment.channelId, id);
    return { assignment };
  });
}
