import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { prisma } from "@/server/db";
import { APP_ROOT } from "@/server/lib/paths";
import { HttpError } from "@/server/lib/api";
import { isListedNarration } from "@/lib/templates";
import {
  DEFAULT_CHANNEL_NAME,
  parseChannelStore,
  pruneAssignments,
  seedChannelStore,
  type ChannelStore,
} from "@/lib/channels";

/** Kanal kaydi veritabanina degil bu dosyaya yazilir (sema degismesin). */
export const CHANNELS_FILE = path.join(APP_ROOT, "data", "kanallar.json");

export function newChannelId(): string {
  return `kanal-${crypto.randomUUID().slice(0, 8)}`;
}

function writeStore(store: ChannelStore): void {
  fs.mkdirSync(path.dirname(CHANNELS_FILE), { recursive: true });
  const tmp = `${CHANNELS_FILE}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(store, null, 2)}\n`, "utf8");
  fs.renameSync(tmp, CHANNELS_FILE);
}

/**
 * Kanal kaydini okur. Dosya hic yoksa (ilk acilis) varsayilan kanal acilir ve mevcut
 * anlatilar olusturulma sirasiyla ona baglanir. Silinmis projelerin atamalari temizlenir.
 */
export async function loadChannelStore(): Promise<ChannelStore> {
  const projects = await prisma.project.findMany({ select: { id: true, createdAt: true, templateType: true } });
  if (!fs.existsSync(CHANNELS_FILE)) {
    // Yeni kurulum (hic anlati yok): kanal acilmaz, kullanici kendi kanalini kurar.
    // Eski panel (anlatilar var): bugunku gibi varsayilan kanal acilir ve anlatilar ona baglanir.
    if (!projects.some((p) => isListedNarration(p.templateType))) {
      const empty = parseChannelStore(null);
      writeStore(empty);
      return empty;
    }
    const seeded = seedChannelStore(
      { id: newChannelId(), name: DEFAULT_CHANNEL_NAME, createdAt: new Date().toISOString() },
      projects.filter((p) => isListedNarration(p.templateType))
    );
    writeStore(seeded);
    // Mevcut anlatinin "kendi promptlarim" stil referansi kanal stili olur (Midas → The Sunrise Lands)
    const { adoptNewestProjectStyle } = await import("@/server/services/channel-setup");
    await adoptNewestProjectStyle(seeded.channels[0].id, seeded).catch(() => {});
    return seeded;
  }
  let raw: unknown = null;
  try {
    raw = JSON.parse(fs.readFileSync(CHANNELS_FILE, "utf8"));
  } catch {
    raw = null;
  }
  const store = parseChannelStore(raw);
  const pruned = pruneAssignments(store, projects.map((p) => p.id));
  if (pruned !== store) writeStore(pruned);
  return pruned;
}

/** Kanalsiz anlatinin yayin metinlerindeki kanal adi: panelin ilk kanali (yoksa bos). */
export async function fallbackChannelName(): Promise<string> {
  const store = await loadChannelStore();
  return store.channels[0]?.name ?? "";
}

/** Kaydi okuyup degistirir ve yazar. Saf islemlerin hatalari 400 olarak doner. */
export async function updateChannelStore(fn: (store: ChannelStore) => ChannelStore): Promise<ChannelStore> {
  const store = await loadChannelStore();
  let next: ChannelStore;
  try {
    next = fn(store);
  } catch (err) {
    throw new HttpError(400, err instanceof Error ? err.message : String(err));
  }
  writeStore(next);
  return next;
}

/**
 * Takip/analitik toplanacak kanallar (04.11, panel hızı): `data/aktif-kanallar.json` {"ids":[...]} varsa
 * yalnız onlar; yoksa hepsi. Durdurulan kanallar (Sunrise vb.) YouTube'a boşuna sorulmaz.
 */
export const ACTIVE_CHANNELS_FILE = path.join(APP_ROOT, "data", "aktif-kanallar.json");
export function filterActiveChannels<T extends { id: string }>(channels: T[]): T[] {
  try {
    const ids = (JSON.parse(fs.readFileSync(ACTIVE_CHANNELS_FILE, "utf8")) as { ids?: unknown }).ids;
    if (Array.isArray(ids) && ids.length) return channels.filter((c) => ids.includes(c.id));
  } catch {
    /* dosya yok ya da bozuk: hepsi */
  }
  return channels;
}
