"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { PageHeader, EmptyState } from "@/components/shared";
import { SportsMatchPanel } from "@/components/project/sports-match-panel";
import { api } from "@/lib/client-api";

/**
 * Mac sonu yorum: proje sec → mac verisi → grafikler + senaryo iskeleti.
 * (Proje sekmelerine baglanana kadar ayri sayfa; ?proje=<id> ile dogrudan acilir.)
 */

interface ProjectRow {
  id: string;
  name: string;
  title: string;
  templateType: string;
  updatedAt: string;
  films?: ProjectRow[];
}

export default function SportsPage() {
  const [projects, setProjects] = React.useState<ProjectRow[] | null>(null);
  const [selected, setSelected] = React.useState("");

  React.useEffect(() => {
    api<ProjectRow[]>("/api/projects?studyo=1", { silent: true })
      .then((rows) => {
        const flat = rows.flatMap((p) => [p, ...(p.films ?? [])]).filter((p) => p.templateType === "longform");
        flat.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
        setProjects(flat);
        const fromUrl = new URLSearchParams(window.location.search).get("proje");
        setSelected(fromUrl && flat.some((p) => p.id === fromUrl) ? fromUrl : (flat[0]?.id ?? ""));
      })
      .catch(() => setProjects([]));
  }, []);

  function choose(id: string) {
    setSelected(id);
    const url = new URL(window.location.href);
    url.searchParams.set("proje", id);
    window.history.replaceState(null, "", url.toString());
  }

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        eyebrow="Spor"
        title="Maç sonu yorum"
        description="Maç verisini hızlı girişle yaz; skor kartı, istatistik, ilk 11, oyuncu notları, puan durumu kartları sahne koduyla üretilir ve senaryo iskeleti hazırlanır. Maç görüntüsü, arma, logo ve oyuncu fotoğrafı kullanılmaz."
      />

      {projects === null ? (
        <div className="text-[13px] text-muted">Projeler yükleniyor…</div>
      ) : projects.length === 0 ? (
        <EmptyState
          title="Görsel slayt projesi yok"
          description="Önce yeni bir anlatı (Görsel slayt) aç, görsel kaynağını 'Kendi görsellerim' yap; sonra buraya dön."
        />
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-3 rounded-[16px] border border-border bg-surface px-4 py-3">
            <label htmlFor="spor-proje" className="text-[13px] font-semibold">
              Proje
            </label>
            <select
              id="spor-proje"
              value={selected}
              onChange={(e) => choose(e.target.value)}
              className="h-9 min-w-0 max-w-full flex-1 rounded-[10px] border border-border bg-surface-2 px-3 text-[13px] sm:flex-none sm:min-w-[320px]"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title || p.name}
                </option>
              ))}
            </select>
            {selected && (
              <Link
                href={`/anlatici/${selected}`}
                className="inline-flex items-center gap-1 text-[13px] font-semibold text-primary hover:underline"
              >
                Projeyi aç <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            )}
          </div>
          {selected && <SportsMatchPanel key={selected} projectId={selected} />}
        </div>
      )}
    </div>
  );
}
