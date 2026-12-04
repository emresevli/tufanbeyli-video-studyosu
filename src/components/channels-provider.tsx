"use client";

import * as React from "react";
import { api } from "@/lib/client-api";
import { useShellStatus } from "@/components/system-status-provider";

/** Kenar cubugu, yeni anlati ve kanal sayfalari ayni kanal listesini paylasir. */

export interface ChannelSummary {
  id: string;
  name: string;
  createdAt: string;
  projectCount: number;
  nextNumber: number;
}

const ChannelsContext = React.createContext<{
  channels: ChannelSummary[] | null;
  refresh: () => Promise<void>;
}>({
  channels: null,
  refresh: async () => {},
});

export function useChannels() {
  return React.useContext(ChannelsContext);
}

export function ChannelsProvider({ children }: { children: React.ReactNode }) {
  const { tick } = useShellStatus();
  const [channels, setChannels] = React.useState<ChannelSummary[] | null>(null);

  const refresh = React.useCallback(async () => {
    try {
      const r = await api<{ channels: ChannelSummary[] }>("/api/channels", { silent: true });
      setChannels(r.channels);
    } catch {
      setChannels((prev) => prev ?? []);
    }
  }, []);

  // Proje olaylarinda (SSE) sayilar tazelenir; uretim sirasinda olay cok, en fazla 20 sn'de bir (04.11 hız)
  const lastRefresh = React.useRef(0);
  React.useEffect(() => {
    const now = Date.now();
    if (tick !== 0 && now - lastRefresh.current < 20_000) return;
    lastRefresh.current = now;
    void refresh();
  }, [refresh, tick]);

  const value = React.useMemo(() => ({ channels, refresh }), [channels, refresh]);
  return <ChannelsContext.Provider value={value}>{children}</ChannelsContext.Provider>;
}
