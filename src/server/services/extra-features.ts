import fs from "node:fs";
import path from "node:path";
import { APP_ROOT } from "@/server/lib/paths";
import { parseExtraFeatures, type ExtraFeatures } from "@/lib/extra-features";

/** Ek ozellik bayraklari veritabanina degil bu dosyaya yazilir (sema degismesin). */
export const EXTRA_FEATURES_FILE = path.join(APP_ROOT, "data", "ek-ozellikler.json");

export function readExtraFeatures(file = EXTRA_FEATURES_FILE): ExtraFeatures {
  try {
    return parseExtraFeatures(JSON.parse(fs.readFileSync(file, "utf8")));
  } catch {
    return parseExtraFeatures(null);
  }
}

export function writeExtraFeatures(patch: Partial<ExtraFeatures>, file = EXTRA_FEATURES_FILE): ExtraFeatures {
  const next = parseExtraFeatures({ ...readExtraFeatures(file), ...patch });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`, "utf8");
  return next;
}
