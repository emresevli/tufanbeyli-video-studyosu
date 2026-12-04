import fs from "node:fs";
import path from "node:path";
import { runFfmpeg, type RunFfmpegOptions } from "@/server/services/ffmpeg";
import { getSettings } from "@/server/services/settings";

export type KenBurnsMotion = "zoom-in" | "zoom-out" | "pan-right" | "pan-left";

export function kenBurnsMotionForIndex(index: number): KenBurnsMotion {
  const motions: KenBurnsMotion[] = ["zoom-in", "pan-right", "zoom-out", "pan-left"];
  return motions[Math.max(0, index) % motions.length];
}

/** Yavas zoom/pan filtresi — slaytin kamerasi oynar. */
export function buildKenBurnsFilter(options: {
  durationSeconds: number;
  width?: number;
  height?: number;
  fps?: number;
  motion?: KenBurnsMotion;
}): string {
  const width = options.width ?? 1920;
  const height = options.height ?? 1080;
  const fps = options.fps ?? 24;
  const duration = Math.max(0.5, options.durationSeconds);
  const frames = Math.max(2, Math.round(duration * fps));
  const motion = options.motion ?? "zoom-in";
  // zoompan x/y'yi giris pikseline yuvarlar: kucuk tamponda yazilar titrer (Emre, 23.10.2026 "titrek, goz yoruyor").
  // Giris en az 4 kat (en cok 7680 genislik) buyutulur; yuvarlama hatasi cikista ceyrek pikselin altina iner.
  // 4K'da (3840) 2x tampon bellegi patlatir; orada eski 1.2x kalir. 1080p: 4x (11 sn / 19 sn segment), 1440p: 3x.
  const overscan = width > 2560 ? 1.2 : Math.min(4, 7680 / width);
  const sw = Math.round((width * overscan) / 2) * 2;
  const sh = Math.round((height * overscan) / 2) * 2;
  const scale = `scale=${sw}:${sh}:force_original_aspect_ratio=increase:flags=lanczos,crop=${sw}:${sh}`;

  // Hareket bütün süreye yayilir: eskiden kare basina sabit artis 1.12'de takilip ~7 sn sonra goruntuyu donduruyordu.
  const ZOOM = 0.06;
  let z = `1+${ZOOM}*on/${frames}`;
  let x = "iw/2-(iw/zoom/2)";
  let y = "ih/2-(ih/zoom/2)";
  if (motion === "zoom-out") {
    z = `${1 + ZOOM}-${ZOOM}*on/${frames}`;
  } else if (motion === "pan-right") {
    z = "1.06";
    x = `(iw-iw/zoom)*(on/${frames})`;
  } else if (motion === "pan-left") {
    z = "1.06";
    x = `(iw-iw/zoom)*(1-on/${frames})`;
  }

  return `${scale},zoompan=z='${z}':x='${x}':y='${y}':d=${frames}:s=${width}x${height}:fps=${fps}`;
}

/** Durağan gorseli 16:9 kareye oturtur; kamera hareketi yok. */
export function buildStillHoldFilter(options?: { width?: number; height?: number }): string {
  const width = options?.width ?? 1920;
  const height = options?.height ?? 1080;
  return `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height}`;
}

