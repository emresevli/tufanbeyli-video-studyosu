/**
 * Kanallar: her kanalin altinda anlatilar sira numarasiyla durur (1. Midas, 2. …).
 * Veritabani semasi degismesin diye kanal kaydi `data/kanallar.json` dosyasindadir;
 * bu modul yalnizca saf veri islemlerini icerir (sunucu tarafi: server/services/channels.ts).
 */

export interface Channel {
  id: string;
  name: string;
  createdAt: string;
}

export interface ChannelAssignment {
  channelId: string;
  /** Kanal icindeki video sirasi (1'den baslar). */
  number: number;
}

export interface ChannelStore {
  channels: Channel[];
  /** projectId -> kanal + sira */
  assignments: Record<string, ChannelAssignment>;
}

export const DEFAULT_CHANNEL_NAME = "The Sunrise Lands";

export function emptyChannelStore(): ChannelStore {
  return { channels: [], assignments: {} };
}

/** Bozuk / eksik veriden guvenli kanal kaydi. Kanali olmayan atamalar atilir. */
export function parseChannelStore(raw: unknown): ChannelStore {
  const store = emptyChannelStore();
  if (!raw || typeof raw !== "object") return store;
  const data = raw as { channels?: unknown; assignments?: unknown };
  if (Array.isArray(data.channels)) {
    for (const c of data.channels) {
      if (!c || typeof c !== "object") continue;
      const { id, name, createdAt } = c as Record<string, unknown>;
      if (typeof id !== "string" || !id || typeof name !== "string" || !name.trim()) continue;
      if (store.channels.some((x) => x.id === id)) continue;
      store.channels.push({ id, name: name.trim(), createdAt: typeof createdAt === "string" ? createdAt : "" });
    }
  }
  if (data.assignments && typeof data.assignments === "object") {
    for (const [projectId, a] of Object.entries(data.assignments as Record<string, unknown>)) {
      if (!a || typeof a !== "object") continue;
      const { channelId, number } = a as Record<string, unknown>;
      if (typeof channelId !== "string" || !store.channels.some((c) => c.id === channelId)) continue;
      if (typeof number !== "number" || !Number.isInteger(number) || number < 1) continue;
      store.assignments[projectId] = { channelId, number };
    }
  }
  return store;
}

/** Kanalin bir sonraki sira numarasi: en buyuk numara + 1 (bosluklar doldurulmaz). */
export function nextChannelNumber(store: ChannelStore, channelId: string): number {
  let max = 0;
  for (const a of Object.values(store.assignments)) {
    if (a.channelId === channelId && a.number > max) max = a.number;
  }
  return max + 1;
}

/** Kanalin projeleri, sira numarasina gore. */
export function channelProjectIds(store: ChannelStore, channelId: string): Array<{ projectId: string; number: number }> {
  return Object.entries(store.assignments)
    .filter(([, a]) => a.channelId === channelId)
    .map(([projectId, a]) => ({ projectId, number: a.number }))
    .sort((a, b) => a.number - b.number);
}

export function addChannel(store: ChannelStore, channel: Channel): ChannelStore {
  const name = channel.name.trim();
  if (!name) throw new Error("Kanal adi gerekli");
  if (store.channels.some((c) => c.name.toLocaleLowerCase("tr") === name.toLocaleLowerCase("tr"))) {
    throw new Error("Bu adda bir kanal zaten var");
  }
  return { ...store, channels: [...store.channels, { ...channel, name }] };
}

export function renameChannel(store: ChannelStore, channelId: string, name: string): ChannelStore {
  const trimmed = name.trim();
  if (!trimmed) throw new Error("Kanal adi gerekli");
  if (!store.channels.some((c) => c.id === channelId)) throw new Error("Kanal bulunamadi");
  return { ...store, channels: store.channels.map((c) => (c.id === channelId ? { ...c, name: trimmed } : c)) };
}

/** Kanal silinir; anlatilari silinmez, yalnizca kanalsiz kalir. */
export function removeChannel(store: ChannelStore, channelId: string): ChannelStore {
  const assignments = Object.fromEntries(
    Object.entries(store.assignments).filter(([, a]) => a.channelId !== channelId)
  );
  return { channels: store.channels.filter((c) => c.id !== channelId), assignments };
}

/**
 * Projeyi kanala baglar. Numara verilmezse siradaki numarayi alir.
 * Ayni kanalda o numara baskasindaysa hata verir. channelId null: projeyi kanaldan cikarir.
 */
export function assignProject(
  store: ChannelStore,
  projectId: string,
  channelId: string | null,
  number?: number
): ChannelStore {
  const assignments = { ...store.assignments };
  delete assignments[projectId];
  if (channelId === null) return { ...store, assignments };
  if (!store.channels.some((c) => c.id === channelId)) throw new Error("Kanal bulunamadi");
  const current = store.assignments[projectId];
  let target = number;
  if (target === undefined) {
    // Ayni kanala yeniden atama numarayi korur
    target = current?.channelId === channelId ? current.number : nextChannelNumber({ ...store, assignments }, channelId);
  }
  if (!Number.isInteger(target) || target < 1) throw new Error("Sira numarasi 1 veya daha buyuk olmali");
  const taken = Object.entries(assignments).find(([, a]) => a.channelId === channelId && a.number === target);
  if (taken) throw new Error(`Bu kanalda ${target} numara zaten dolu`);
  assignments[projectId] = { channelId, number: target };
  return { ...store, assignments };
}

/** Projeyi kanal icinde bir yukari / asagi tasir (komsusuyla numara degistirir). */
export function moveProject(store: ChannelStore, projectId: string, direction: -1 | 1): ChannelStore {
  const current = store.assignments[projectId];
  if (!current) throw new Error("Anlati bir kanala bagli degil");
  const list = channelProjectIds(store, current.channelId);
  const index = list.findIndex((x) => x.projectId === projectId);
  const neighbor = list[index + direction];
  if (!neighbor) return store;
  return {
    ...store,
    assignments: {
      ...store.assignments,
      [projectId]: { channelId: current.channelId, number: neighbor.number },
      [neighbor.projectId]: { channelId: current.channelId, number: current.number },
    },
  };
}

/** Silinmis projelerin atamalarini temizler. */
export function pruneAssignments(store: ChannelStore, existingProjectIds: Iterable<string>): ChannelStore {
  const existing = new Set(existingProjectIds);
  const assignments = Object.fromEntries(Object.entries(store.assignments).filter(([id]) => existing.has(id)));
  if (Object.keys(assignments).length === Object.keys(store.assignments).length) return store;
  return { ...store, assignments };
}

/**
 * Ilk kurulum: kanal kaydi hic yoksa varsayilan kanal acilir ve mevcut anlatilar
 * olusturulma sirasina gore 1, 2, 3 … diye ona baglanir.
 */
export function seedChannelStore(
  channel: Channel,
  projects: Array<{ id: string; createdAt: Date | string }>
): ChannelStore {
  let store = addChannel(emptyChannelStore(), channel);
  const ordered = [...projects].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  for (const p of ordered) store = assignProject(store, p.id, channel.id);
  return store;
}
