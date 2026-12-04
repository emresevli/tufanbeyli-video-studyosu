import { z } from "zod";
import { handle } from "@/server/lib/api";
import { EXTRA_FEATURES } from "@/lib/extra-features";
import { readExtraFeatures, writeExtraFeatures } from "@/server/services/extra-features";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const updateSchema = z
  .object(Object.fromEntries(EXTRA_FEATURES.map((f) => [f.id, z.boolean().optional()])))
  .strict();

/** Ek ozellikler (varsayilan kapali). */
export async function GET() {
  return handle(async () => ({ features: readExtraFeatures() }));
}

export async function PUT(request: Request) {
  return handle(async () => {
    const body = updateSchema.parse(await request.json());
    return { features: writeExtraFeatures(body) };
  });
}
