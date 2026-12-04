-- Gecmisi tamamlar: init sonrasi db push ile eklenen tablo/sutunlar (PromptArchive, Suno,
-- paralel proje, proje/karakter alanlari) migration zincirinde yoktu; sifirdan kurulumda
-- 'prisma migrate deploy' eksik veritabani uretiyordu.
-- CreateTable
CREATE TABLE "PromptArchive" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "languageVariant" TEXT NOT NULL DEFAULT 'primary',
    "clipIndex" INTEGER NOT NULL,
    "dialogue" TEXT NOT NULL DEFAULT '',
    "imagePrompt" TEXT NOT NULL DEFAULT '',
    "prompt" TEXT NOT NULL DEFAULT '',
    "sceneDescription" TEXT NOT NULL DEFAULT '',
    "reason" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PromptArchive_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_AppSettings" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT DEFAULT 1,
    "openaiModel" TEXT NOT NULL DEFAULT 'gpt-5',
    "openaiKeyStorageMode" TEXT NOT NULL DEFAULT 'memory',
    "openaiApiKeyEncrypted" TEXT,
    "flowUrl" TEXT NOT NULL DEFAULT 'https://labs.google/fx/tools/flow',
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
INSERT INTO "new_AppSettings" ("azureSpeechKeyEncrypted", "azureSpeechRegion", "chromeProfileDir", "createdAt", "defaultAspectRatio", "defaultClipSeconds", "defaultFlowModel", "downloadDir", "elevenLabsKeyEncrypted", "elevenLabsVoiceId", "ffmpegPath", "ffprobePath", "flowUrl", "generationTimeoutMs", "googleTtsKeyEncrypted", "headless", "id", "maxRetries", "modelSupportMatrix", "openaiApiKeyEncrypted", "openaiKeyStorageMode", "openaiModel", "piperModelDir", "piperPython", "pollIntervalMs", "slowMoMs", "ttsProvider", "updatedAt", "waitBetweenGenerationsMs", "wpmFast", "wpmNormal", "wpmSlow") SELECT "azureSpeechKeyEncrypted", "azureSpeechRegion", "chromeProfileDir", "createdAt", "defaultAspectRatio", "defaultClipSeconds", "defaultFlowModel", "downloadDir", "elevenLabsKeyEncrypted", "elevenLabsVoiceId", "ffmpegPath", "ffprobePath", "flowUrl", "generationTimeoutMs", "googleTtsKeyEncrypted", "headless", "id", "maxRetries", "modelSupportMatrix", "openaiApiKeyEncrypted", "openaiKeyStorageMode", "openaiModel", "piperModelDir", "piperPython", "pollIntervalMs", "slowMoMs", "ttsProvider", "updatedAt", "waitBetweenGenerationsMs", "wpmFast", "wpmNormal", "wpmSlow" FROM "AppSettings";
DROP TABLE "AppSettings";
ALTER TABLE "new_AppSettings" RENAME TO "AppSettings";
CREATE TABLE "new_CharacterProfile" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "projectId" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'main',
    "name" TEXT NOT NULL DEFAULT '',
    "age" INTEGER NOT NULL DEFAULT 20,
    "adult" BOOLEAN NOT NULL DEFAULT true,
    "gender" TEXT NOT NULL DEFAULT 'female',
    "nationalityLook" TEXT NOT NULL DEFAULT '',
    "hair" TEXT NOT NULL DEFAULT '',
    "faceFeatures" TEXT NOT NULL DEFAULT '',
    "makeup" TEXT NOT NULL DEFAULT '',
    "wardrobe" TEXT NOT NULL DEFAULT '',
    "bodyFraming" TEXT NOT NULL DEFAULT '',
    "sittingPose" TEXT NOT NULL DEFAULT '',
    "gestureLevel" TEXT NOT NULL DEFAULT '',
    "voiceCharacter" TEXT NOT NULL DEFAULT '',
    "emotionTone" TEXT NOT NULL DEFAULT '',
    "environment" TEXT NOT NULL DEFAULT '',
    "lighting" TEXT NOT NULL DEFAULT '',
    "cameraAngle" TEXT NOT NULL DEFAULT '',
    "lensLook" TEXT NOT NULL DEFAULT '',
    "background" TEXT NOT NULL DEFAULT '',
    "negativePrompt" TEXT NOT NULL DEFAULT '',
    "referenceImagePath" TEXT,
    "flowCharacterReference" TEXT NOT NULL DEFAULT '',
    "baseAppearancePrompt" TEXT NOT NULL DEFAULT '',
    "baseWardrobePrompt" TEXT NOT NULL DEFAULT '',
    "baseEnvironmentPrompt" TEXT NOT NULL DEFAULT '',
    "baseCameraPrompt" TEXT NOT NULL DEFAULT '',
    "baseVoicePrompt" TEXT NOT NULL DEFAULT '',
    "dnaCard" TEXT NOT NULL DEFAULT '{}',
    "imagePrompt" TEXT NOT NULL DEFAULT '',
    "imageApproved" BOOLEAN NOT NULL DEFAULT false,
    "styleCloset" TEXT NOT NULL DEFAULT '[]',
    "storyRole" TEXT NOT NULL DEFAULT '',
    "storyNote" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "CharacterProfile_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_CharacterProfile" ("adult", "age", "background", "baseAppearancePrompt", "baseCameraPrompt", "baseEnvironmentPrompt", "baseVoicePrompt", "baseWardrobePrompt", "bodyFraming", "cameraAngle", "createdAt", "dnaCard", "emotionTone", "environment", "faceFeatures", "flowCharacterReference", "gender", "gestureLevel", "hair", "id", "imageApproved", "imagePrompt", "lensLook", "lighting", "makeup", "name", "nationalityLook", "negativePrompt", "projectId", "referenceImagePath", "role", "sittingPose", "storyNote", "storyRole", "updatedAt", "voiceCharacter", "wardrobe") SELECT "adult", "age", "background", "baseAppearancePrompt", "baseCameraPrompt", "baseEnvironmentPrompt", "baseVoicePrompt", "baseWardrobePrompt", "bodyFraming", "cameraAngle", "createdAt", "dnaCard", "emotionTone", "environment", "faceFeatures", "flowCharacterReference", "gender", "gestureLevel", "hair", "id", "imageApproved", "imagePrompt", "lensLook", "lighting", "makeup", "name", "nationalityLook", "negativePrompt", "projectId", "referenceImagePath", "role", "sittingPose", "storyNote", "storyRole", "updatedAt", "voiceCharacter", "wardrobe" FROM "CharacterProfile";
