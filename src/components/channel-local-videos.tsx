"use client";

import * as React from "react";
import Link from "next/link";
import { FlaskConical } from "lucide-react";
import { api } from "@/lib/client-api";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { LocalCard, type LocalItem } from "@/components/local-channel";

/** Kanal sayfasındaki "Yerel videolar": Yerel Kanal'da bu kanala bağlanan öğeler (04.11). Yüklenmemiş, yalnız yerel. */
export function ChannelLocalVideos({ channelId }: { channelId: string }) {
  const [items, setItems] = React.useState<LocalItem[] | null>(null);
  React.useEffect(() => {
    api<{ ogeler: LocalItem[] }>(`/api/yerel-kanal?kanal=${encodeURIComponent(channelId)}`, { silent: true })
      .then((r) => setItems(r.ogeler))
      .catch(() => setItems([]));
  }, [channelId]);
  if (!items?.length) return null;
  const videos = items.filter((x) => x.tur === "video"), shorts = items.filter((x) => x.tur === "shorts");
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><FlaskConical className="h-4 w-4" /> Yerel videolar</CardTitle>
        <CardDescription>
          Yerel Kanal'da bu kanala bağladıkların; hiçbir yere yüklenmedi. Düzenlemek için <Link className="underline" href="/yerel-kanal">Yerel Kanal</Link>.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!!videos.length && (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {videos.map((v) => <Link key={v.id} href={`/yerel-kanal?oge=${v.id}`}><LocalCard item={v} /></Link>)}
          </div>
        )}
        {!!shorts.length && (
          <div className="grid grid-cols-3 gap-3 md:grid-cols-6">
            {shorts.map((v) => <Link key={v.id} href={`/yerel-kanal?oge=${v.id}`}><LocalCard item={v} /></Link>)}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