export async function renderKenBurnsSegment(options: {
  imagePath: string;
  outputPath: string;
  durationSeconds: number;
  index?: number;
  width?: number;
  height?: number;
  fps?: number;
  preset?: string;
  crf?: string;
  motionMode?: "hold" | "kenburns";
  runOpts?: RunFfmpegOptions;
}): Promise<string> {
  if (!fs.existsSync(options.imagePath)) throw new Error(`Gorsel bulunamadi: ${options.imagePath}`);
  const settings = await getSettings();
  const ffmpeg = settings.ffmpegPath || "ffmpeg";
  const duration = Math.max(0.8, options.durationSeconds);
  const width = options.width ?? 1920;
  const height = options.height ?? 1080;
  const fps = options.fps ?? 24;
  const preset = options.preset || "veryfast";
  const crf = options.crf || "20";
  const hold = options.motionMode !== "kenburns";
  const filter = hold
    ? buildStillHoldFilter({ width, height })
    : buildKenBurnsFilter({
        durationSeconds: duration,
        width,
        height,
        fps,
        motion: kenBurnsMotionForIndex(options.index ?? 0),
      });
  fs.mkdirSync(path.dirname(options.outputPath), { recursive: true });
  const timeout = Math.max(90_000, Math.round(duration * (width >= 2560 ? 12_000 : 4_000)));
  const encodeTail = [
    "-t",
    duration.toFixed(3),
    "-r",
    String(fps),
    "-an",
    "-c:v",
    "libx264",
    "-preset",
    preset,
    "-crf",
    crf,
    "-profile:v",
    "high",
    "-pix_fmt",
    "yuv420p",
  ];
  try {
    await runFfmpeg(
      ["-y", "-loop", "1", "-i", options.imagePath, "-vf", filter, ...encodeTail, options.outputPath],
      timeout,
      ffmpeg,
      options.runOpts
    );
  } catch {
    await runFfmpeg(
      [
        "-y",
        "-loop",
        "1",
        "-i",
        options.imagePath,
        "-vf",
        buildStillHoldFilter({ width, height }),
        ...encodeTail,
        options.outputPath,
      ],
      timeout,
      ffmpeg,
      options.runOpts
    );
  }
  return options.outputPath;
}

/**
 * Video karesi (yuz videosu / ara plan): 16:9'a kirpilir, sessizdir.
 * leadSeconds kadar ilk kare bekletilir (konusma o an baslar), video kisa kalirsa
 * son kare tutulur; uzunsa kare suresinde kesilir. Ken Burns segmentleriyle
 * ayni kodlama, boylece concat kopyalayarak birlesir.
 */
export function buildVideoBeatFilter(options: {
  durationSeconds: number;
  width?: number;
  height?: number;
  fps?: number;
  leadSeconds?: number;
}): string {
  const width = options.width ?? 1920;
  const height = options.height ?? 1080;
  const fps = options.fps ?? 24;
  const lead = Math.max(0, options.leadSeconds ?? 0);
  const parts = [
    `scale=${width}:${height}:force_original_aspect_ratio=increase`,
    `crop=${width}:${height}`,
    "setsar=1",
    `fps=${fps}`,
  ];
  const pad = [`stop_mode=clone`, `stop_duration=${Math.max(1, options.durationSeconds).toFixed(3)}`];
  if (lead > 0.02) pad.unshift(`start_mode=clone`, `start_duration=${lead.toFixed(3)}`);
  parts.push(`tpad=${pad.join(":")}`);
  return parts.join(",");
}

export async function renderVideoBeatSegment(options: {
  videoPath: string;
  outputPath: string;
  durationSeconds: number;
  leadSeconds?: number;
  width?: number;
  height?: number;
  fps?: number;
  preset?: string;
  crf?: string;
  fadeInSeconds?: number;
  fadeOutSeconds?: number;
  runOpts?: RunFfmpegOptions;
}): Promise<string> {
  if (!fs.existsSync(options.videoPath)) throw new Error(`Video bulunamadi: ${options.videoPath}`);
  const settings = await getSettings();
  const ffmpeg = settings.ffmpegPath || "ffmpeg";
  const duration = Math.max(0.8, options.durationSeconds);
  const width = options.width ?? 1920;
  const height = options.height ?? 1080;
  const fps = options.fps ?? 24;
  let filter = buildVideoBeatFilter({ durationSeconds: duration, width, height, fps, leadSeconds: options.leadSeconds });
  filter += brandFadeFilter(duration, options.fadeInSeconds, options.fadeOutSeconds);
  fs.mkdirSync(path.dirname(options.outputPath), { recursive: true });
  await runFfmpeg(
    [
      "-y",
      "-i",
      options.videoPath,
      "-vf",
      filter,
      "-t",
      duration.toFixed(3),
      "-r",
      String(fps),
      "-an",
      "-c:v",
      "libx264",
      "-preset",
      options.preset || "veryfast",
      "-crf",
      options.crf || "20",
      "-profile:v",
      "high",
      "-pix_fmt",
      "yuv420p",
      options.outputPath,
    ],
    Math.max(120_000, Math.round(duration * 6_000)),
    ffmpeg,
    options.runOpts
  );
  return options.outputPath;
}

