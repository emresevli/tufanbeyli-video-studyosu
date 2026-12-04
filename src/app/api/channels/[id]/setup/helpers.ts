import { HttpError } from "@/server/lib/api";
import { loadChannelStore } from "@/server/services/channels";

/** Kanal kurulum rotalari: kanal var mi, adi ve kayit. */
export async function requireChannel(id: string) {
  const store = await loadChannelStore();
  const channel = store.channels.find((c) => c.id === id);
  if (!channel) throw new HttpError(404, "Kanal bulunamadi");
  return { store, channel };
}
