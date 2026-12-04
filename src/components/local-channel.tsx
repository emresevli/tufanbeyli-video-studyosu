"use client";

import * as React from "react";
import { Play } from "lucide-react";
import { mediaUrl } from "@/lib/client-api";
import { cn } from "@/lib/utils";

/** Yerel Kanal (04.11): API öğesi + YouTube benzeri küçük kart (kanal sayfası ve Yerel Kanal sayfası ortak). */
export type LocalItem = {
  id: string; tur: "video" | "shorts"; dosya: string; baslik: string; aciklama: string; etiketler: string[];
  kapak?: string; kaynak?: string; kanalId?: string; olusturma: string; guncelleme: string;
};
export type LocalChannel = { ad: string; aciklama: string; avatar?: string; banner?: string };

/** Kapak yoksa videonun 1. saniyesi (preload=metadata, #t=1) gösterilir; ağır değil, yalnız ilk kareyi çeker. */
export function LocalThumb({ item, className }: { item: LocalItem; className?: string }) {
  const shorts = item.tur === "shorts";
  return (
    <div className={cn("relative overflow-hidden rounded-lg bg-black", shorts ? "aspect-[9/16]" : "aspect-video", className)}>
      {item.kapak ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={mediaUrl(item.kapak)} alt="" loading="lazy" className="h-full w-full object-cover" />
      ) : (
        <video src={`${mediaUrl(item.dosya)}#t=1`} preload="metadata" muted playsInline className="h-full w-full object-cover" />
      )}
      {shorts && <span className="absolute left-1.5 top-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-semibold text-white">SHORTS</span>}
      <Play className="absolute bottom-1.5 right-1.5 h-4 w-4 text-white/80" />
    </div>
  );
}

export function LocalCard({ item, onClick, active }: { item: LocalItem; onClick?: () => void; active?: boolean }) {
  return (
    <button type="button" onClick={onClick} className={cn("w-full text-left", active && "rounded-lg ring-2 ring-primary")}>
      <LocalThumb item={item} />
      <div className="mt-1.5 line-clamp-2 text-[13px] font-medium leading-snug">{item.baslik || "(başlıksız)"}</div>
    </button>
  );
}
