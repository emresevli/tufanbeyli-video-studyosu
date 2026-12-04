import { z } from "zod";
import { handle } from "@/server/lib/api";
import { addChannel, channelProjectIds, nextChannelNumber } from "@/lib/channels";
import { loadChannelStore, newChannelId, updateChannelStore } from "@/server/services/channels";
import { saveChannelProfile } from "@/server/services/channel-setup";
import { newChannelProfilePatch } from "@/lib/channel-setup";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Kanallar: ad, anlati sayisi, siradaki numara. */
export async function GET() {
  return handle(async () => {
    const store = await loadChannelStore();
    return {
      channels: store.channels.map((c) => ({
        ...c,
        projectCount: channelProjectIds(store, c.id).length,
        nextNumber: nextChannelNumber(store, c.id),
      })),
    };
  });
}

const createSchema = z.object({ name: z.string().trim().min(1).max(80) });

export async function POST(request: Request) {
  return handle(async () => {
    const { name } = createSchema.parse(await request.json());
    const id = newChannelId();
    await updateChannelStore((store) => addChannel(store, { id, name, createdAt: new Date().toISOString() }));
    // Yeni kanal Sunrise metinleriyle degil bos profille baslar (dil kurulumun 1. adiminda secilir)
    saveChannelProfile(id, newChannelProfilePatch());
    return { id };
  });
}
