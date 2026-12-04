"use client";

import * as React from "react";
import { toast } from "sonner";
import { Puzzle } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { useExtraFeatures } from "@/components/extra-features-provider";
import { EXTRA_FEATURES, type ExtraFeatureId } from "@/lib/extra-features";

/** Ayarlar > Ek ozellikler: kullanilmayan hatlarin ac/kapat listesi. Aninda kaydedilir. */
export function ExtraFeaturesCard() {
  const { features, loaded, setFeature } = useExtraFeatures();
  const [busy, setBusy] = React.useState<ExtraFeatureId | null>(null);

  async function toggle(id: ExtraFeatureId, enabled: boolean) {
    setBusy(id);
    try {
      await setFeature(id, enabled);
      toast.success(enabled ? "Ek özellik açıldı" : "Ek özellik kapatıldı");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card id="ek-ozellikler">
      <CardHeader>
        <div className="flex items-center gap-2">
          <Puzzle className="h-4 w-4 text-primary" />
          <CardTitle>Ek özellikler</CardTitle>
        </div>
        <CardDescription>
          Ana hattın dışında kalan özellikler. Silinmediler; kapalıyken menüde ve seçeneklerde görünmezler. Açtığında
          hemen geri gelirler (Kaydet gerekmez).
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        {EXTRA_FEATURES.map((feature) => (
          <div
            key={feature.id}
            className="flex items-start justify-between gap-4 rounded-[12px] border border-border bg-surface px-3 py-2.5"
          >
            <div>
              <div className="text-[13px] font-semibold">{feature.label}</div>
              <p className="mt-0.5 text-[11px] text-muted leading-relaxed">{feature.detail}</p>
            </div>
            <Switch
              checked={features[feature.id]}
              disabled={!loaded || busy !== null}
              onCheckedChange={(checked) => void toggle(feature.id, checked)}
              aria-label={feature.label}
            />
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