function brandFadeFilter(duration: number, fadeIn?: number, fadeOut?: number): string {
  const parts: string[] = [];
  if (fadeIn && fadeIn > 0) parts.push(`fade=t=in:st=0:d=${fadeIn.toFixed(2)}`);
  if (fadeOut && fadeOut > 0) parts.push(`fade=t=out:st=${Math.max(0, duration - fadeOut).toFixed(2)}:d=${fadeOut.toFixed(2)}`);
  return parts.length ? `,${parts.join(",")}` : "";
}

/**
 * Intro / outro karti: kanal gorseli yavasca yaklasir (intro) ya da uzaklasir (outro),
 * siyahtan acilir ve siyaha kapanir. Gorsel yerine video da verilebilir.
 */
export async function renderBrandCardSegment(options: {
  sourcePath: string;
  outputPath: string;
  durationSeconds: number;
  kind: "intro" | "outro";
  width?: number;
  height?: number;
  fps?: number;
  preset?: string;
  crf?: string;
  runOpts?: RunFfmpegOptions;
}): Promise<string> {
  const duration = Math.max(1, options.durationSeconds);
  const fadeIn = options.kind === "intro" ? 1 : 1.5;
  const fadeOut = options.kind === "intro" ? 1 : 2;
  if (/\.(mp4|mov|webm|mkv|m4v)$/i.test(options.sourcePath)) {
    return renderVideoBeatSegment({
      videoPath: options.sourcePath,
      outputPath: options.outputPath,
      durationSeconds: duration,
      width: options.width,
      height: options.height,
      fps: options.fps,
      preset: options.preset,
      crf: options.crf,
      fadeInSeconds: fadeIn,
      fadeOutSeconds: fadeOut,
      runOpts: options.runOpts,
    });
  }
  if (!fs.existsSync(options.sourcePath)) throw new Error(`Gorsel bulunamadi: ${options.sourcePath}`);
  const settings = await getSettings();
  const ffmpeg = settings.ffmpegPath || "ffmpeg";
  const width = options.width ?? 1920;
  const height = options.height ?? 1080;
  const fps = options.fps ?? 24;
  const frames = Math.max(2, Math.round(duration * fps));
  // Croesus kurgusu: intro 1.00→1.04 yaklasir, outro 1.03→1.00 uzaklasir.
  const z = options.kind === "intro" ? `1+0.04*on/${frames}` : `1.03-0.03*on/${frames}`;
  const sw = Math.round((width * 1.5) / 2) * 2;
  const sh = Math.round((height * 1.5) / 2) * 2;
  const filter =
    `scale=${sw}:${sh}:force_original_aspect_ratio=increase,crop=${sw}:${sh},` +
    `zoompan=z='${z}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=${width}x${height}:fps=${fps},setsar=1` +
    brandFadeFilter(duration, fadeIn, fadeOut);
  fs.mkdirSync(path.dirname(options.outputPath), { recursive: true });
  await runFfmpeg(
    [
      "-y",
      "-loop",
      "1",
      "-i",
      options.sourcePath,
      "-vf",
      filter,
      "-t",
      duration.toFixed(3),
      "-r",
      String(fps),
      "-an",
      "-c:v",
      "libx264",
      "-preset",
      options.preset || "veryfast",
      "-crf",
      options.crf || "20",
      "-profile:v",
      "high",
      "-pix_fmt",
      "yuv420p",
      options.outputPath,
    ],
    Math.max(120_000, Math.round(duration * 8_000)),
    ffmpeg,
    options.runOpts
  );
  return options.outputPath;
}
