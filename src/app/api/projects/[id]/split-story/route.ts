import { z } from "zod";
import { handle } from "@/server/lib/api";
import { prisma } from "@/server/db";
import { splitProjectStory } from "@/server/services/clips";

export const runtime = "nodejs";
export const maxDuration = 1200;

type Params = { params: Promise<{ id: string }> };

const bodySchema = z
  .object({
    force: z.boolean().optional(),
  })
  .optional();

export async function POST(request: Request, { params }: Params) {
  return handle(async () => {
    const { id } = await params;
    const body = bodySchema.parse(await request.json().catch(() => ({})));
    await prisma.project.findUniqueOrThrow({ where: { id }, select: { id: true } });
    return splitProjectStory(id, { force: Boolean(body?.force) });
  });
}
