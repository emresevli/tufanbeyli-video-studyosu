import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

/**
 * Panel girisi: kullanicilar data/kullanicilar.json'da (scrypt ozetli sifre), oturum imza anahtari
 * data/oturum-anahtari, yerel betik anahtari data/yerel-anahtar. Hicbiri panelden disari verilmez.
 */

export const ROLES = ["admin", "editor", "viewer"] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_LABEL: Record<Role, string> = { admin: "Yönetici", editor: "Düzenleyici", viewer: "İzleyici" };

export interface PanelUser {
  id: string;
  username: string;
  displayName: string;
  role: Role;
  passwordHash: string;
  /** Sifre degisince / kullanici silinince eski oturumlar gecersiz olsun */
  sessionVersion: number;
  createdAt: string;
}

export const SESSION_COOKIE = "tvs_oturum";
const SESSION_DAYS = 14;

const DATA = () => path.join(process.cwd(), "data");
const USERS_FILE = () => path.join(DATA(), "kullanicilar.json");
const SECRET_FILE = () => path.join(DATA(), "oturum-anahtari");
const LOCAL_KEY_FILE = () => path.join(DATA(), "yerel-anahtar");
const SETUP_CODE_FILE = () => path.join(DATA(), "ilk-kurulum-kodu.txt");

function ensureData(): void {
  fs.mkdirSync(DATA(), { recursive: true });
}

function readOrCreate(file: string, make: () => string, minLength = 16): string {
  ensureData();
  try {
    const v = fs.readFileSync(file, "utf8").trim();
    if (v.length >= minLength) return v;
  } catch {
    /* yok */
  }
  const v = make();
  fs.writeFileSync(file, v, { encoding: "utf8", mode: 0o600 });
  return v;
}

let secretCache: string | null = null;
function secret(): string {
  if (!secretCache) secretCache = readOrCreate(SECRET_FILE(), () => crypto.randomBytes(32).toString("hex"));
  return secretCache;
}

/** Yerel betikler (ajan / bakim) icin: x-panel-key basligi bu degerle gelirse yonetici sayilir. */
export function localKey(): string {
  return readOrCreate(LOCAL_KEY_FILE(), () => crypto.randomBytes(24).toString("hex"));
}

export function listUsers(): PanelUser[] {
  try {
    const raw = JSON.parse(fs.readFileSync(USERS_FILE(), "utf8")) as { users?: PanelUser[] };
    return Array.isArray(raw.users) ? raw.users.filter((u) => u && u.id && u.username && u.passwordHash) : [];
  } catch {
    return [];
  }
}

