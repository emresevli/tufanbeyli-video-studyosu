"use client";

import * as React from "react";
import Link from "next/link";
import { toast } from "sonner";
import { putJson } from "@/lib/client-api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/shared";
import { ROLE_LABEL, logout, useCurrentUser } from "@/components/current-user";

export default function AccountPage() {
  const user = useCurrentUser();
  const [current, setCurrent] = React.useState("");
  const [next, setNext] = React.useState("");
  const [next2, setNext2] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  async function change() {
    if (next !== next2) {
      toast.error("Yeni şifreler aynı değil");
      return;
    }
    setBusy(true);
    try {
      await putJson("/api/auth/password", { current, next });
      setCurrent("");
      setNext("");
      setNext2("");
      toast.success("Şifre değişti. Diğer cihazlardaki oturumlar kapandı.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-xl">
      <PageHeader eyebrow="Hesap" title="Hesabım" description={user ? `${user.displayName} · ${ROLE_LABEL[user.role]}` : ""} />
      <Card className="mb-5">
        <CardHeader>
          <CardTitle className="text-[15px]">Şifre değiştir</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div>
            <Label>Mevcut şifre</Label>
            <Input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" />
          </div>
          <div>
            <Label>Yeni şifre (en az 10 karakter, harf + rakam)</Label>
            <Input type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" />
          </div>
          <div>
            <Label>Yeni şifre (tekrar)</Label>
            <Input type="password" value={next2} onChange={(e) => setNext2(e.target.value)} autoComplete="new-password" />
          </div>
          <Button size="sm" loading={busy} disabled={!current || !next} onClick={() => void change()}>
            Şifreyi değiştir
          </Button>
        </CardContent>
      </Card>
      <div className="flex flex-wrap gap-2">
        {user?.role === "admin" && (
          <Link href="/settings/kullanicilar" className="text-[12.5px] text-primary-strong underline">
            Kullanıcıları yönet
          </Link>
        )}
        <button type="button" className="text-[12.5px] text-muted underline" onClick={() => void logout()}>
          Çıkış yap
        </button>
      </div>
    </div>
  );
}
