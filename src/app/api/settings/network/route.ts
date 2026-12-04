import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import { handle } from "@/server/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const FILE = path.join(process.cwd(), "data", "ag-erisimi.json");

function lanEnabled(): boolean {
  try {
    return JSON.parse(fs.readFileSync(FILE, "utf8")).lan === true;
  } catch {
    return false;
  }
}

function lanAddresses(): string[] {
  const out: string[] = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family === "IPv4" && !a.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address)) out.push(a.address);
    }
  }
  return out;
}

/** Ev agi erisimi (BASLAT.cmd bunu okuyup 0.0.0.0 ya da 127.0.0.1'e baglar). */
export async function GET() {
  return handle(async () => ({ lan: lanEnabled(), addresses: lanAddresses(), port: process.env.PORT || "3333" }));
}

/** Yalniz yonetici (middleware). Degisiklik paneli yeniden baslatinca gecerli olur. */
export async function PUT(request: Request) {
  return handle(async () => {
    const body = z.object({ lan: z.boolean() }).parse(await request.json());
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(FILE, JSON.stringify({ lan: body.lan }), "utf8");
    return { lan: body.lan, addresses: lanAddresses(), port: process.env.PORT || "3333", restartNeeded: true };
  });
}
