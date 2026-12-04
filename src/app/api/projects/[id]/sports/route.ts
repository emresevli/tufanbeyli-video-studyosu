import { handle } from "@/server/lib/api";
import { loadSportsState } from "@/server/services/sports-project";

export const runtime = "nodejs";

type Params = { params: Promise<{ id: string }> };

/** Kayitli mac verisi (longform/mac.json) + uretilmis kartlar */
export async function GET(_request: Request, { params }: Params) {
  return handle(async () => {
    const { id } = await params;
    return loadSportsState(id);
  });
}
