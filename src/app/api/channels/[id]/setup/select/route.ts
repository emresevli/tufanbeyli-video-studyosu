import { z } from "zod";
import { HttpError, handle } from "@/server/lib/api";
import { CHANNEL_ASSET_KINDS } from "@/lib/channel-setup";
import { adoptProjectStyle, channelSetupSummary, selectCandidate } from "@/server/services/channel-setup";
import { requireChannel } from "../helpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const bodySchema = z.union([
  z.object({ kind: z.enum(CHANNEL_ASSET_KINDS), candidate: z.string().min(1).max(60) }),
  z.object({ fromProjectId: z.string().min(1) }),
]);

/** Adayi sec ya da bir anlatinin stil referansini kanal stili yap. */
export async function POST(request: Request, { params }: Params) {
  return handle(async () => {
    const { id } = await params;
    await requireChannel(id);
    const body = bodySchema.parse(await request.json());
    if ("fromProjectId" in body) {
      if (!(await adoptProjectStyle(id, body.fromProjectId))) {
        throw new HttpError(400, "Bu anlatida stil referansi yok (Flow kendi promptlarim > stil referansi)");
      }
    } else {
      selectCandidate(id, body.kind, body.candidate);
    }
    return channelSetupSummary(id);
  });
}
