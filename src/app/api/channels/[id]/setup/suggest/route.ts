import { handle } from "@/server/lib/api";
import { channelSetupSummary, readChannelProfile, saveChannelProfile, suggestChannelPrompts } from "@/server/services/channel-setup";
import { requireChannel } from "../helpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Bot (OpenAI) kanal temasina gore stil, logo ve banner promptlarini onerir; Emre duzeltip uretir. */
export async function POST(_request: Request, { params }: Params) {
  return handle(async () => {
    const { id } = await params;
    const { channel } = await requireChannel(id);
    const next = await suggestChannelPrompts(channel.name, readChannelProfile(id));
    saveChannelProfile(id, { styleNote: next.styleNote, prompts: next.prompts });
    return channelSetupSummary(id);
  });
}
