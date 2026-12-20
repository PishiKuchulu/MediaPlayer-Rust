export interface MediaItem {
  path: string;
  title: string;
  fileName: string;
  mediaType: "audio" | "video";
  extension: string;
  sizeBytes: number;
  folderName: string;
  artist?: string | null;
  album?: string | null;
  albumArtist?: string | null;
  genre?: string | null;
  year?: number | null;
  trackNumber?: number | null;
  durationSecs?: number | null;
  bitrateKbps?: number | null;
  sampleRateHz?: number | null;
  channels?: number | null;
  hasArtwork?: boolean;
  isNetworkStream?: boolean;
}

export interface ScanResult {
  items: MediaItem[];
  skippedErrors: number;
  truncatedDepth: boolean;
}

export interface DefaultFolders {
  music: string | null;
  videos: string | null;
}

export interface Playlist {
  id: string;
  name: string;
  items: MediaItem[];
  createdAt: number;
}

export type ViewId =
  | "home"
  | "music"
  | "videos"
  | "queue"
  | "playlists"
  | "favorites"
  | "player"
  | "settings";

export type MusicTab = "songs" | "albums" | "artists";
export type VideoLayout = "grid" | "list";
export type RepeatMode = "off" | "all" | "one";
export type VisualizerMode = "bars" | "waveform" | "off";
export type AspectMode = "fit" | "fill" | "original" | "16:9" | "4:3";

export interface VideoEnhancements {
  brightness: number; // 50..150 (100 default)
  contrast: number;   // 50..150 (100 default)
  saturation: number; // 0..200 (100 default)
  hue: number;        // -180..180 (0 default)
  aspect: AspectMode;
  rotation: number;   // 0 | 90 | 180 | 270
  flipH: boolean;
  flipV: boolean;
}

export interface EqualizerSettings {
  enabled: boolean;
  preset: string;
  bands: number[]; // 10 bands in dB (-12..+12)
  balance: number; // -1..+1
  visualizer: VisualizerMode;
}

export interface SubtitleSettings {
  size: "small" | "medium" | "large" | "xlarge";
  color: string;
  bgOpacity: number; // 0..1
  fontFamily: string;
  bold: boolean;
  encoding: "auto" | "utf-8" | "windows-1256" | "windows-1252" | "utf-16le";
  delayMs: number; // -5000..5000
  autoLoad: boolean;
}

export interface AppSettings {
  theme: "dark" | "light";
  volume: number;
  muted: boolean;
  playbackRate: number;
  shuffle: boolean;
  repeat: RepeatMode;
  resumePlayback: boolean;
  skipBackSec: number;
  skipFwdSec: number;
  videoLayout: VideoLayout;
  musicSort: "title" | "artist" | "album" | "year" | "duration";
  videoSort: "title" | "size" | "format" | "folder";
  tuning432Hz: boolean;
  subtitles: SubtitleSettings;
  equalizer: EqualizerSettings;
  video: VideoEnhancements;
}

export const PITCH_432_RATIO = 432 / 440; // ~0.98181818 (-31.77 cents)

export const EQ_FREQUENCIES = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];

export const EQ_PRESETS: Record<string, number[]> = {
  Flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  Rock: [4, 3, 2, 0, -1, 0, 2, 3, 4, 4],
  Pop: [-1, 1, 3, 4, 3, 1, -1, -1, 1, 2],
  Classical: [4, 3, 2, 1, -1, -1, 0, 2, 3, 4],
  Jazz: [3, 2, 1, 2, -1, -1, 0, 1, 2, 3],
  Dance: [5, 4, 2, 0, 0, -2, -2, 0, 3, 4],
  "Hip-Hop": [5, 5, 3, 1, -1, -1, 1, 0, 2, 3],
  Electronic: [4, 4, 1, 0, -2, 1, 2, 3, 4, 5],
  "Bass Boost": [6, 5, 4, 2, 0, 0, 0, 0, 0, 0],
  "Treble Boost": [0, 0, 0, 0, 0, 1, 3, 4, 5, 6],
  Vocal: [-2, -2, -1, 1, 4, 5, 4, 2, 0, -1],
};

export const DEFAULT_VIDEO_ENHANCEMENTS: VideoEnhancements = {
  brightness: 100,
  contrast: 100,
  saturation: 100,
  hue: 0,
  aspect: "fit",
  rotation: 0,
  flipH: false,
  flipV: false,
};

export const DEFAULT_SETTINGS: AppSettings = {
  theme: "dark",
  volume: 0.85,
  muted: false,
  playbackRate: 1,
  shuffle: false,
  repeat: "off",
  resumePlayback: true,
  skipBackSec: 10,
  skipFwdSec: 30,
  videoLayout: "grid",
  musicSort: "title",
  videoSort: "title",
  tuning432Hz: false,
  subtitles: {
    size: "medium",
    color: "#ffffff",
    bgOpacity: 0.78,
    fontFamily: '"Segoe UI Variable", "Segoe UI", Tahoma, sans-serif',
    bold: false,
    encoding: "auto",
    delayMs: 0,
    autoLoad: true,
  },
  equalizer: {
    enabled: false,
    preset: "Flat",
    bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    balance: 0,
    visualizer: "bars",
  },
  video: { ...DEFAULT_VIDEO_ENHANCEMENTS },
};

export const MEDIA_EXTENSIONS = [
  "mp4", "m4v", "webm", "mkv", "mov", "avi", "wmv", "ogv", "3gp", "ts",
  "mp3", "wav", "flac", "ogg", "m4a", "aac", "opus", "wma", "weba", "aiff", "aif",
];

export const SUB_EXTENSIONS = ["srt", "vtt", "ass", "ssa"];
export const PLAYLIST_EXTENSIONS = ["m3u", "m3u8", "pls", "xspf"];
