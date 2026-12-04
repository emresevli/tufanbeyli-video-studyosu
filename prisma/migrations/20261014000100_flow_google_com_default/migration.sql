-- Google Flow labs.google'dan flow.google.com'a tasindi: yeni kurulumlarin varsayilan adresi.
-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_AppSettings" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT DEFAULT 1,
    "openaiModel" TEXT NOT NULL DEFAULT 'gpt-5',
    "openaiKeyStorageMode" TEXT NOT NULL DEFAULT 'memory',
    "openaiApiKeyEncrypted" TEXT,
    "flowUrl" TEXT NOT NULL DEFAULT 'https://flow.google.com/',
    "chromeProfileDir" TEXT NOT NULL DEFAULT '',
    "downloadDir" TEXT NOT NULL DEFAULT '',
    "ffmpegPath" TEXT NOT NULL DEFAULT 'ffmpeg',
    "ffprobePath" TEXT NOT NULL DEFAULT 'ffprobe',
    "maxRetries" INTEGER NOT NULL DEFAULT 3,
    "waitBetweenGenerationsMs" INTEGER NOT NULL DEFAULT 8000,
    "generationTimeoutMs" INTEGER NOT NULL DEFAULT 420000,
    "pollIntervalMs" INTEGER NOT NULL DEFAULT 3000,
    "defaultFlowModel" TEXT NOT NULL DEFAULT 'Veo 3.1 Fast',
    "defaultClipSeconds" INTEGER NOT NULL DEFAULT 8,
    "defaultAspectRatio" TEXT NOT NULL DEFAULT '16:9',
    "headless" BOOLEAN NOT NULL DEFAULT false,
    "slowMoMs" INTEGER NOT NULL DEFAULT 120,
    "maxParallelProjects" INTEGER NOT NULL DEFAULT 4,
    "wpmSlow" INTEGER NOT NULL DEFAULT 121,
    "wpmNormal" INTEGER NOT NULL DEFAULT 143,
    "wpmFast" INTEGER NOT NULL DEFAULT 165,
    "modelSupportMatrix" TEXT NOT NULL DEFAULT '{}',
    "ttsProvider" TEXT NOT NULL DEFAULT 'google',
    "googleTtsKeyEncrypted" TEXT,
    "azureSpeechKeyEncrypted" TEXT,
    "azureSpeechRegion" TEXT NOT NULL DEFAULT 'westeurope',
    "elevenLabsKeyEncrypted" TEXT,
    "elevenLabsVoiceId" TEXT NOT NULL DEFAULT '',
    "sunoApiKeyEncrypted" TEXT,
    "sunoApiBaseUrl" TEXT NOT NULL DEFAULT 'https://api.kie.ai',
    "sunoDefaultModel" TEXT NOT NULL DEFAULT 'V4_5',
    "piperPython" TEXT NOT NULL DEFAULT 'python',
    "piperModelDir" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_AppSettings" ("azureSpeechKeyEncrypted", "azureSpeechRegion", "chromeProfileDir", "createdAt", "defaultAspectRatio", "defaultClipSeconds", "defaultFlowModel", "downloadDir", "elevenLabsKeyEncrypted", "elevenLabsVoiceId", "ffmpegPath", "ffprobePath", "flowUrl", "generationTimeoutMs", "googleTtsKeyEncrypted", "headless", "id", "maxParallelProjects", "maxRetries", "modelSupportMatrix", "openaiApiKeyEncrypted", "openaiKeyStorageMode", "openaiModel", "piperModelDir", "piperPython", "pollIntervalMs", "slowMoMs", "sunoApiBaseUrl", "sunoApiKeyEncrypted", "sunoDefaultModel", "ttsProvider", "updatedAt", "waitBetweenGenerationsMs", "wpmFast", "wpmNormal", "wpmSlow") SELECT "azureSpeechKeyEncrypted", "azureSpeechRegion", "chromeProfileDir", "createdAt", "defaultAspectRatio", "defaultClipSeconds", "defaultFlowModel", "downloadDir", "elevenLabsKeyEncrypted", "elevenLabsVoiceId", "ffmpegPath", "ffprobePath", "flowUrl", "generationTimeoutMs", "googleTtsKeyEncrypted", "headless", "id", "maxParallelProjects", "maxRetries", "modelSupportMatrix", "openaiApiKeyEncrypted", "openaiKeyStorageMode", "openaiModel", "piperModelDir", "piperPython", "pollIntervalMs", "slowMoMs", "sunoApiBaseUrl", "sunoApiKeyEncrypted", "sunoDefaultModel", "ttsProvider", "updatedAt", "waitBetweenGenerationsMs", "wpmFast", "wpmNormal", "wpmSlow" FROM "AppSettings";
DROP TABLE "AppSettings";
ALTER TABLE "new_AppSettings" RENAME TO "AppSettings";
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

