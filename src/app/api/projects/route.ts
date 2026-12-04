import { handle } from "@/server/lib/api";
import { prisma } from "@/server/db";
import { createProject, createProjectSchema } from "@/server/services/projects";
import { isListedNarration, isSupportedTemplateType, isTimeTravel } from "@/lib/templates";
import { relocateStoredProjectFile } from "@/server/lib/paths";
import { assignProject, channelProjectIds } from "@/lib/channels";
import { loadChannelStore, updateChannelStore } from "@/server/services/channels";
import { applyChannelDefaults, channelVoiceDefaults } from "@/server/services/channel-setup";
import { logger } from "@/server/lib/logger";
import fs from "node:fs";
import path from "node:path";
import { PROJECTS_ROOT } from "@/server/lib/paths";
import { verifyLocalKey } from "@/server/auth/store";

/**
 * 04.11 Emre: ajanın (betik, x-panel-key) açtığı projeler stüdyo listelerinde görünmez; yalnız panelden açılanlar kalır.
 * İşaret projects/<slug>/.ajan dosyası; ?studyo=1 ile istenen listeden düşer (betikler yine bütün listeyi alır).
 */
const AGENT_MARK = ".ajan";
const isAgentProject = (slug: string) => fs.existsSync(path.join(PROJECTS_ROOT, slug, AGENT_MARK));

export const runtime = "nodejs";

export async function GET(request: Request) {
  return handle(async () => {
    const studioOnly = new URL(request.url).searchParams.get("studyo") === "1";
    const projects = (
      await prisma.project.findMany({
        orderBy: [{ filmIndex: "asc" }, { createdAt: "desc" }],
        include: {
          _count: { select: { clips: true, films: true } },
          clips: { where: { status: "completed" }, select: { id: true } },
          characters: { where: { role: "main" }, select: { name: true, referenceImagePath: true }, take: 1 },
        },
      })
    )
      .filter((p) => isListedNarration(p.templateType) || isTimeTravel(p.templateType))
      .filter((p) => !studioOnly || !isAgentProject(p.slug));

    const frames = await prisma.clip.findMany({
      where: {
        projectId: { in: projects.map((p) => p.id) },
        languageVariant: "primary",
        OR: [{ sceneImagePath: { not: null } }, { lastFramePath: { not: null } }],
      },
      select: { projectId: true, index: true, sceneImagePath: true, lastFramePath: true },
      orderBy: { index: "asc" },
    });
    const framesByProject = new Map<string, typeof frames>();
    for (const frame of frames) {
      const list = framesByProject.get(frame.projectId) ?? [];
      list.push(frame);
      framesByProject.set(frame.projectId, list);
    }
    // Acilis karesi cogu zaman karanlik; filmin ilk ceyregindeki kare kapak olur.
    const coverFor = (p: (typeof projects)[number]): string | null => {
      const list = framesByProject.get(p.id) ?? [];
      const start = Math.min(list.length - 1, Math.floor(list.length * 0.2));
      for (let i = 0; i < list.length; i += 1) {
        const frame = list[(Math.max(0, start) + i) % list.length];
        const found =
          relocateStoredProjectFile(frame.sceneImagePath) ?? relocateStoredProjectFile(frame.lastFramePath);
        if (found) return found;
        if (i >= 6) break;
      }
      return relocateStoredProjectFile(p.characters[0]?.referenceImagePath);
    };

    type ListItem = {
      id: string;
      name: string;
      slug: string;
      title: string;
      genre: string;
      templateType: string;
      status: string;
      targetDurationSeconds: number;
      clipCount: number;
      completedClipCount: number;
      createdAt: Date;
      updatedAt: Date;
      parentProjectId: string | null;
      filmIndex: number;
      filmCount: number;
      mainCharacterName: string;
      coverPath: string | null;
      films: ListItem[];
    };

    const toItem = (p: (typeof projects)[number]): ListItem => ({
      id: p.id,
      name: p.name,
      slug: p.slug,
      title: p.title,
      genre: p.genre,
      templateType: p.templateType,
      status: p.status,
      targetDurationSeconds: p.targetDurationSeconds,
      clipCount: p._count.clips,
      completedClipCount: p.clips.length,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
      parentProjectId: p.parentProjectId,
      filmIndex: p.filmIndex,
      filmCount: p._count.films,
      mainCharacterName: p.characters[0]?.name ?? "",
      coverPath: coverFor(p),
      films: [],
    });

    const byId = new Map(projects.map((p) => [p.id, toItem(p)]));
    const roots: ListItem[] = [];
    for (const p of projects) {
      const item = byId.get(p.id)!;
      if (p.parentProjectId && byId.has(p.parentProjectId)) {
        byId.get(p.parentProjectId)!.films.push(item);
      } else if (!p.parentProjectId) {
        roots.push(item);
      } else {
        // Orphan alt film — yine de listede görünsün
        roots.push(item);
      }
    }
    for (const root of roots) {
      root.films.sort((a, b) => a.filmIndex - b.filmIndex);
    }
    roots.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    return roots;
  });
}

export async function POST(request: Request) {
  return handle(async () => {
    const raw = await request.json();
    const body = createProjectSchema.parse(raw);
    if (!isSupportedTemplateType(body.templateType)) {
      throw new Error("Desteklenmeyen sablon turu");
    }
    // Kanal secildiyse: ayarlar kanalin son anlatisindan gelir, anlati siradaki numarayi ve kanal stilini alir
    const channelId = typeof raw?.channelId === "string" && raw.channelId ? raw.channelId : null;
    const channelIds = channelId
      ? channelProjectIds(await loadChannelStore(), channelId).map((x) => x.projectId)
      : [];
    const channelVoice = channelId ? await channelVoiceDefaults(channelId).catch(() => null) : null;
    const project = await createProject(body, { channelProjectIds: channelIds, channelVoice });
    if (verifyLocalKey(request.headers.get("x-panel-key"))) {
      try {
        fs.writeFileSync(path.join(PROJECTS_ROOT, project.slug, AGENT_MARK), new Date().toISOString());
      } catch (err) {
        logger.warn(`Ajan isareti yazilamadi: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    if (channelId) {
      try {
        await updateChannelStore((store) => assignProject(store, project.id, channelId));
        await applyChannelDefaults(channelId, project.id);
      } catch (err) {
        logger.warn(`Anlati kanala baglanamadi: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return project;
  });
}
