import { z } from "zod";
import { handle } from "@/server/lib/api";
import { CHANNEL_ASSET_KINDS } from "@/lib/channel-setup";
import { channelSetupSummary, startChannelSetupJob, stopChannelSetupJob } from "@/server/services/channel-setup";
import { requireChannel } from "../helpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const bodySchema = z.object({ kind: z.enum(CHANNEL_ASSET_KINDS) });

/** Flow'da adaylari uretir (arka planda; durum GET /setup ile izlenir). */
export async function POST(request: Request, { params }: Params) {
  return handle(async () => {
    const { id } = await params;
    const { channel, store } = await requireChannel(id);
    const { kind } = bodySchema.parse(await request.json());
    await startChannelSetupJob(id, channel.name, store, kind);
    return channelSetupSummary(id);
  });
}

export async function DELETE(_request: Request, { params }: Params) {
  return handle(async () => {
    const { id } = await params;
    stopChannelSetupJob(id);
    return channelSetupSummary(id);
  });
}
