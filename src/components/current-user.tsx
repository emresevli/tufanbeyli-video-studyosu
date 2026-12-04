"use client";

import * as React from "react";
import Link from "next/link";
import { LogOut, UserRound } from "lucide-react";

export type PanelRole = "admin" | "editor" | "viewer";
export interface CurrentUser {
  id: string;
  username: string;
  displayName: string;
  role: PanelRole;
}

export const ROLE_LABEL: Record<PanelRole, string> = { admin: "Yönetici", editor: "Düzenleyici", viewer: "İzleyici" };

const Ctx = React.createContext<CurrentUser | null>(null);

export function CurrentUserProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = React.useState<CurrentUser | null>(null);
  React.useEffect(() => {
    fetch("/api/auth/me")
      .then((r) => r.json())
      .then((j) => setUser(j?.data?.user ?? null))
      .catch(() => setUser(null));
  }, []);
  return <Ctx.Provider value={user}>{children}</Ctx.Provider>;
}

export function useCurrentUser(): CurrentUser | null {
  return React.useContext(Ctx);
}

export async function logout(): Promise<void> {
  await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
  window.location.href = "/giris";
}

/** Ust cubuk: oturumdaki kullanici + cikis. */
export function UserBadge() {
  const user = useCurrentUser();
  if (!user) return null;
  return (
    <div className="flex items-center gap-1.5">
      <Link
        href="/settings/hesabim"
        className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-[11.5px] text-muted hover:text-foreground"
        title="Hesabım"
      >
        <UserRound className="h-3.5 w-3.5" />
        {user.displayName}
        <span className="text-[10px] text-muted-2">· {ROLE_LABEL[user.role]}</span>
      </Link>
      <button
        type="button"
        onClick={() => void logout()}
        className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-border text-muted hover:text-foreground"
        title="Çıkış"
        aria-label="Çıkış"
      >
        <LogOut className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
