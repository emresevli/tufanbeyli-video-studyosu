"use client";

import { Label } from "@/components/ui/label";
import { type LongformImageProvider } from "@/lib/longform-catalog";
import { FlowImageModelField } from "@/components/flow-image-model-field";
import { cn } from "@/lib/utils";
import { useExtraFeatures } from "@/components/extra-features-provider";

/**
 * Resim kaynagi: Flow (model secilebilir: Nano Banana 2 / Pro — Pro'nun kotasi
 * dolunca 2'ye gecmek icin), kullanicinin kendi yukledigi gorseller, ya da
 * kullanicinin istem dosyasiyla Flow'da uretilen gorseller.
 * Duz "Flow" (promptu bot yazar) ek ozelliktir: kapaliyken yalnizca zaten seciliyse gorunur.
 */
export function LongformImageSourcePicker({
  provider = "flow",
  model,
  onChange,
}: {
  provider?: LongformImageProvider;
  model: string;
  onChange: (next: { imageProvider: LongformImageProvider; imageModel: string }) => void;
}) {
  const { features } = useExtraFeatures();
  const options: Array<{ id: LongformImageProvider; title: string; hint: string }> = [
    {
      id: "flow-prompts",
      title: "Flow (kendi promptlarım)",
      hint: `prompts.md + stil referansı · ${model}`,
    },
    { id: "upload", title: "Kendi görsellerim", hint: "Hazır görselleri yüklersin (S01.png, S01b.png …)" },
    ...(features.botFlowImages || provider === "flow"
      ? [{ id: "flow" as const, title: "Flow (bot promptu)", hint: `${model} · Chrome açık` }]
      : []),
  ];
  return (
    <div className="space-y-3">
      <div>
        <Label>Görsel kaynağı</Label>
        <div className={cn("mt-1.5 grid grid-cols-1 gap-2", options.length > 2 ? "sm:grid-cols-3" : "sm:grid-cols-2")}>
          {options.map((option) => (
            <button
              key={option.id}
              type="button"
              onClick={() => onChange({ imageProvider: option.id, imageModel: model })}
              className={cn(
                "rounded-[12px] border px-3 py-2.5 text-left",
                provider === option.id
                  ? "border-primary bg-primary-soft/40 ring-1 ring-primary/30"
                  : "border-border bg-surface hover:border-primary/40"
              )}
            >
              <div className="text-[13px] font-semibold">{option.title}</div>
              <div className="mt-0.5 text-[10.5px] text-muted leading-snug">{option.hint}</div>
            </button>
          ))}
        </div>
      </div>
      {provider !== "upload" && (
        <FlowImageModelField
          value={model}
          onChange={(imageModel) => onChange({ imageProvider: provider, imageModel })}
        />
      )}
    </div>
  );
}
