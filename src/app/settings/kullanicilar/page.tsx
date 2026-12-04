"use client";

import * as React from "react";
import { toast } from "sonner";
import { Trash2, UserPlus } from "lucide-react";
import { api, del, postJson, putJson } from "@/lib/client-api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PageHeader } from "@/components/shared";
import { ROLE_LABEL, useCurrentUser, type PanelRole } from "@/components/current-user";

interface UserRow {
  id: string;
  username: string;
  displayName: string;
  role: PanelRole;
  createdAt: string;
}

const ROLE_HELP: Record<PanelRole, string> = {
  admin: "Her şey: ayarlar, anahtarlar, YouTube bağlantısı, kullanıcılar.",
  editor: "Üretim: senaryo, ses, görsel, render, yükleme. Ayarlara ve anahtarlara dokunamaz.",
  viewer: "Yalnızca görür; hiçbir şeyi değiştiremez.",
};

/** Kullanici yonetimi (yalniz yonetici). */
export default function UsersPage() {
  const me = useCurrentUser();
  const [users, setUsers] = React.useState<UserRow[]>([]);
  const [form, setForm] = React.useState({ username: "", displayName: "", password: "", role: "editor" as PanelRole });
  const [busy, setBusy] = React.useState(false);

  const load = React.useCallback(async () => {
    const r = await api<{ users: UserRow[] }>("/api/auth/users", { silent: true }).catch(() => null);
    if (r) setUsers(r.users);
  }, []);
  React.useEffect(() => {
    void load();
  }, [load]);

  const [net, setNet] = React.useState<{ lan: boolean; addresses: string[]; port: string } | null>(null);
  React.useEffect(() => {
    void api<{ lan: boolean; addresses: string[]; port: string }>("/api/settings/network", { silent: true }).then(setNet).catch(() => null);
  }, []);
  async function toggleLan(lan: boolean) {
    setNet(await putJson<{ lan: boolean; addresses: string[]; port: string }>("/api/settings/network", { lan }));
    toast.success("Kaydedildi. BASLAT penceresini kapatıp yeniden açınca geçerli olur.");
  }

  async function add() {
    setBusy(true);
    try {
      const r = await postJson<{ users: UserRow[] }>("/api/auth/users", form);
      setUsers(r.users);
      setForm({ username: "", displayName: "", password: "", role: "editor" });
      toast.success("Kullanıcı eklendi");
    } finally {
      setBusy(false);
    }
  }

  async function setRole(id: string, role: PanelRole) {
    const r = await putJson<{ users: UserRow[] }>(`/api/auth/users/${id}`, { role });
    setUsers(r.users);
    toast.success("Rol değişti");
  }

  async function resetPassword(u: UserRow) {
    const password = window.prompt(`${u.username} için yeni şifre (en az 10 karakter, harf + rakam):`);
    if (!password) return;
    await putJson(`/api/auth/users/${u.id}`, { password });
    toast.success("Şifre sıfırlandı; kullanıcının açık oturumları kapandı");
  }

  async function remove(u: UserRow) {
    if (!window.confirm(`${u.username} silinsin mi?`)) return;
    const r = await del<{ users: UserRow[] }>(`/api/auth/users/${u.id}`);
    setUsers(r.users);
    toast.success("Silindi");
  }

  return (
    <div className="max-w-3xl">
      <PageHeader eyebrow="Sistem" title="Kullanıcılar" description="Panele kimlerin hangi yetkiyle girebileceği." />
      <Card className="mb-5">
        <CardHeader>
          <CardTitle className="text-[15px]">Kullanıcılar</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {users.map((u) => (
            <div key={u.id} className="flex flex-wrap items-center gap-2 rounded-[12px] border border-border px-3 py-2">
              <div className="min-w-[160px] flex-1">
                <div className="text-[13px] font-medium">{u.displayName}</div>
                <div className="text-[11px] text-muted">
                  {u.username}
                  {u.id === me?.id ? " · siz" : ""}
                </div>
              </div>
              <div className="w-[150px]">
                <Select value={u.role} onValueChange={(v) => void setRole(u.id, v as PanelRole)} disabled={u.id === me?.id}>
                  <SelectTrigger className="h-8 text-[12px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(ROLE_LABEL) as PanelRole[]).map((r) => (
                      <SelectItem key={r} value={r}>
                        {ROLE_LABEL[r]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <Button size="sm" variant="outline" onClick={() => void resetPassword(u)}>
                Şifre sıfırla
              </Button>
              <Button size="sm" variant="ghost" disabled={u.id === me?.id} onClick={() => void remove(u)} aria-label="Sil">
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          ))}
        </CardContent>
      </Card>

      {net && (
        <Card className="mb-5">
          <CardHeader>
            <CardTitle className="text-[15px]">Ağ erişimi</CardTitle>
            <CardDescription>
              Açıkken panele ev ağındaki telefon / diğer bilgisayarlardan girilebilir (giriş yine şarttır). Kapalıyken yalnızca bu bilgisayar.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-[12.5px]">
            <div className="flex items-center gap-2">
              <Button size="sm" variant={net.lan ? "default" : "outline"} onClick={() => void toggleLan(true)}>
                Ev ağına açık
              </Button>
              <Button size="sm" variant={!net.lan ? "default" : "outline"} onClick={() => void toggleLan(false)}>
                Yalnız bu bilgisayar
              </Button>
            </div>
            {net.lan && net.addresses.length > 0 && (
              <p className="text-muted">
                Ev ağından adres: {net.addresses.map((ip) => `http://${ip}:${net.port}`).join("  ·  ")}
              </p>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-[15px]">Yeni kullanıcı</CardTitle>
          <CardDescription>{ROLE_HELP[form.role]}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2">
          <div>
            <Label>Kullanıcı adı</Label>
            <Input value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} placeholder="ali" />
          </div>
          <div>
            <Label>Görünen ad</Label>
            <Input value={form.displayName} onChange={(e) => setForm({ ...form, displayName: e.target.value })} placeholder="Ali Yılmaz" />
          </div>
          <div>
            <Label>Geçici şifre</Label>
            <Input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} autoComplete="new-password" />
          </div>
          <div>
            <Label>Rol</Label>
            <Select value={form.role} onValueChange={(v) => setForm({ ...form, role: v as PanelRole })}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(ROLE_LABEL) as PanelRole[]).map((r) => (
                  <SelectItem key={r} value={r}>
                    {ROLE_LABEL[r]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="sm:col-span-2">
            <Button size="sm" loading={busy} disabled={!form.username || !form.password} onClick={() => void add()}>
              <UserPlus className="h-3.5 w-3.5" /> Ekle
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
