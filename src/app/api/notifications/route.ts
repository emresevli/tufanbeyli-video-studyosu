import { z } from "zod";
import { handle } from "@/server/lib/api";
import { listNotifications, markNotificationsRead } from "@/server/services/notifications";

export const runtime = "nodejs";

/** Son bildirimler + okunmamış sayısı (?limit=). */
export async function GET(request: Request) {
  return handle(async () => listNotifications(Math.min(200, Number(new URL(request.url).searchParams.get("limit")) || 50)));
}

/** { ids?: string[] } okundu say (ids yoksa hepsi). */
export async function POST(request: Request) {
  return handle(async () => {
    const body = z.object({ ids: z.array(z.string().max(40)).max(300).optional() }).parse(await request.json().catch(() => ({})));
    markNotificationsRead(body.ids);
    return listNotifications();
  });
}
