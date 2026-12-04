import Link from "next/link";
import { FolderOpen, LayoutDashboard } from "lucide-react";
import { CatFace } from "@/components/cat-face";

/** Bilinmeyen adres: kabuk icinde sakin, yonlendirici 404. */
export default function NotFound() {
  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <div className="w-full max-w-lg rounded-[18px] border border-border bg-surface px-8 py-10 text-center card-shadow hairline-top">
        <CatFace className="mx-auto mb-4 h-20 w-20" blink title="Çakır Tufanbeyli" />
        <div className="section-label">404</div>
        <h1 className="mt-1.5 text-[20px] font-semibold tracking-[-0.02em]">Sayfa bulunamadı</h1>
        <p className="mx-auto mt-2 max-w-sm text-[12.5px] text-muted leading-relaxed">
          Çakır her yere baktı, bu adreste bir şey yok. Taşınmış ya da hiç var olmamış olabilir.
        </p>
        <div className="mt-7 flex flex-wrap items-center justify-center gap-2">
          <Link
            href="/"
            className="focus-ring inline-flex h-9 items-center gap-2 rounded-[10px] brand-gradient px-4 text-sm font-medium text-white"
          >
            <LayoutDashboard className="h-4 w-4" />
            Panele dön
          </Link>
          <Link
            href="/anlatici"
            className="focus-ring inline-flex h-9 items-center gap-2 rounded-[10px] border border-border bg-surface px-4 text-sm font-medium text-foreground hover:bg-surface-2 hover:border-border-strong"
          >
            <FolderOpen className="h-4 w-4" />
            Videolar
          </Link>
        </div>
      </div>
    </div>
  );
}
