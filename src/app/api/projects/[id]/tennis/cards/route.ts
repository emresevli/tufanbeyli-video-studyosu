import { handle } from "@/server/lib/api";
import { prisma } from "@/server/db";
import { generateTennisCards, readTennisDeck } from "@/server/services/tennis-graphics";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Court Lore kart destesi (longform/tenis-kartlari.json) */
export async function GET(_request: Request, { params }: Params) {
  return handle(async () => {
    const project = await prisma.project.findUniqueOrThrow({ where: { id: (await params).id } });
    return { deck: readTennisDeck(project.slug) };
  });
}

/** Desteden kartlari uretir: tenis-grafikleri/ (yatay + dikey) ve my-images/ (sahne kartlari). */
export async function POST(_request: Request, { params }: Params) {
  return handle(async () => generateTennisCards((await params).id));
}
