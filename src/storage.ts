import {
  AppSettings,
  DEFAULT_SETTINGS,
  DEFAULT_VIDEO_ENHANCEMENTS,
  MediaItem,
  Playlist,
} from "./types";

const KEYS = {
  settings: "wmp.v2.settings",
  recent: "wmp.v2.recent",
  favorites: "wmp.v2.favorites",
  playlists: "wmp.v2.playlists",
  resume: "wmp.v2.resume",
  musicFolders: "wmp.v2.musicFolders",
  videoFolders: "wmp.v2.videoFolders",
  queue: "wmp.v2.queue",
};

function isSafeString(v: unknown, maxLen = 4096): v is string {
  return typeof v === "string" && v.length <= maxLen;
}

export function sanitizeMediaItem(raw: unknown): MediaItem | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (!isSafeString(o.path) || !o.path.trim()) return null;
  if (!isSafeString(o.title)) return null;
  const mediaType = o.mediaType === "video" ? "video" : o.mediaType === "audio" ? "audio" : null;
  if (!mediaType) return null;

  // Enforce strict alphanumeric extension (prevents AUD-006 injection via localStorage)
  const rawExt = isSafeString(o.extension, 16) ? o.extension : "";
  const cleanExt = rawExt.replace(/[^a-zA-Z0-9]/g, "").toLowerCase() || "media";

  return {
    path: o.path,
    title: o.title,
    fileName: isSafeString(o.fileName) ? o.fileName : o.title,
    mediaType,
    extension: cleanExt,
    sizeBytes: typeof o.sizeBytes === "number" && Number.isFinite(o.sizeBytes) && o.sizeBytes >= 0 ? o.sizeBytes : 0,
    folderName: isSafeString(o.folderName) ? o.folderName : "Unknown Folder",
    artist: isSafeString(o.artist) ? o.artist : null,
    album: isSafeString(o.album) ? o.album : null,
    albumArtist: isSafeString(o.albumArtist) ? o.albumArtist : null,
    genre: isSafeString(o.genre) ? o.genre : null,
    year: typeof o.year === "number" && Number.isFinite(o.year) ? o.year : null,
    trackNumber: typeof o.trackNumber === "number" && Number.isFinite(o.trackNumber) ? o.trackNumber : null,
    durationSecs: typeof o.durationSecs === "number" && Number.isFinite(o.durationSecs) ? o.durationSecs : null,
    bitrateKbps: typeof o.bitrateKbps === "number" && Number.isFinite(o.bitrateKbps) ? o.bitrateKbps : null,
    sampleRateHz: typeof o.sampleRateHz === "number" && Number.isFinite(o.sampleRateHz) ? o.sampleRateHz : null,
    channels: typeof o.channels === "number" && Number.isFinite(o.channels) ? o.channels : null,
    hasArtwork: Boolean(o.hasArtwork),
    isNetworkStream: Boolean(o.isNetworkStream),
  };
}

function loadJson(key: string): unknown {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function saveJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota errors
  }
}

