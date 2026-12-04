"use client";

import * as React from "react";
import { LogoMark } from "@/components/logo-mark";
import { CatFace } from "@/components/cat-face";

interface Status {
  hasUsers: boolean;
  user: { displayName: string } | null;
}

const LAST_LOGIN_KEY = "tufanbeyli-son-giris";

function safeNext(): string {
  const n = new URLSearchParams(window.location.search).get("next") || "/";
  return n.startsWith("/") && !n.startsWith("//") && !n.startsWith("/\\") && !n.startsWith("/giris") ? n : "/";
}

/** Giris / ilk kurulum (kurulum kodu masaustu uygulamasinin penceresinde ya da BASLAT penceresinde yazar). */
export default function LoginPage() {
  const [status, setStatus] = React.useState<Status | null>(null);
  const [username, setUsername] = React.useState("");
  const [displayName, setDisplayName] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [password2, setPassword2] = React.useState("");
  const [code, setCode] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [remember, setRemember] = React.useState(true);

  // Son giren kullanici adi ve "Beni hatirla" secimi bu cihazda hatirlanir (sifre asla saklanmaz)
  React.useEffect(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(LAST_LOGIN_KEY) || "null") as { username?: string; remember?: boolean } | null;
      if (saved?.username) setUsername(saved.username);
      if (typeof saved?.remember === "boolean") setRemember(saved.remember);
    } catch {
      // tarayici depolamasi kapaliysa bos baslar
    }
  }, []);

  React.useEffect(() => {
    fetch("/api/auth/status")
      .then((r) => r.json())
      .then((j) => {
        setStatus(j.data);
        if (j.data?.user) window.location.replace(safeNext());
      })
      .catch(() => setError("Sunucuya ulaşılamadı"));
  }, []);

  const setup = status && !status.hasUsers;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (setup && password !== password2) {
      setError("Şifreler aynı değil");
      return;
    }
    setBusy(true);
    try {
      const res = await fetch(setup ? "/api/auth/setup" : "/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(setup ? { code, username, displayName, password } : { username, password, remember }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j.ok) {
        setError(j.error || "Giriş başarısız");
        return;
      }
      try {
        window.localStorage.setItem(LAST_LOGIN_KEY, JSON.stringify(remember || setup ? { username, remember: true } : { remember: false }));
      } catch {
        // depolama yoksa hatirlanmaz
      }
      window.location.replace(safeNext());
    } finally {
      setBusy(false);
    }
  }

  const input = "w-full rounded-[12px] border border-border bg-surface px-3 py-2.5 text-[14px] outline-none focus:border-primary";

  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <form onSubmit={submit} className="w-full max-w-[400px] rounded-[22px] border border-border bg-surface/90 p-7 elevated space-y-4">
        <div className="flex items-center gap-3">
          <LogoMark className="h-11 w-11 shrink-0" />
          <div>
            <div className="text-[17px] font-extrabold leading-tight">Tufanbeyli</div>
            <div className="text-[11px] tracking-[0.18em] text-muted uppercase">Video Stüdyosu</div>
          </div>
        </div>
        <div>
          <h1 className="text-[18px] font-bold">{setup ? "İlk kurulum: yönetici hesabı" : "Giriş"}</h1>
          <p className="mt-1 text-[12.5px] text-muted leading-relaxed">
            {setup
              ? "Bu panelin ilk hesabını oluşturun. Kurulum kodu masaüstü uygulamasının açılışta gösterdiği pencerede (ya da paneli başlatan BASLAT penceresinde) yazıyor."
              : "Panele erişmek için kullanıcı adınız ve şifreniz."}
          </p>
        </div>

        {setup && (
          <label className="block space-y-1">
            <span className="text-[12px] font-medium">Kurulum kodu</span>
            <input className={input} value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" required />
          </label>
        )}
        <label className="block space-y-1">
          <span className="text-[12px] font-medium">Kullanıcı adı</span>
          <input className={input} value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoFocus={!username} required />
        </label>
        {setup && (
          <label className="block space-y-1">
            <span className="text-[12px] font-medium">Görünen ad</span>
            <input className={input} value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Adınız Soyadınız" />
          </label>
        )}
        <label className="block space-y-1">
          <span className="text-[12px] font-medium">Şifre</span>
          <input
            className={input}
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={setup ? "new-password" : "current-password"}
            required
          />
        </label>
        {setup && (
          <>
            <label className="block space-y-1">
              <span className="text-[12px] font-medium">Şifre (tekrar)</span>
              <input className={input} type="password" value={password2} onChange={(e) => setPassword2(e.target.value)} autoComplete="new-password" required />
            </label>
            <p className="text-[11px] text-muted">En az 10 karakter, en az bir harf ve bir rakam.</p>
          </>
        )}
        {!setup && (
          <label className="flex cursor-pointer items-center gap-2 text-[13px]">
            <input type="checkbox" className="h-4 w-4 accent-[var(--color-primary)]" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
            <span>Beni hatırla</span>
            <span className="text-[11px] text-muted">(30 gün açık kalır)</span>
          </label>
        )}

        {error && <p className="text-[12.5px] text-danger">{error}</p>}
        <button
          type="submit"
          disabled={busy || !status}
          className="w-full rounded-[12px] bg-primary px-4 py-2.5 text-[14px] font-semibold text-white disabled:opacity-60"
        >
          {busy ? "Bekleyin…" : setup ? "Hesabı oluştur ve gir" : "Giriş yap"}
        </button>
        <div className="flex items-center justify-center gap-2 pt-1 text-[11px] text-muted">
          <CatFace className="h-6 w-6" blink title="Çakır Tufanbeyli" />
          Kalite kontrol: Çakır Tufanbeyli
        </div>
      </form>
    </div>
  );
}