DROP TABLE "CharacterProfile";
ALTER TABLE "new_CharacterProfile" RENAME TO "CharacterProfile";
CREATE INDEX "CharacterProfile_projectId_role_idx" ON "CharacterProfile"("projectId", "role");
CREATE TABLE "new_Project" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL DEFAULT '',
    "topic" TEXT NOT NULL DEFAULT '',
    "genre" TEXT NOT NULL DEFAULT 'gizem',
    "targetDurationSeconds" INTEGER NOT NULL DEFAULT 180,
    "storyLanguage" TEXT NOT NULL DEFAULT 'Türkçe',
    "speechLanguage" TEXT NOT NULL DEFAULT 'Türkçe',
    "audience" TEXT NOT NULL DEFAULT '',
    "narrationStyle" TEXT NOT NULL DEFAULT '',
    "openingHook" TEXT NOT NULL DEFAULT '',
    "avoidList" TEXT NOT NULL DEFAULT '',
    "speechPace" TEXT NOT NULL DEFAULT 'normal',
    "targetWordCount" INTEGER NOT NULL DEFAULT 0,
    "templateType" TEXT NOT NULL DEFAULT 'narrator',
    "longformSettings" TEXT NOT NULL DEFAULT '{}',
    "timeTravelSettings" TEXT NOT NULL DEFAULT '{}',
    "songSettings" TEXT NOT NULL DEFAULT '{}',
    "status" TEXT NOT NULL DEFAULT 'draft',
    "flowModel" TEXT NOT NULL DEFAULT 'Veo 3.1 Fast',
    "flowImageModel" TEXT NOT NULL DEFAULT 'Nano Banana 2',
    "clipSeconds" INTEGER NOT NULL DEFAULT 8,
    "aspectRatio" TEXT NOT NULL DEFAULT '16:9',
    "outputsPerGeneration" INTEGER NOT NULL DEFAULT 1,
    "audioEnabled" BOOLEAN NOT NULL DEFAULT true,
    "useReference" BOOLEAN NOT NULL DEFAULT true,
    "useFlowCharacter" BOOLEAN NOT NULL DEFAULT true,
    "useStartFrame" BOOLEAN NOT NULL DEFAULT false,
    "usePrevLastFrame" BOOLEAN NOT NULL DEFAULT true,
    "reuseFlowProject" BOOLEAN NOT NULL DEFAULT true,
    "flowProjectName" TEXT NOT NULL DEFAULT '',
    "flowProjectUrl" TEXT NOT NULL DEFAULT '',
    "generateButtonMode" TEXT NOT NULL DEFAULT 'auto',
    "automationMode" TEXT NOT NULL DEFAULT 'full',
    "promptTemplate" TEXT NOT NULL DEFAULT '',
    "allowSubtitles" BOOLEAN NOT NULL DEFAULT false,
    "ageBand" TEXT NOT NULL DEFAULT '',
    "moralLesson" TEXT NOT NULL DEFAULT '',
    "visualStyle" TEXT NOT NULL DEFAULT '',
    "channelName" TEXT NOT NULL DEFAULT '',
    "episodeNumber" INTEGER NOT NULL DEFAULT 1,
    "seriesHook" TEXT NOT NULL DEFAULT '',
    "emotionCurve" TEXT NOT NULL DEFAULT '[]',
    "parentProjectId" TEXT,
    "filmIndex" INTEGER NOT NULL DEFAULT 1,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Project_parentProjectId_fkey" FOREIGN KEY ("parentProjectId") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Project" ("ageBand", "allowSubtitles", "aspectRatio", "audience", "audioEnabled", "automationMode", "avoidList", "channelName", "clipSeconds", "createdAt", "emotionCurve", "episodeNumber", "flowImageModel", "flowModel", "flowProjectName", "generateButtonMode", "genre", "id", "longformSettings", "moralLesson", "name", "narrationStyle", "openingHook", "outputsPerGeneration", "promptTemplate", "reuseFlowProject", "seriesHook", "slug", "speechLanguage", "speechPace", "status", "storyLanguage", "targetDurationSeconds", "targetWordCount", "templateType", "timeTravelSettings", "title", "topic", "updatedAt", "useFlowCharacter", "usePrevLastFrame", "useReference", "useStartFrame", "visualStyle") SELECT "ageBand", "allowSubtitles", "aspectRatio", "audience", "audioEnabled", "automationMode", "avoidList", "channelName", "clipSeconds", "createdAt", "emotionCurve", "episodeNumber", "flowImageModel", "flowModel", "flowProjectName", "generateButtonMode", "genre", "id", "longformSettings", "moralLesson", "name", "narrationStyle", "openingHook", "outputsPerGeneration", "promptTemplate", "reuseFlowProject", "seriesHook", "slug", "speechLanguage", "speechPace", "status", "storyLanguage", "targetDurationSeconds", "targetWordCount", "templateType", "timeTravelSettings", "title", "topic", "updatedAt", "useFlowCharacter", "usePrevLastFrame", "useReference", "useStartFrame", "visualStyle" FROM "Project";
DROP TABLE "Project";
ALTER TABLE "new_Project" RENAME TO "Project";
CREATE UNIQUE INDEX "Project_slug_key" ON "Project"("slug");
CREATE INDEX "Project_status_idx" ON "Project"("status");
CREATE INDEX "Project_createdAt_idx" ON "Project"("createdAt");
CREATE INDEX "Project_parentProjectId_idx" ON "Project"("parentProjectId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "PromptArchive_projectId_createdAt_idx" ON "PromptArchive"("projectId", "createdAt");