export function loadSettings(): AppSettings {
  const raw = loadJson(KEYS.settings);
  if (!raw || typeof raw !== "object") return structuredClone(DEFAULT_SETTINGS);
  const o = raw as Record<string, unknown>;
  const sub = (o.subtitles && typeof o.subtitles === "object" ? o.subtitles : {}) as Record<string, unknown>;
  const eq = (o.equalizer && typeof o.equalizer === "object" ? o.equalizer : {}) as Record<string, unknown>;
  const vid = (o.video && typeof o.video === "object" ? o.video : {}) as Record<string, unknown>;

  const bands =
    Array.isArray(eq.bands) && eq.bands.length === 10 && eq.bands.every((n) => typeof n === "number" && Number.isFinite(n))
      ? eq.bands.map((n) => Math.max(-12, Math.min(12, n)))
      : [...DEFAULT_SETTINGS.equalizer.bands];

  return {
    theme: o.theme === "light" ? "light" : "dark",
    volume: typeof o.volume === "number" && Number.isFinite(o.volume) ? Math.max(0, Math.min(1, o.volume)) : 0.85,
    muted: Boolean(o.muted),
    playbackRate:
      typeof o.playbackRate === "number" && Number.isFinite(o.playbackRate)
        ? Math.max(0.25, Math.min(4, o.playbackRate))
        : 1,
    shuffle: Boolean(o.shuffle),
    repeat: o.repeat === "all" || o.repeat === "one" ? o.repeat : "off",
    resumePlayback: o.resumePlayback !== false,
    skipBackSec: typeof o.skipBackSec === "number" && o.skipBackSec >= 1 && o.skipBackSec <= 120 ? o.skipBackSec : 10,
    skipFwdSec: typeof o.skipFwdSec === "number" && o.skipFwdSec >= 1 && o.skipFwdSec <= 120 ? o.skipFwdSec : 30,
    videoLayout: o.videoLayout === "list" ? "list" : "grid",
    musicSort:
      o.musicSort === "artist" || o.musicSort === "album" || o.musicSort === "year" || o.musicSort === "duration"
        ? o.musicSort
        : "title",
    videoSort:
      o.videoSort === "size" || o.videoSort === "format" || o.videoSort === "folder" ? o.videoSort : "title",
    tuning432Hz: Boolean(o.tuning432Hz),
    subtitles: {
      size:
        sub.size === "small" || sub.size === "large" || sub.size === "xlarge" ? sub.size : "medium",
      color: isSafeString(sub.color, 32) && /^#[0-9a-fA-F]{6}$/.test(sub.color) ? sub.color : "#ffffff",
      bgOpacity:
        typeof sub.bgOpacity === "number" && Number.isFinite(sub.bgOpacity)
          ? Math.max(0, Math.min(1, sub.bgOpacity))
          : 0.78,
      fontFamily: isSafeString(sub.fontFamily, 128) ? sub.fontFamily : DEFAULT_SETTINGS.subtitles.fontFamily,
      bold: Boolean(sub.bold),
      encoding:
        sub.encoding === "utf-8" ||
        sub.encoding === "windows-1256" ||
        sub.encoding === "windows-1252" ||
        sub.encoding === "utf-16le"
          ? sub.encoding
          : "auto",
      delayMs:
        typeof sub.delayMs === "number" && Number.isFinite(sub.delayMs)
          ? Math.max(-5000, Math.min(5000, Math.round(sub.delayMs)))
          : 0,
      autoLoad: sub.autoLoad !== false,
    },
    equalizer: {
      enabled: Boolean(eq.enabled),
      preset: isSafeString(eq.preset, 48) ? eq.preset : "Flat",
      bands,
      balance:
        typeof eq.balance === "number" && Number.isFinite(eq.balance)
          ? Math.max(-1, Math.min(1, eq.balance))
          : 0,
      visualizer:
        eq.visualizer === "waveform" || eq.visualizer === "off" ? eq.visualizer : "bars",
    },
    video: {
      brightness:
        typeof vid.brightness === "number" ? Math.max(50, Math.min(150, vid.brightness)) : DEFAULT_VIDEO_ENHANCEMENTS.brightness,
      contrast:
        typeof vid.contrast === "number" ? Math.max(50, Math.min(150, vid.contrast)) : DEFAULT_VIDEO_ENHANCEMENTS.contrast,
      saturation:
        typeof vid.saturation === "number" ? Math.max(0, Math.min(200, vid.saturation)) : DEFAULT_VIDEO_ENHANCEMENTS.saturation,
      hue: typeof vid.hue === "number" ? Math.max(-180, Math.min(180, vid.hue)) : 0,
      aspect:
        vid.aspect === "fill" || vid.aspect === "original" || vid.aspect === "16:9" || vid.aspect === "4:3"
          ? vid.aspect
          : "fit",
      rotation: vid.rotation === 90 || vid.rotation === 180 || vid.rotation === 270 ? vid.rotation : 0,
      flipH: Boolean(vid.flipH),
      flipV: Boolean(vid.flipV),
    },
  };
}

export function saveSettings(settings: AppSettings): void {
  saveJson(KEYS.settings, settings);
}

export function loadMediaList(key: "recent" | "favorites" | "queue"): MediaItem[] {
  const raw = loadJson(KEYS[key]);
  if (!Array.isArray(raw)) return [];
  return raw.map(sanitizeMediaItem).filter((x): x is MediaItem => x !== null);
}

export function saveMediaList(key: "recent" | "favorites" | "queue", items: MediaItem[]): void {
  const limit = key === "recent" ? 30 : 500;
  saveJson(KEYS[key], items.slice(0, limit));
}

export function loadPlaylists(): Playlist[] {
  const raw = loadJson(KEYS.playlists);
  if (!Array.isArray(raw)) return [];
  const out: Playlist[] = [];
  for (const p of raw) {
    if (!p || typeof p !== "object") continue;
    const o = p as Record<string, unknown>;
    if (!isSafeString(o.id, 64) || !isSafeString(o.name, 128)) continue;
    const items = Array.isArray(o.items)
      ? o.items.map(sanitizeMediaItem).filter((x): x is MediaItem => x !== null)
      : [];
    out.push({
      id: o.id,
      name: o.name,
      items,
      createdAt: typeof o.createdAt === "number" ? o.createdAt : Date.now(),
    });
  }
  return out;
}

export function savePlaylists(playlists: Playlist[]): void {
  saveJson(KEYS.playlists, playlists);
}

export function loadFolders(key: "musicFolders" | "videoFolders"): string[] {
  const raw = loadJson(KEYS[key]);
  if (!Array.isArray(raw)) return [];
  return raw.filter((x): x is string => isSafeString(x) && x.trim().length > 0);
}

export function saveFolders(key: "musicFolders" | "videoFolders", folders: string[]): void {
  saveJson(KEYS[key], Array.from(new Set(folders)));
}

export function loadResumeMap(): Record<string, number> {
  const raw = loadJson(KEYS.resume);
  if (!raw || typeof raw !== "object") return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (isSafeString(k) && typeof v === "number" && Number.isFinite(v) && v > 0) {
      out[k] = v;
    }
  }
  return out;
}

export function saveResumePosition(path: string, seconds: number, duration: number): void {
  const map = loadResumeMap();
  if (!Number.isFinite(seconds) || seconds < 5 || (duration > 0 && seconds > duration - 5)) {
    delete map[path];
  } else {
    map[path] = Math.floor(seconds);
  }
  // Cap resume history at 200 entries
  const keys = Object.keys(map);
  if (keys.length > 200) {
    delete map[keys[0]];
  }
  saveJson(KEYS.resume, map);
}