function saveUsers(users: PanelUser[]): void {
  ensureData();
  const tmp = `${USERS_FILE()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ users }, null, 2), { encoding: "utf8", mode: 0o600 });
  fs.renameSync(tmp, USERS_FILE());
}

export function hasUsers(): boolean {
  return listUsers().length > 0;
}

/** Ilk yonetici olusturulurken istenen tek kullanimlik kod (BASLAT penceresinde gosterilir). */
export function setupCode(): string | null {
  if (hasUsers()) {
    fs.rmSync(SETUP_CODE_FILE(), { force: true });
    return null;
  }
  // BASLAT penceresindeki kodla ayni dosya (scripts/panel-info.cjs): 12 hane.
  return readOrCreate(SETUP_CODE_FILE(), () => crypto.randomInt(100000, 999999).toString() + crypto.randomInt(100000, 999999).toString(), 12);
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [kind, saltHex, hashHex] = stored.split("$");
  if (kind !== "scrypt" || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  const got = crypto.scryptSync(password, Buffer.from(saltHex, "hex"), expected.length, { N: 16384, r: 8, p: 1 });
  return got.length === expected.length && crypto.timingSafeEqual(got, expected);
}

export function validatePassword(password: string): string | null {
  if (password.length < 10) return "Şifre en az 10 karakter olmalı";
  if (password.length > 200) return "Şifre çok uzun";
  if (!/[a-zA-ZçğıöşüÇĞİÖŞÜ]/.test(password) || !/\d/.test(password)) return "Şifrede en az bir harf ve bir rakam olmalı";
  return null;
}

export function normalizeUsername(name: string): string {
  return name.trim().toLowerCase();
}

export function validateUsername(name: string): string | null {
  return /^[a-z0-9._-]{3,32}$/.test(normalizeUsername(name)) ? null : "Kullanıcı adı 3–32 karakter: harf, rakam, nokta, tire";
}

export function createUser(input: { username: string; displayName?: string; password: string; role: Role }): PanelUser {
  const username = normalizeUsername(input.username);
  const users = listUsers();
  const userErr = validateUsername(username);
  if (userErr) throw new Error(userErr);
  const passErr = validatePassword(input.password);
  if (passErr) throw new Error(passErr);
  if (users.some((u) => u.username === username)) throw new Error("Bu kullanıcı adı zaten var");
  const user: PanelUser = {
    id: crypto.randomUUID(),
    username,
    displayName: (input.displayName || username).trim().slice(0, 60),
    role: input.role,
    passwordHash: hashPassword(input.password),
    sessionVersion: 1,
    createdAt: new Date().toISOString(),
  };
  saveUsers([...users, user]);
  if (users.length === 0) fs.rmSync(SETUP_CODE_FILE(), { force: true });
  return user;
}

export function updateUser(id: string, patch: { role?: Role; password?: string; displayName?: string }): PanelUser {
  const users = listUsers();
  const i = users.findIndex((u) => u.id === id);
  if (i < 0) throw new Error("Kullanıcı yok");
  const u = { ...users[i] };
  if (patch.role && patch.role !== u.role) {
    if (u.role === "admin" && users.filter((x) => x.role === "admin").length === 1) throw new Error("Son yöneticinin rolü değiştirilemez");
    u.role = patch.role;
    u.sessionVersion += 1;
  }
  if (patch.password) {
    const err = validatePassword(patch.password);
    if (err) throw new Error(err);
    u.passwordHash = hashPassword(patch.password);
    u.sessionVersion += 1;
  }
  if (patch.displayName !== undefined) u.displayName = patch.displayName.trim().slice(0, 60) || u.username;
  users[i] = u;
  saveUsers(users);
  return u;
}

export function deleteUser(id: string): void {
  const users = listUsers();
  const target = users.find((u) => u.id === id);
  if (!target) return;
  if (target.role === "admin" && users.filter((x) => x.role === "admin").length === 1) throw new Error("Son yönetici silinemez");
  saveUsers(users.filter((u) => u.id !== id));
}

export function publicUser(u: PanelUser) {
  return { id: u.id, username: u.username, displayName: u.displayName, role: u.role, createdAt: u.createdAt };
}

function sign(data: string): string {
  return crypto.createHmac("sha256", secret()).update(data).digest("base64url");
}

/** "Beni hatirla" isaretliyse oturum bu kadar gun surer; degilse cerez uygulama/tarayici kapaninca silinir. */
export const REMEMBER_DAYS = 30;
const SHORT_SESSION_DAYS = 1;

export function createSessionToken(user: PanelUser, days: number = SESSION_DAYS): string {
  const exp = Date.now() + days * 86_400_000;
  const body = `${user.id}.${exp}.${user.sessionVersion}`;
  return `${body}.${sign(body)}`;
}

export function sessionMaxAgeSeconds(days: number = SESSION_DAYS): number {
  return days * 86_400;
}

/** Oturumun gecerlilik suresi (gun): hatirla -> 30, degilse 1 (cerez zaten oturum cerezi olur). */
export function sessionDays(remember: boolean): number {
  return remember ? REMEMBER_DAYS : SHORT_SESSION_DAYS;
}

/** Gecerli oturumun kullanicisi; imza, sure ve surum kontrol edilir. */
export function userFromToken(token: string | undefined | null): PanelUser | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 4) return null;
  const [id, expStr, verStr, sig] = parts;
  const body = `${id}.${expStr}.${verStr}`;
  const expected = sign(body);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  if (!(Number(expStr) > Date.now())) return null;
  const user = listUsers().find((u) => u.id === id);
  if (!user || user.sessionVersion !== Number(verStr)) return null;
  return user;
}

export function verifyLocalKey(value: string | null): boolean {
  if (!value) return false;
  const a = Buffer.from(value);
  const b = Buffer.from(localKey());
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Basit giris deneme siniri: kullanici adi basina 15 dk'da 8 hatali deneme. */
const attempts = new Map<string, { count: number; first: number }>();
export function loginAllowed(key: string): boolean {
  const a = attempts.get(key);
  if (!a) return true;
  if (Date.now() - a.first > 15 * 60_000) {
    attempts.delete(key);
    return true;
  }
  return a.count < 8;
}
export function noteLoginFailure(key: string): void {
  const a = attempts.get(key);
  if (!a || Date.now() - a.first > 15 * 60_000) attempts.set(key, { count: 1, first: Date.now() });
  else a.count += 1;
}
export function clearLoginFailures(key: string): void {
  attempts.delete(key);
}
