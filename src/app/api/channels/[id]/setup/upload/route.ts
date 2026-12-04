import { HttpError, handle } from "@/server/lib/api";
import { CHANNEL_ASSET_KINDS, type ChannelAssetKind } from "@/lib/channel-setup";
import { channelSetupSummary, uploadChannelAsset } from "@/server/services/channel-setup";
import { requireChannel } from "../helpers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Kendi gorselini yukle: form alanlari kind (style | logo | banner) ve file. */
export async function POST(request: Request, { params }: Params) {
  return handle(async () => {
    const { id } = await params;
    await requireChannel(id);
    const form = await request.formData();
    const kind = String(form.get("kind") || "") as ChannelAssetKind;
    if (!(CHANNEL_ASSET_KINDS as readonly string[]).includes(kind)) throw new HttpError(400, "Gecersiz tur");
    const file = form.get("file");
    if (!(file instanceof File)) throw new HttpError(400, "Dosya gerekli");
    await uploadChannelAsset(id, kind, Buffer.from(await file.arrayBuffer()));
    return channelSetupSummary(id);
  });
}
