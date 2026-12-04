"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowRight, Plus, Tv } from "lucide-react";
import { postJson } from "@/lib/client-api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, PageHeader } from "@/components/shared";
import { useChannels } from "@/components/channels-provider";

/** Kanallar: her kanalin videolari kendi sayfasinda 1, 2, 3 … diye durur. */
export default function ChannelsPage() {
  const router = useRouter();
  const { channels, refresh } = useChannels();
  const [name, setName] = React.useState("");
  const [creating, setCreating] = React.useState(false);

  async function create() {
    if (!name.trim()) {
      toast.error("Kanal adı gerekli");
      return;
    }
    setCreating(true);
    try {
      const { id } = await postJson<{ id: string }>("/api/channels", { name: name.trim() });
      setName("");
      await refresh();
      toast.success("Kanal eklendi — kurulum adımlarına geçiliyor");
      router.push(`/kanallar/${id}/kurulum`);
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="pb-16">
      <PageHeader
        eyebrow="Kanallar"
        title="Kanallar"
        description="Her kanalın anlatıları kendi sayfasında sıra numarasıyla durur. Yeni anlatı açarken kanalı seçersin; sıradaki numarayı kendisi alır."
      />

      <div className="space-y-4">
        {channels === null ? (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Skeleton className="h-32 rounded-[18px]" />
            <Skeleton className="h-32 rounded-[18px]" />
          </div>
        ) : channels.length === 0 ? (
          <EmptyState icon={<Tv className="h-7 w-7" />} title="Henüz kanal yok" description="Aşağıdan ilk kanalını ekle." />
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {channels.map((channel) => (
              <Link key={channel.id} href={`/kanallar/${channel.id}`} className="focus-ring rounded-[18px]">
                <Card className="card-lift h-full">
                  <CardHeader className="flex-row items-center gap-3">
                    <span className="icon-tile icon-tile-solid h-11 w-11 rounded-[13px]">
                      <Tv className="h-5 w-5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <CardTitle className="truncate">{channel.name}</CardTitle>
                      <CardDescription>
                        {channel.projectCount} video · sıradaki numara {channel.nextNumber}
                      </CardDescription>
                    </div>
                    <ArrowRight className="h-4 w-4 text-muted-2" />
                  </CardHeader>
                </Card>
              </Link>
            ))}
          </div>
        )}

        <Card>
          <CardHeader>
            <CardTitle>Kanal ekle</CardTitle>
            <CardDescription>Ekledikten sonra kurulum açılır: kimlik, görsel stil, logo + banner, varsayılanlar.</CardDescription>
          </CardHeader>
          <CardContent>
            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void create();
              }}
            >
              <div className="min-w-[240px] flex-1">
                <Label>Kanal adı</Label>
                <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="ör. The Sunrise Lands" />
              </div>
              <Button type="submit" loading={creating}>
                <Plus className="h-4 w-4" /> Ekle
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
