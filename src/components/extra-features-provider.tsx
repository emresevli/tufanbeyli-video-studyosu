"use client";

import * as React from "react";
import { api, putJson } from "@/lib/client-api";
import { DEFAULT_EXTRA_FEATURES, type ExtraFeatureId, type ExtraFeatures } from "@/lib/extra-features";

/**
 * Ek ozellik bayraklari tum panelde tek kaynaktan okunur.
 * Yuklenene kadar hepsi kapali sayilir: kapali ozellik bir an bile gorunmez.
 */

const FeaturesContext = React.createContext<{
  features: ExtraFeatures;
  loaded: boolean;
  setFeature: (id: ExtraFeatureId, enabled: boolean) => Promise<void>;
}>({
  features: DEFAULT_EXTRA_FEATURES,
  loaded: false,
  setFeature: async () => {},
});

export function useExtraFeatures() {
  return React.useContext(FeaturesContext);
}

export function ExtraFeaturesProvider({ children }: { children: React.ReactNode }) {
  const [features, setFeatures] = React.useState<ExtraFeatures>(DEFAULT_EXTRA_FEATURES);
  const [loaded, setLoaded] = React.useState(false);

  React.useEffect(() => {
    api<{ features: ExtraFeatures }>("/api/settings/features", { silent: true })
      .then((r) => setFeatures(r.features))
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, []);

  const setFeature = React.useCallback(async (id: ExtraFeatureId, enabled: boolean) => {
    const r = await putJson<{ features: ExtraFeatures }>("/api/settings/features", { [id]: enabled });
    setFeatures(r.features);
  }, []);

  const value = React.useMemo(() => ({ features, loaded, setFeature }), [features, loaded, setFeature]);
  return <FeaturesContext.Provider value={value}>{children}</FeaturesContext.Provider>;
}
