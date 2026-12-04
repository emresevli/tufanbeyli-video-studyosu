import { z } from "zod";
import { HttpError, handle } from "@/server/lib/api";
import { prisma } from "@/server/db";
import { isListedNarration } from "@/lib/templates";
import { channelProjectIds, nextChannelNumber, removeChannel, renameChannel } from "@/lib/channels";
import { loadChannelStore, updateChannelStore } from "@/server/services/channels";
import { readChannelProfile } from "@/server/services/channel-setup";
import { deleteProject } from "@/server/services/projects";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Kanal sayfasi: sira numarali anlatilar + kanala eklenebilecek kanalsiz anlatilar. */
export async function GET(_request: Request, { params }: Params) {
  return handle(async () => {
    const { id } = await params;
    const store = await loadChannelStore();
    const channel = store.channels.find((c) => c.id === id);
    if (!channel) throw new HttpError(404, "Kanal bulunamadi");
    const projects = await prisma.project.findMany({
      select: {
        id: true,
        name: true,
        title: true,
        status: true,
        templateType: true,
        targetDurationSeconds: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    const byId = new Map(projects.map((p) => [p.id, p]));
    return {
      channel,
      nextNumber: nextChannelNumber(store, id),
      projects: channelProjectIds(store, id)
        .filter((x) => byId.has(x.projectId))
        .map((x) => ({ number: x.number, ...byId.get(x.projectId)! })),
      unassigned: projects
        .filter((p) => isListedNarration(p.templateType) && !store.assignments[p.id])
        .map((p) => ({ id: p.id, name: p.name })),
    };
  });
}

const patchSchema = z.object({ name: z.string().trim().min(1).max(80) });

export async function PATCH(request: Request, { params }: Params) {
  return handle(async () => {
    const { id } = await params;
    const { name } = patchSchema.parse(await request.json());
    await updateChannelStore((store) => renameChannel(store, id, name));
    return { id };
  });
}

/** Kanal silinir; anlatilari silinmez, kanalsiz kalir. */
export async function DELETE(_request: Request, { params }: Params) {
  return handle(async () => {
    const { id } = await params;
    const setupProjectId = readChannelProfile(id).setupProjectId;
    await updateChannelStore((store) => removeChannel(store, id));
    // Gizli Flow kurulum projesi de gider (kanal gorselleri data/kanallar altinda kalir)
    if (setupProjectId) await deleteProject(setupProjectId, true).catch(() => {});
    return { id };
  });
}
