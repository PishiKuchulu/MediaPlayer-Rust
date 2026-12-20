import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow, LogicalSize } from "@tauri-apps/api/window";
import { open, save } from "@tauri-apps/plugin-dialog";
import { AudioEngine } from "./audioEngine";
import { hideContextMenu, showContextMenu, ContextMenuItem } from "./contextMenu";
import {
  loadFolders,
  loadMediaList,
  loadPlaylists,
  loadResumeMap,
  loadSettings,
  saveFolders,
  saveMediaList,
  savePlaylists,
  saveResumePosition,
  saveSettings,
} from "./storage";
import {
  AppSettings,
  AspectMode,
  DEFAULT_VIDEO_ENHANCEMENTS,
  DefaultFolders,
  EQ_FREQUENCIES,
  EQ_PRESETS,
  MEDIA_EXTENSIONS,
  MediaItem,
  MusicTab,
  PITCH_432_RATIO,
  PLAYLIST_EXTENSIONS,
  Playlist,
  RepeatMode,
  SUB_EXTENSIONS,
  ScanResult,
  ViewId,
} from "./types";

const appWindow = getCurrentWindow();
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// Core App State
const settings: AppSettings = loadSettings();
const state = {
  view: "home" as ViewId,
  prevView: "home" as ViewId,
  musicTab: "songs" as MusicTab,
  musicDetail: null as { kind: "album" | "artist"; name: string; items: MediaItem[] } | null,
  activePlaylistId: null as string | null,
  queue: loadMediaList("queue"),
  currentIndex: -1,
  shuffleHistory: [] as number[],
  recent: loadMediaList("recent"),
  favorites: loadMediaList("favorites"),
  playlists: loadPlaylists(),
  musicFolders: loadFolders("musicFolders"),
  videoFolders: loadFolders("videoFolders"),
  musicLibrary: [] as MediaItem[],
  videoLibrary: [] as MediaItem[],
  resumeMap: loadResumeMap(),
  searchQuery: "",
  alwaysOnTop: false,
  miniMode: false,
  savedWindowSize: { width: 1200, height: 760 },
  activeSubPath: null as string | null,
  activeSubBlobUrl: null as string | null,
  activeSubName: null as string | null,
  subtitlesEnabled: true,
  isSeeking: false,
  playSeq: 0,
  abStart: null as number | null,
  abEnd: null as number | null,
  sleepEndTime: null as number | null,
  sleepInterval: null as number | null,
  propsTarget: null as MediaItem | null,
};

const artworkCache = new Map<string, string | null>();

// DOM References
const appShell = $("app");
const videoEl = $<HTMLVideoElement>("media-video");
const audioStage = $("audio-stage");
const audioDisc = $("audio-disc");
const stageArtwork = $<HTMLImageElement>("stage-artwork");
const stageDefaultDisc = $("stage-default-disc");
const stageEmpty = $("stage-empty");
const stageTitle = $("stage-title");
const stageArtist = $("stage-artist");
const stageMeta = $("stage-meta");
const osdToast = $("osd-toast");
const scanStatus = $("scan-status");
const sidebar = $("sidebar");
const searchInput = $<HTMLInputElement>("search-input");
const btnBack = $("btn-back");
const queueBadge = $("queue-badge");
const playlistsBadge = $("playlists-badge");

const seekSlider = $<HTMLInputElement>("seek-slider");
const timeCurrent = $("time-current");
const timeDuration = $("time-duration");
const volumeSlider = $<HTMLInputElement>("volume-slider");

const miniTitle = $("mini-title");
const miniSubtitle = $("mini-subtitle");
const miniArtwork = $<HTMLImageElement>("mini-artwork");
const miniDefaultIcon = $("mini-default-icon");
const iconPlay = $("icon-play");
const iconPause = $("icon-pause");
const iconVol = $("icon-vol");
const iconMuted = $("icon-muted");
const iconMax = $("icon-max");
const iconRestore = $("icon-restore");
const btnShuffle = $("btn-shuffle");
const btnRepeat = $("btn-repeat");
const repeatOneBadge = $("repeat-one-badge");
const btnSpeed = $("btn-speed");
const btnSubtitles = $("btn-subtitles");
const btnMore = $("btn-more");
const flyoutSpeed = $("flyout-speed");
const flyoutSubtitles = $("flyout-subtitles");
const flyoutMore = $("flyout-more");
const subStatus = $("sub-status");
const btnSubToggle = $<HTMLButtonElement>("btn-sub-toggle");
const subDelayLabel = $("sub-delay-label");
const hz432Badge = $("hz432-badge");
const abBadge = $("ab-badge");
const sleepBadge = $("sleep-badge");
const modalBackdrop = $("modal-backdrop");

const audioEngine = new AudioEngine(
  videoEl,
  $<HTMLCanvasElement>("visualizer-canvas"),
  settings.equalizer
);

// ============================================================================
// Formatting & UI Helpers
// ============================================================================

let osdTimer: number | null = null;
function showOsd(message: string) {
  osdToast.textContent = message;
  osdToast.classList.remove("hidden");
  if (osdTimer) window.clearTimeout(osdTimer);
  osdTimer = window.setTimeout(() => osdToast.classList.add("hidden"), 2000);
}

function formatTime(sec: number | null | undefined): string {
  if (sec == null || !Number.isFinite(sec) || sec < 0) return "0:00";
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
    : `${m}:${String(s).padStart(2, "0")}`;
}

function formatSize(bytes: number): string {
  if (bytes <= 0) return "Stream";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function updateSliderFill(slider: HTMLInputElement) {
  const min = Number(slider.min) || 0;
  const max = Number(slider.max) || 100;
  const val = Number(slider.value) || 0;
  const pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
  slider.style.setProperty("--progress", `${pct}%`);
}

function makeKeyboardClickable(el: HTMLElement, onActivate: () => void) {
  el.tabIndex = 0;
  el.setAttribute("role", "button");
  el.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onActivate();
    }
  });
}

function isFavorite(path: string): boolean {
  return state.favorites.some((f) => f.path === path);
}

function toggleFavorite(item: MediaItem) {
  if (isFavorite(item.path)) {
    state.favorites = state.favorites.filter((f) => f.path !== item.path);
    showOsd(`Removed from Favorites: ${item.title}`);
  } else {
    state.favorites = [item, ...state.favorites];
    showOsd(`Added to Favorites: ${item.title}`);
  }
  saveMediaList("favorites", state.favorites);
  renderAllViews();
}

async function fetchArtwork(path: string): Promise<string | null> {
  if (artworkCache.has(path)) return artworkCache.get(path) ?? null;
  try {
    const uri = await invoke<string | null>("get_media_artwork", { path });
    if (artworkCache.size > 150) {
      const first = artworkCache.keys().next().value;
      if (first) artworkCache.delete(first);
    }
    artworkCache.set(path, uri);
    return uri;
  } catch {
    artworkCache.set(path, null);
    return null;
  }
}

// ============================================================================
// Navigation, Theme, Subtitles, Video FX
// ============================================================================

function switchView(view: ViewId) {
  if (state.view !== view) {
    state.prevView = state.view;
    state.view = view;
  }
  document.querySelectorAll<HTMLElement>(".view").forEach((el) => {
    el.classList.toggle("active", el.id === `view-${view}`);
  });
  document.querySelectorAll<HTMLElement>(".nav-item").forEach((el) => {
    el.classList.toggle("active", el.dataset.view === view);
  });
  btnBack.classList.toggle("hidden", view !== "player");

  // Manage visualizer RAF power lifecycle (Resolves AUD-010)
  if (view === "player" && !videoEl.paused && !audioStage.classList.contains("hidden")) {
    audioEngine.startVisualizer();
  } else {
    audioEngine.stopVisualizer();
  }
}

async function applyTheme(theme: "dark" | "light", persist = true) {
  settings.theme = theme;
  document.documentElement.setAttribute("data-theme", theme);
  $<HTMLSelectElement>("setting-theme").value = theme;
  if (persist) saveSettings(settings);
  try {
    const micaActive = await invoke<boolean>("apply_window_theme", { dark: theme === "dark" });
    document.documentElement.setAttribute("data-mica", micaActive ? "true" : "false");
  } catch {
    document.documentElement.setAttribute("data-mica", "false");
  }
}

function applySubtitleAppearance() {
  const sizeMap: Record<string, string> = {
    small: "16px",
    medium: "22px",
    large: "28px",
    xlarge: "34px",
  };
  const root = document.documentElement.style;
  root.setProperty("--sub-font-size", sizeMap[settings.subtitles.size] || "22px");
  root.setProperty("--sub-color", settings.subtitles.color);
  root.setProperty("--sub-bg", `rgba(12, 12, 12, ${settings.subtitles.bgOpacity})`);
  root.setProperty("--sub-font", settings.subtitles.fontFamily);
  root.setProperty("--sub-weight", settings.subtitles.bold ? "700" : "500");
  subDelayLabel.textContent = `${(settings.subtitles.delayMs / 1000).toFixed(1)}s`;
}

function applyVideoEnhancements() {
  const v = settings.video;
  videoEl.style.filter = `brightness(${v.brightness}%) contrast(${v.contrast}%) saturate(${v.saturation}%) hue-rotate(${v.hue}deg)`;
  const sx = v.flipH ? -1 : 1;
  const sy = v.flipV ? -1 : 1;
  videoEl.style.transform = `rotate(${v.rotation}deg) scale(${sx}, ${sy})`;

  if (v.aspect === "fill") {
    videoEl.style.objectFit = "cover";
    videoEl.style.aspectRatio = "";
  } else if (v.aspect === "original") {
    videoEl.style.objectFit = "none";
    videoEl.style.aspectRatio = "";
  } else if (v.aspect === "16:9") {
    videoEl.style.objectFit = "fill";
    videoEl.style.aspectRatio = "16 / 9";
  } else if (v.aspect === "4:3") {
    videoEl.style.objectFit = "fill";
    videoEl.style.aspectRatio = "4 / 3";
  } else {
    videoEl.style.objectFit = "contain";
    videoEl.style.aspectRatio = "";
  }
}

function clearSubtitleTracks() {
  videoEl.querySelectorAll("track").forEach((t) => t.remove());
  if (state.activeSubBlobUrl) {
    URL.revokeObjectURL(state.activeSubBlobUrl);
    state.activeSubBlobUrl = null;
  }
  state.activeSubPath = null;
  state.activeSubName = null;
  updateSubtitleUI();
}

function updateSubtitleUI() {
  if (!state.activeSubName) {
    subStatus.textContent = "No subtitle loaded";
    btnSubToggle.textContent = "Subtitles off";
    btnSubToggle.disabled = true;
    btnSubtitles.classList.remove("active");
    return;
  }
  subStatus.textContent = state.activeSubName;
  btnSubToggle.disabled = false;
  btnSubToggle.textContent = state.subtitlesEnabled ? "Turn off subtitles" : "Turn on subtitles";
  btnSubtitles.classList.toggle("active", state.subtitlesEnabled);

  for (let i = 0; i < videoEl.textTracks.length; i++) {
    videoEl.textTracks[i].mode = state.subtitlesEnabled ? "showing" : "hidden";
  }
}

async function loadSubtitleFile(path: string, expectedSeq?: number) {
  try {
    const vttText = await invoke<string>("load_subtitle_as_vtt", {
      path,
      encoding: settings.subtitles.encoding,
      delayMs: settings.subtitles.delayMs,
    });
    if (expectedSeq !== undefined && expectedSeq !== state.playSeq) return;

    clearSubtitleTracks();
    const blob = new Blob([vttText], { type: "text/vtt;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    state.activeSubPath = path;
    state.activeSubBlobUrl = url;
    state.activeSubName = path.split(/[/\\]/).pop() || "Subtitle";
    state.subtitlesEnabled = true;

    const track = document.createElement("track");
    track.kind = "subtitles";
    track.label = state.activeSubName;
    track.src = url;
    track.default = true;
    videoEl.appendChild(track);
    track.track.mode = "showing";
    updateSubtitleUI();
    showOsd(`Subtitle: ${state.activeSubName}`);
  } catch (err) {
    showOsd(`Subtitle error: ${String(err)}`);
  }
}

async function reloadCurrentSubtitle() {
  if (state.activeSubPath) {
    await loadSubtitleFile(state.activeSubPath, state.playSeq);
  }
}

// ============================================================================
// Playback Engine (Race-Free, Clean Stop, SMTC MediaSession, Resume, A-B)
// ============================================================================

function clearAbRepeat() {
  state.abStart = null;
  state.abEnd = null;
  abBadge.classList.add("hidden");
  $("btn-ab-cycle").textContent = "A-B Repeat: Set A";
}

function cycleAbRepeat() {
  if (!videoEl.src) return;
  if (state.abStart === null) {
    state.abStart = videoEl.currentTime;
    abBadge.textContent = `A: ${formatTime(state.abStart)} — Set B`;
    abBadge.classList.remove("hidden");
    $("btn-ab-cycle").textContent = "A-B Repeat: Set B";
    showOsd(`A-B Repeat start: ${formatTime(state.abStart)}`);
  } else if (state.abEnd === null) {
    if (videoEl.currentTime <= state.abStart + 0.5) {
      showOsd("Point B must be after Point A");
      return;
    }
    state.abEnd = videoEl.currentTime;
    abBadge.textContent = `A-B: ${formatTime(state.abStart)} → ${formatTime(state.abEnd)}`;
    $("btn-ab-cycle").textContent = "A-B Repeat: Clear";
    showOsd(`A-B Loop: ${formatTime(state.abStart)} → ${formatTime(state.abEnd)}`);
  } else {
    clearAbRepeat();
    showOsd("A-B Repeat cleared");
  }
}

/** Cleanly stops playback & resets all player UI (Resolves AUD-004). */
function stopPlayback() {
  state.playSeq++;
  audioEngine.stopVisualizer();
  videoEl.pause();
  videoEl.removeAttribute("src");
  videoEl.load();
  clearSubtitleTracks();
  clearAbRepeat();

  state.currentIndex = -1;
  stageEmpty.classList.remove("hidden");
  audioStage.classList.add("hidden");
  audioDisc.classList.remove("spinning", "has-art");
  stageArtwork.classList.add("hidden");
  stageDefaultDisc.classList.remove("hidden");
  stageTitle.textContent = "No media loaded";
  stageArtist.textContent = "";
  stageMeta.textContent = "Open an audio or video file to start playing";

  miniTitle.textContent = "Not playing";
  miniSubtitle.textContent = "Open a file to play";
  miniArtwork.classList.add("hidden");
  miniDefaultIcon.classList.remove("hidden");
  updateMiniPlayerUI(null, null);

  timeCurrent.textContent = "0:00";
  timeDuration.textContent = "0:00";
  seekSlider.value = "0";
  updateSliderFill(seekSlider);
  iconPlay.classList.remove("hidden");
  iconPause.classList.add("hidden");
}

function updateMiniPlayerUI(item: MediaItem | null, artUri: string | null) {
  $("mini-p-title").textContent = item ? item.title : "Not playing";
  $("mini-p-artist").textContent = item
    ? item.artist || item.folderName
    : "Open a file to play";
  const artHost = $("mini-p-art");
  artHost.innerHTML = "";
  if (artUri) {
    const img = document.createElement("img");
    img.src = artUri;
    img.alt = "";
    artHost.appendChild(img);
  } else {
    artHost.textContent = item?.mediaType === "video" ? "🎬" : "♪";
  }
}

function updateMediaSession(item: MediaItem, artUri: string | null) {
  if (!("mediaSession" in navigator)) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: item.title,
      artist: item.artist || item.folderName,
      album: item.album || "",
      artwork: artUri ? [{ src: artUri }] : [],
    });
  } catch {
    // Ignore unsupported MediaSession implementations
  }
}

async function playItemAt(index: number, pushHistory = true) {
  if (index < 0 || index >= state.queue.length) return;
  if (pushHistory && state.currentIndex >= 0 && state.currentIndex !== index) {
    state.shuffleHistory.push(state.currentIndex);
    if (state.shuffleHistory.length > 50) state.shuffleHistory.shift();
  }

  const mySeq = ++state.playSeq;
  state.currentIndex = index;
  const item = state.queue[index];

  clearSubtitleTracks();
  clearAbRepeat();

  // Immediately reset timeline before metadata arrives (Resolves AUD-005)
  timeCurrent.textContent = "0:00";
  timeDuration.textContent = formatTime(item.durationSecs);
  seekSlider.value = "0";
  updateSliderFill(seekSlider);

  // Ensure dynamic asset protocol authorization for local files (Resolves AUD-001)
  if (!item.isNetworkStream) {
    try {
      await invoke("authorize_media_paths", { paths: [item.path] });
    } catch {
      // Proceed to attempt playback
    }
    if (mySeq !== state.playSeq) return;
  }

  // Configure CORS cleanly: local Tauri asset:// sends ACAO:* so crossorigin="anonymous"
  // enables Web Audio EQ/visualizer without W3C cross-origin silencing (Resolves AUD-016).
  // For remote HTTP streams, omit crossorigin unless needed so CORS-less servers still play.
  if (item.isNetworkStream) {
    videoEl.removeAttribute("crossorigin");
  } else {
    videoEl.setAttribute("crossorigin", "anonymous");
  }

  const src = item.isNetworkStream ? item.path : convertFileSrc(item.path);
  videoEl.src = src;
  applyPlaybackRateAndPitch();
  videoEl.volume = settings.volume;
  videoEl.muted = settings.muted;

  // Resume playback position if saved
  const resumeAt = settings.resumePlayback ? state.resumeMap[item.path] : undefined;
  if (resumeAt && resumeAt > 5) {
    const onMeta = () => {
      videoEl.removeEventListener("loadedmetadata", onMeta);
      if (mySeq === state.playSeq && videoEl.duration > resumeAt + 5) {
        videoEl.currentTime = resumeAt;
        showOsd(`Resumed at ${formatTime(resumeAt)}`);
      }
    };
    videoEl.addEventListener("loadedmetadata", onMeta);
  }

  // Stage visuals
  stageEmpty.classList.add("hidden");
  const subtitleLine = item.artist
    ? `${item.artist}${item.album ? ` • ${item.album}` : ""}`
    : `${item.folderName} • ${item.extension.toUpperCase()}`;

  if (item.mediaType === "audio") {
    audioStage.classList.remove("hidden");
    stageTitle.textContent = item.title;
    stageArtist.textContent = item.artist || "";
    stageMeta.textContent = `${item.album ? `${item.album} • ` : ""}${item.extension.toUpperCase()} • ${formatSize(item.sizeBytes)}`;
  } else {
    audioStage.classList.add("hidden");
    audioEngine.stopVisualizer();
  }

  miniTitle.textContent = item.title;
  miniSubtitle.textContent = subtitleLine;
  updateMiniPlayerUI(item, null);

  pushRecent(item);
  saveMediaList("queue", state.queue);
  renderQueue();
  renderMusicView();
  switchView("player");

  // Connect Web Audio EQ/Visualizer lazily for local CORS-safe media when EQ or audio visualizer is active
  if (
    !item.isNetworkStream &&
    (settings.equalizer.enabled ||
      (item.mediaType === "audio" && settings.equalizer.visualizer !== "off"))
  ) {
    audioEngine.ensureConnected();
  }

  try {
    await videoEl.play();
  } catch (err) {
    // Ignore AbortError caused by rapid track switching (Resolves AUD-005)
    if (mySeq !== state.playSeq) return;
    const errName = err instanceof Error ? err.name : "";
    if (errName !== "AbortError") {
      showOsd(`Playback error: codec or file unsupported (${item.extension.toUpperCase()})`);
    }
  }

  if (mySeq !== state.playSeq) return;

  // Load album art asynchronously for audio
  let artUri: string | null = null;
  if (!item.isNetworkStream && (item.mediaType === "audio" || item.hasArtwork)) {
    artUri = await fetchArtwork(item.path);
    if (mySeq !== state.playSeq) return;
    if (artUri) {
      stageArtwork.src = artUri;
      stageArtwork.classList.remove("hidden");
      stageDefaultDisc.classList.add("hidden");
      audioDisc.classList.add("has-art");
      miniArtwork.src = artUri;
      miniArtwork.classList.remove("hidden");
      miniDefaultIcon.classList.add("hidden");
      updateMiniPlayerUI(item, artUri);
    } else {
      stageArtwork.classList.add("hidden");
      stageDefaultDisc.classList.remove("hidden");
      audioDisc.classList.remove("has-art");
      miniArtwork.classList.add("hidden");
      miniDefaultIcon.classList.remove("hidden");
    }
  }
  updateMediaSession(item, artUri);

  // Auto-load matching subtitle for local video (guarded by playSeq!)
  if (!item.isNetworkStream && item.mediaType === "video" && settings.subtitles.autoLoad) {
    try {
      const matched = await invoke<string | null>("find_matching_subtitle", {
        mediaPath: item.path,
      });
      if (mySeq === state.playSeq && matched) {
        await loadSubtitleFile(matched, mySeq);
      }
    } catch {
      // Ignore lookup errors
    }
  }
}

function enqueueAndPlay(items: MediaItem[], startIndex = 0) {
  if (items.length === 0) return;
  state.queue = [...items];
  state.shuffleHistory = [];
  updateBadges();
  playItemAt(startIndex, false);
}

function playNextItem(item: MediaItem) {
  if (state.queue.length === 0) {
    enqueueAndPlay([item], 0);
    return;
  }
  const insertIdx = Math.max(0, state.currentIndex + 1);
  state.queue.splice(insertIdx, 0, item);
  saveMediaList("queue", state.queue);
  updateBadges();
  renderQueue();
  showOsd(`Playing next: ${item.title}`);
}

function addToQueue(items: MediaItem[]) {
  if (items.length === 0) return;
  const wasEmpty = state.queue.length === 0;
  state.queue.push(...items);
  saveMediaList("queue", state.queue);
  updateBadges();
  renderQueue();
  if (wasEmpty) {
    playItemAt(0, false);
  } else {
    showOsd(`Added ${items.length} item(s) to queue`);
  }
}

function togglePlayPause() {
  if (!videoEl.src) {
    if (state.queue.length > 0) {
      playItemAt(Math.max(0, state.currentIndex), false);
    } else {
      openMediaFiles();
    }
    return;
  }
  if (videoEl.paused) {
    audioEngine.ensureConnected();
    videoEl.play().catch(() => {});
  } else {
    videoEl.pause();
  }
}

function playNext(fromEnded = false) {
  if (state.queue.length === 0) return;
  if (fromEnded && settings.repeat === "one") {
    videoEl.currentTime = 0;
    videoEl.play().catch(() => {});
    return;
  }
  if (settings.shuffle && state.queue.length > 1) {
    let nextIdx = state.currentIndex;
    let tries = 0;
    while (nextIdx === state.currentIndex && tries < 10) {
      nextIdx = Math.floor(Math.random() * state.queue.length);
      tries++;
    }
    playItemAt(nextIdx, true);
    return;
  }
  if (state.currentIndex + 1 < state.queue.length) {
    playItemAt(state.currentIndex + 1, true);
  } else if (settings.repeat === "all") {
    playItemAt(0, true);
  }
}

function playPrevious() {
  if (state.queue.length === 0) return;
  if (videoEl.currentTime > 3) {
    videoEl.currentTime = 0;
    return;
  }
  if (settings.shuffle && state.shuffleHistory.length > 0) {
    const prevIdx = state.shuffleHistory.pop()!;
    if (prevIdx >= 0 && prevIdx < state.queue.length) {
      playItemAt(prevIdx, false);
      return;
    }
  }
  if (state.currentIndex > 0) {
    playItemAt(state.currentIndex - 1, false);
  } else if (settings.repeat === "all") {
    playItemAt(state.queue.length - 1, false);
  } else {
    videoEl.currentTime = 0;
  }
}

function applyPlaybackRateAndPitch() {
  const use432 = settings.tuning432Hz && settings.playbackRate === 1;
  const mediaEl = videoEl as HTMLVideoElement & { webkitPreservesPitch?: boolean };
  mediaEl.preservesPitch = !use432;
  if ("webkitPreservesPitch" in mediaEl) {
    mediaEl.webkitPreservesPitch = !use432;
  }
  const effectiveRate = use432 ? PITCH_432_RATIO : settings.playbackRate;
  videoEl.defaultPlaybackRate = effectiveRate;
  videoEl.playbackRate = effectiveRate;
  hz432Badge.classList.toggle("hidden", !use432);
  $<HTMLInputElement>("setting-432hz").checked = settings.tuning432Hz;
  $<HTMLInputElement>("eq-432hz").checked = settings.tuning432Hz;
}

function setTuning432Hz(enabled: boolean) {
  settings.tuning432Hz = enabled;
  let resetSpeed = false;
  if (enabled && settings.playbackRate !== 1) {
    settings.playbackRate = 1;
    resetSpeed = true;
    btnSpeed.textContent = "1x";
    document.querySelectorAll<HTMLElement>(".speed-opt").forEach((el) => {
      el.classList.toggle("active", Number(el.dataset.speed) === 1);
    });
  }
  saveSettings(settings);
  applyPlaybackRateAndPitch();
  showOsd(
    enabled
      ? resetSpeed
        ? "Audio tuning: 432 Hz (Speed set to 1x)"
        : "Audio tuning: 432 Hz"
      : "Audio tuning: 440 Hz (Standard)"
  );
}

function setSpeed(rate: number, persist = true) {
  const clamped = Math.min(4, Math.max(0.25, Math.round(rate * 100) / 100));
  settings.playbackRate = clamped;
  applyPlaybackRateAndPitch();
  btnSpeed.textContent = `${clamped}x`;
  document.querySelectorAll<HTMLElement>(".speed-opt").forEach((el) => {
    el.classList.toggle("active", Number(el.dataset.speed) === clamped);
  });
  if (persist) {
    saveSettings(settings);
    const suffix = settings.tuning432Hz
      ? clamped === 1
        ? " (432 Hz)"
        : " (432 Hz paused — requires 1x)"
      : "";
    showOsd(`Speed: ${clamped}x${suffix}`);
  }
}

function syncShuffleRepeatUI() {
  btnShuffle.classList.toggle("active", settings.shuffle);
  btnShuffle.setAttribute("aria-pressed", String(settings.shuffle));
  btnRepeat.classList.toggle("active", settings.repeat !== "off");
  btnRepeat.setAttribute("aria-pressed", String(settings.repeat !== "off"));
  repeatOneBadge.classList.toggle("hidden", settings.repeat !== "one");
  const label =
    settings.repeat === "off"
      ? "Repeat: Off"
      : settings.repeat === "all"
      ? "Repeat: All"
      : "Repeat: One";
  btnRepeat.title = `${label} (R)`;
}

function toggleShuffle() {
  settings.shuffle = !settings.shuffle;
  saveSettings(settings);
  syncShuffleRepeatUI();
  showOsd(settings.shuffle ? "Shuffle: On" : "Shuffle: Off");
}

function cycleRepeat() {
  const order: RepeatMode[] = ["off", "all", "one"];
  settings.repeat = order[(order.indexOf(settings.repeat) + 1) % order.length];
  saveSettings(settings);
  syncShuffleRepeatUI();
  showOsd(
    settings.repeat === "off"
      ? "Repeat: Off"
      : settings.repeat === "all"
      ? "Repeat: All"
      : "Repeat: One"
  );
}

// ============================================================================
// Fullscreen Auto-Hide & Mini Player Mode
// ============================================================================

let fsHideTimer: number | null = null;
function scheduleFsHide() {
  if (!appShell.classList.contains("fullscreen")) return;
  appShell.classList.remove("controls-hidden");
  if (fsHideTimer) window.clearTimeout(fsHideTimer);
  fsHideTimer = window.setTimeout(() => {
    if (appShell.classList.contains("fullscreen") && !videoEl.paused) {
      appShell.classList.add("controls-hidden");
    }
  }, 2500);
}

async function toggleFullscreen() {
  if (state.miniMode) await toggleMiniPlayer();
  const fs = await appWindow.isFullscreen();
  await appWindow.setFullscreen(!fs);
  appShell.classList.toggle("fullscreen", !fs);
  $("btn-fullscreen").setAttribute("aria-pressed", String(!fs));
  if (!fs) {
    scheduleFsHide();
  } else {
    appShell.classList.remove("controls-hidden");
    if (fsHideTimer) window.clearTimeout(fsHideTimer);
  }
}

async function toggleMiniPlayer() {
  state.miniMode = !state.miniMode;
  appShell.classList.toggle("mini-mode", state.miniMode);
  $("mini-player-surface").classList.toggle("hidden", !state.miniMode);
  $("btn-mini-player").classList.toggle("active", state.miniMode);
  $("btn-mini-player").setAttribute("aria-pressed", String(state.miniMode));

  try {
    if (state.miniMode) {
      const sz = await appWindow.innerSize();
      state.savedWindowSize = { width: Math.max(720, sz.width), height: Math.max(480, sz.height) };
      await appWindow.setMinSize(new LogicalSize(340, 145));
      await appWindow.setSize(new LogicalSize(390, 152));
      await appWindow.setAlwaysOnTop(true);
      audioEngine.stopVisualizer();
    } else {
      await appWindow.setMinSize(new LogicalSize(720, 480));
      await appWindow.setSize(new LogicalSize(state.savedWindowSize.width, state.savedWindowSize.height));
      await appWindow.setAlwaysOnTop(state.alwaysOnTop);
    }
  } catch {
    // Ignore window sizing errors
  }
}

async function syncMaximizeIcon() {
  try {
    const maximized = await appWindow.isMaximized();
    iconMax.classList.toggle("hidden", maximized);
    iconRestore.classList.toggle("hidden", !maximized);
    $("btn-max").title = maximized ? "Restore" : "Maximize";
  } catch {
    // Ignore
  }
}

// ============================================================================
// Screenshot & Sleep Timer
// ============================================================================

async function takeScreenshot() {
  const current = state.queue[state.currentIndex];
  if (!current || current.mediaType !== "video" || !videoEl.videoWidth) {
    showOsd("No active video frame to capture");
    return;
  }
  try {
    const canvas = document.createElement("canvas");
    canvas.width = videoEl.videoWidth;
    canvas.height = videoEl.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/png");
    const saved = await invoke<string>("save_screenshot", {
      dataUrl,
      baseName: current.title,
      format: "png",
    });
    showOsd(`Screenshot saved: ${saved.split(/[/\\]/).pop()}`);
  } catch (err) {
    showOsd(`Screenshot failed: ${String(err)}`);
  }
}

function setSleepTimer(minutes: number) {
  if (state.sleepInterval) {
    window.clearInterval(state.sleepInterval);
    state.sleepInterval = null;
  }
  if (minutes <= 0) {
    state.sleepEndTime = null;
    sleepBadge.classList.add("hidden");
    showOsd("Sleep timer: Off");
    return;
  }
  state.sleepEndTime = Date.now() + minutes * 60_000;
  sleepBadge.classList.remove("hidden");
  const update = () => {
    if (!state.sleepEndTime) return;
    const leftSec = Math.ceil((state.sleepEndTime - Date.now()) / 1000);
    if (leftSec <= 0) {
      videoEl.pause();
      setSleepTimer(0);
      $<HTMLSelectElement>("setting-sleep").value = "0";
      showOsd("Sleep timer paused playback");
      return;
    }
    sleepBadge.textContent = `Sleep: ${formatTime(leftSec)}`;
  };
  update();
  state.sleepInterval = window.setInterval(update, 1000);
  showOsd(`Sleep timer set for ${minutes} min`);
}

// ============================================================================
// File, Folder, URL & Playlist I/O
// ============================================================================

function pushRecent(item: MediaItem) {
  state.recent = [item, ...state.recent.filter((x) => x.path !== item.path)].slice(0, 30);
  saveMediaList("recent", state.recent);
  renderHome();
}

function mergeByPath(existing: MediaItem[], incoming: MediaItem[]): MediaItem[] {
  const map = new Map<string, MediaItem>();
  for (const item of existing) map.set(item.path, item);
  for (const item of incoming) map.set(item.path, item);
  return Array.from(map.values());
}

async function openMediaFiles(appendOnly = false) {
  const selected = await open({
    multiple: true,
    filters: [
      { name: "Media Files", extensions: MEDIA_EXTENSIONS },
      { name: "All Files", extensions: ["*"] },
    ],
  });
  if (!selected) return;
  const paths = Array.isArray(selected) ? selected : [selected];
  const items: MediaItem[] = [];
  let skipped = 0;
  for (const p of paths) {
    try {
      const info = await invoke<MediaItem>("get_file_info", { path: p });
      items.push(info);
    } catch {
      skipped++;
    }
  }
  if (skipped > 0) showOsd(`Skipped ${skipped} unsupported file(s)`);
  if (appendOnly) addToQueue(items);
  else enqueueAndPlay(items, 0);
}

async function scanAndMergeFolder(folderPath: string, target?: "music" | "videos"): Promise<MediaItem[]> {
  scanStatus.classList.remove("hidden");
  try {
    const res = await invoke<ScanResult>("scan_media_folder", { path: folderPath });
    if (res.truncatedDepth || res.skippedErrors > 0) {
      showOsd(
        `Scanned ${res.items.length} file(s) (${res.skippedErrors} unreadable${res.truncatedDepth ? ", max depth reached" : ""})`
      );
    }
    if (target === "music") {
      const audio = res.items.filter((i) => i.mediaType === "audio");
      state.musicLibrary = mergeByPath(state.musicLibrary, audio);
      renderMusicView();
    } else if (target === "videos") {
      const vids = res.items.filter((i) => i.mediaType === "video");
      state.videoLibrary = mergeByPath(state.videoLibrary, vids);
      renderVideoView();
    }
    return res.items;
  } finally {
    scanStatus.classList.add("hidden");
  }
}

async function openMediaFolder(target?: "music" | "videos") {
  const selected = await open({ directory: true, multiple: false });
  if (!selected || Array.isArray(selected)) return;
  try {
    if (target === "music") {
      state.musicFolders = Array.from(new Set([...state.musicFolders, selected]));
      saveFolders("musicFolders", state.musicFolders);
      renderSettingsFolders();
    } else if (target === "videos") {
      state.videoFolders = Array.from(new Set([...state.videoFolders, selected]));
      saveFolders("videoFolders", state.videoFolders);
      renderSettingsFolders();
    }
    const items = await scanAndMergeFolder(selected, target);
    if (!target) {
      if (items.length === 0) showOsd("No supported media found in folder");
      else enqueueAndPlay(items, 0);
    }
  } catch (err) {
    showOsd(String(err));
  }
}

async function rescanAllLibraries() {
  scanStatus.classList.remove("hidden");
  try {
    const defaults = await invoke<DefaultFolders>("get_default_media_folders");
    const mDirs = Array.from(new Set([...(defaults.music ? [defaults.music] : []), ...state.musicFolders]));
    const vDirs = Array.from(new Set([...(defaults.videos ? [defaults.videos] : []), ...state.videoFolders]));

    let allMusic: MediaItem[] = [];
    for (const dir of mDirs) {
      try {
        const res = await invoke<ScanResult>("scan_media_folder", { path: dir });
        allMusic = mergeByPath(allMusic, res.items.filter((i) => i.mediaType === "audio"));
      } catch {
        // Skip removed/inaccessible folder
      }
    }
    state.musicLibrary = allMusic;

    let allVideos: MediaItem[] = [];
    for (const dir of vDirs) {
      try {
        const res = await invoke<ScanResult>("scan_media_folder", { path: dir });
        allVideos = mergeByPath(allVideos, res.items.filter((i) => i.mediaType === "video"));
      } catch {
        // Skip removed/inaccessible folder
      }
    }
    state.videoLibrary = allVideos;
    renderMusicView();
    renderVideoView();
    renderSettingsFolders();
  } finally {
    scanStatus.classList.add("hidden");
  }
}

async function pickSubtitleFile() {
  const selected = await open({
    multiple: false,
    filters: [{ name: "Subtitles", extensions: SUB_EXTENSIONS }],
  });
  if (!selected || Array.isArray(selected)) return;
  await loadSubtitleFile(selected, state.playSeq);
}

async function importPlaylistFile() {
  const selected = await open({
    multiple: false,
    filters: [{ name: "Playlists", extensions: PLAYLIST_EXTENSIONS }],
  });
  if (!selected || Array.isArray(selected)) return;
  try {
    const items = await invoke<MediaItem[]>("import_playlist", { path: selected });
    const name = selected.split(/[/\\]/).pop()?.replace(/\.[^.]+$/, "") || "Imported Playlist";
    const pl: Playlist = {
      id: `pl_${Date.now()}`,
      name,
      items,
      createdAt: Date.now(),
    };
    state.playlists.push(pl);
    savePlaylists(state.playlists);
    updateBadges();
    renderPlaylistsView();
    showOsd(`Imported "${name}" (${items.length} items)`);
  } catch (err) {
    showOsd(`Import failed: ${String(err)}`);
  }
}

async function exportPlaylistFile(pl: Playlist) {
  const dest = await save({
    defaultPath: `${pl.name}.m3u8`,
    filters: [
      { name: "M3U8 Playlist", extensions: ["m3u8"] },
      { name: "PLS Playlist", extensions: ["pls"] },
      { name: "XSPF Playlist", extensions: ["xspf"] },
    ],
  });
  if (!dest) return;
  try {
    await invoke("export_playlist", { path: dest, name: pl.name, items: pl.items });
    showOsd(`Exported playlist to ${dest.split(/[/\\]/).pop()}`);
  } catch (err) {
    showOsd(`Export failed: ${String(err)}`);
  }
}

// ============================================================================
// Safe DOM Rendering (Zero Unescaped innerHTML — Resolves AUD-006 & AUD-009)
// ============================================================================

function matchesSearch(item: MediaItem): boolean {
  if (!state.searchQuery) return true;
  const q = state.searchQuery.toLowerCase();
  return (
    item.title.toLowerCase().includes(q) ||
    (item.artist?.toLowerCase().includes(q) ?? false) ||
    (item.album?.toLowerCase().includes(q) ?? false) ||
    (item.genre?.toLowerCase().includes(q) ?? false) ||
    item.folderName.toLowerCase().includes(q) ||
    item.extension.toLowerCase().includes(q)
  );
}

function updateBadges() {
  queueBadge.textContent = String(state.queue.length);
  queueBadge.classList.toggle("hidden", state.queue.length === 0);
  playlistsBadge.textContent = String(state.playlists.length);
  playlistsBadge.classList.toggle("hidden", state.playlists.length === 0);
}

function showItemContextMenu(e: MouseEvent, item: MediaItem, extra: ContextMenuItem[] = []) {
  e.preventDefault();
  e.stopPropagation();
  const items: ContextMenuItem[] = [
    { label: "Play", onClick: () => enqueueAndPlay([item], 0) },
    { label: "Play next", onClick: () => playNextItem(item) },
    { label: "Add to queue", onClick: () => addToQueue([item]) },
    {
      label: isFavorite(item.path) ? "Remove from Favorites" : "Add to Favorites",
      onClick: () => toggleFavorite(item),
    },
    ...(state.playlists.length > 0
      ? state.playlists.slice(0, 5).map((pl) => ({
          label: `Add to "${pl.name}"`,
          onClick: () => {
            pl.items.push(item);
            savePlaylists(state.playlists);
            renderPlaylistsView();
            showOsd(`Added to ${pl.name}`);
          },
        }))
      : []),
    { divider: true },
    ...extra,
    {
      label: "Open file location",
      disabled: Boolean(item.isNetworkStream),
      onClick: () => invoke("reveal_in_explorer", { path: item.path }).catch((err) => showOsd(String(err))),
    },
    { label: "Properties", shortcut: "Ctrl+I", onClick: () => openPropertiesModal(item) },
  ];
  showContextMenu(e.clientX, e.clientY, items);
}

function createMediaCard(item: MediaItem, onClick: () => void, extraCtx: ContextMenuItem[] = []): HTMLElement {
  const card = document.createElement("div");
  card.className = "media-card";

  const art = document.createElement("div");
  art.className = "card-art";
  art.textContent = item.mediaType === "video" ? "🎬" : "♪";
  art.style.fontSize = "28px";

  const badge = document.createElement("span");
  badge.className = "card-badge";
  badge.textContent = item.extension;
  art.appendChild(badge);

  // Resume progress indicator bar
  const pos = state.resumeMap[item.path];
  if (pos && item.durationSecs && item.durationSecs > 0) {
    const bar = document.createElement("div");
    bar.className = "card-progress";
    const fill = document.createElement("div");
    fill.className = "card-progress-fill";
    fill.style.width = `${Math.min(100, (pos / item.durationSecs) * 100)}%`;
    bar.appendChild(fill);
    art.appendChild(bar);
  }

  const title = document.createElement("div");
  title.className = "card-title";
  title.dir = "auto";
  title.title = item.title;
  title.textContent = item.title;

  const sub = document.createElement("div");
  sub.className = "card-sub";
  sub.dir = "auto";
  sub.textContent = item.artist
    ? `${item.artist} • ${formatTime(item.durationSecs)}`
    : `${item.folderName} • ${formatSize(item.sizeBytes)}`;

  card.append(art, title, sub);
  card.addEventListener("click", onClick);
  card.addEventListener("contextmenu", (e) => showItemContextMenu(e, item, extraCtx));
  makeKeyboardClickable(card, onClick);
  return card;
}

function createListRow(
  item: MediaItem,
  iconText: string,
  isPlaying: boolean,
  onPlay: () => void,
  rightActions: { label: string; title: string; active?: boolean; onClick: () => void }[],
  extraCtx: ContextMenuItem[] = []
): HTMLElement {
  const row = document.createElement("div");
  row.className = `list-row${isPlaying ? " playing" : ""}`;

  const icon = document.createElement("div");
  icon.className = "row-icon";
  icon.textContent = iconText;

  const title = document.createElement("div");
  title.className = "row-title";
  title.dir = "auto";
  title.textContent = item.title;

  const meta = document.createElement("div");
  meta.className = "row-folder";
  meta.dir = "auto";
  meta.textContent = item.artist
    ? `${item.artist}${item.album ? ` — ${item.album}` : ""}`
    : item.folderName;

  const right = document.createElement("div");
  right.className = "row-size";
  right.textContent = item.durationSecs ? formatTime(item.durationSecs) : formatSize(item.sizeBytes);

  const actions = document.createElement("div");
  actions.className = "row-actions";
  for (const act of rightActions) {
    const btn = document.createElement("button");
    btn.className = `row-action-btn${act.active ? " fav-active" : ""}`;
    btn.title = act.title;
    btn.setAttribute("aria-label", act.title);
    btn.textContent = act.label;
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      act.onClick();
    });
    actions.appendChild(btn);
  }

  row.append(icon, title, meta, right, actions);
  row.addEventListener("click", onPlay);
  row.addEventListener("contextmenu", (e) => showItemContextMenu(e, item, extraCtx));
  makeKeyboardClickable(row, onPlay);
  return row;
}

function renderHome() {
  const filtered = state.recent.filter(matchesSearch);
  const homeEmpty = $("home-empty");
  const recentSection = $("recent-section");
  const grid = $("recent-grid");

  if (state.recent.length === 0) {
    homeEmpty.classList.remove("hidden");
    recentSection.classList.add("hidden");
    return;
  }
  homeEmpty.classList.add("hidden");
  recentSection.classList.remove("hidden");
  grid.innerHTML = "";

  filtered.forEach((item) => {
    grid.appendChild(createMediaCard(item, () => enqueueAndPlay([item], 0)));
  });
}

function getSortedFilteredMusic(): MediaItem[] {
  const list = state.musicLibrary.filter(matchesSearch);
  return list.sort((a, b) => {
    switch (settings.musicSort) {
      case "artist":
        return (a.artist || "").localeCompare(b.artist || "") || a.title.localeCompare(b.title);
      case "album":
        return (a.album || "").localeCompare(b.album || "") || (a.trackNumber || 0) - (b.trackNumber || 0);
      case "year":
        return (b.year || 0) - (a.year || 0);
      case "duration":
        return (b.durationSecs || 0) - (a.durationSecs || 0);
      default:
        return a.title.localeCompare(b.title);
    }
  });
}

function renderMusicView() {
  const host = $("music-content");
  const detailBar = $("music-detail-bar");
  const filtered = getSortedFilteredMusic();
  ($<HTMLButtonElement>("btn-music-play-all")).disabled = filtered.length === 0;
  host.innerHTML = "";

  const currentPath = state.queue[state.currentIndex]?.path;

  if (state.musicDetail) {
    detailBar.classList.remove("hidden");
    $("music-detail-title").textContent = `${state.musicDetail.name} (${state.musicDetail.items.length})`;
    const list = document.createElement("div");
    list.className = "media-list";
    state.musicDetail.items.forEach((item, idx) => {
      list.appendChild(
        createListRow(
          item,
          item.trackNumber ? String(item.trackNumber) : "♪",
          item.path === currentPath,
          () => enqueueAndPlay(state.musicDetail!.items, idx),
          [
            { label: isFavorite(item.path) ? "★" : "☆", title: "Toggle favorite", active: isFavorite(item.path), onClick: () => toggleFavorite(item) },
            { label: "+", title: "Add to queue", onClick: () => addToQueue([item]) },
          ]
        )
      );
    });
    host.appendChild(list);
    return;
  }

  detailBar.classList.add("hidden");

  if (filtered.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-list-msg";
    empty.textContent = 'No music files found. Click "Add folder" to scan a music folder.';
    host.appendChild(empty);
    return;
  }

  if (state.musicTab === "songs") {
    const list = document.createElement("div");
    list.className = "media-list";
    filtered.forEach((item, idx) => {
      list.appendChild(
        createListRow(
          item,
          item.path === currentPath ? "▶" : "♪",
          item.path === currentPath,
          () => enqueueAndPlay(filtered, idx),
          [
            { label: isFavorite(item.path) ? "★" : "☆", title: "Toggle favorite", active: isFavorite(item.path), onClick: () => toggleFavorite(item) },
            { label: "+", title: "Add to queue", onClick: () => addToQueue([item]) },
          ],
          [
            {
              label: "Remove from library",
              onClick: () => {
                state.musicLibrary = state.musicLibrary.filter((x) => x.path !== item.path);
                renderMusicView();
              },
            },
          ]
        )
      );
    });
    host.appendChild(list);
  } else if (state.musicTab === "albums") {
    const groups = new Map<string, MediaItem[]>();
    for (const it of filtered) {
      const key = it.album || it.folderName || "Unknown Album";
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(it);
    }
    const grid = document.createElement("div");
    grid.className = "media-grid";
    for (const [albumName, tracks] of groups) {
      const card = document.createElement("div");
      card.className = "media-card";
      const art = document.createElement("div");
      art.className = "card-art square";
      art.textContent = "💿";
      art.style.fontSize = "34px";
      const title = document.createElement("div");
      title.className = "card-title";
      title.dir = "auto";
      title.textContent = albumName;
      const sub = document.createElement("div");
      sub.className = "card-sub";
      sub.dir = "auto";
      const artist = tracks[0]?.albumArtist || tracks[0]?.artist || "Unknown Artist";
      sub.textContent = `${artist} • ${tracks.length} track(s)`;
      card.append(art, title, sub);
      const openAlbum = () => {
        state.musicDetail = { kind: "album", name: albumName, items: tracks };
        renderMusicView();
      };
      card.addEventListener("click", openAlbum);
      makeKeyboardClickable(card, openAlbum);
      grid.appendChild(card);

      // Lazily populate album art
      if (tracks[0]?.hasArtwork) {
        fetchArtwork(tracks[0].path).then((uri) => {
          if (uri) {
            art.textContent = "";
            const img = document.createElement("img");
            img.src = uri;
            img.alt = "";
            art.appendChild(img);
          }
        });
      }
    }
    host.appendChild(grid);
  } else {
    // Artists view
    const groups = new Map<string, MediaItem[]>();
    for (const it of filtered) {
      const key = it.artist || it.albumArtist || "Unknown Artist";
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(it);
    }
    const grid = document.createElement("div");
    grid.className = "media-grid";
    for (const [artistName, tracks] of groups) {
      const card = document.createElement("div");
      card.className = "media-card";
      const art = document.createElement("div");
      art.className = "card-art square";
      art.textContent = "🎤";
      art.style.fontSize = "34px";
      const title = document.createElement("div");
      title.className = "card-title";
      title.dir = "auto";
      title.textContent = artistName;
      const sub = document.createElement("div");
      sub.className = "card-sub";
      sub.textContent = `${tracks.length} track(s)`;
      card.append(art, title, sub);
      const openArtist = () => {
        state.musicDetail = { kind: "artist", name: artistName, items: tracks };
        renderMusicView();
      };
      card.addEventListener("click", openArtist);
      makeKeyboardClickable(card, openArtist);
      grid.appendChild(card);
    }
    host.appendChild(grid);
  }
}

function getSortedFilteredVideos(): MediaItem[] {
  const list = state.videoLibrary.filter(matchesSearch);
  return list.sort((a, b) => {
    switch (settings.videoSort) {
      case "size":
        return b.sizeBytes - a.sizeBytes;
      case "format":
        return a.extension.localeCompare(b.extension);
      case "folder":
        return a.folderName.localeCompare(b.folderName);
      default:
        return a.title.localeCompare(b.title);
    }
  });
}

function renderVideoView() {
  const host = $("videos-content");
  const filtered = getSortedFilteredVideos();
  ($<HTMLButtonElement>("btn-videos-play-all")).disabled = filtered.length === 0;
  $("btn-video-layout").textContent = settings.videoLayout === "grid" ? "List view" : "Grid view";
  host.innerHTML = "";

  if (filtered.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-list-msg";
    empty.textContent = 'No video files found. Click "Add folder" to scan a video folder.';
    host.appendChild(empty);
    return;
  }

  const videoExtraCtx = (item: MediaItem): ContextMenuItem[] => [
    {
      label: "Remove from library",
      onClick: () => {
        state.videoLibrary = state.videoLibrary.filter((x) => x.path !== item.path);
        renderVideoView();
        showOsd("Removed from library (file kept on disk)");
      },
    },
    {
      label: "Move file to Recycle Bin...",
      danger: true,
      onClick: async () => {
        if (!window.confirm(`Move "${item.fileName}" to the Recycle Bin?`)) return;
        try {
          await invoke("delete_media_file", { path: item.path });
          state.videoLibrary = state.videoLibrary.filter((x) => x.path !== item.path);
          renderVideoView();
          showOsd(`Moved ${item.fileName} to Recycle Bin`);
        } catch (err) {
          showOsd(`Delete failed: ${String(err)}`);
        }
      },
    },
  ];

  if (settings.videoLayout === "list") {
    const list = document.createElement("div");
    list.className = "media-list";
    const currentPath = state.queue[state.currentIndex]?.path;
    filtered.forEach((item, idx) => {
      list.appendChild(
        createListRow(
          item,
          "🎬",
          item.path === currentPath,
          () => enqueueAndPlay(filtered, idx),
          [
            { label: isFavorite(item.path) ? "★" : "☆", title: "Toggle favorite", active: isFavorite(item.path), onClick: () => toggleFavorite(item) },
            { label: "+", title: "Add to queue", onClick: () => addToQueue([item]) },
          ],
          videoExtraCtx(item)
        )
      );
    });
    host.appendChild(list);
  } else {
    const grid = document.createElement("div");
    grid.className = "media-grid";
    filtered.forEach((item, idx) => {
      grid.appendChild(createMediaCard(item, () => enqueueAndPlay(filtered, idx), videoExtraCtx(item)));
    });
    host.appendChild(grid);
  }
}

function renderQueue() {
  const list = $("queue-list");
  ($<HTMLButtonElement>("btn-queue-clear")).disabled = state.queue.length === 0;
  ($<HTMLButtonElement>("btn-queue-save-pl")).disabled = state.queue.length === 0;
  list.innerHTML = "";

  if (state.queue.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-list-msg";
    empty.textContent = "Your play queue is empty. Open files or add from your library.";
    list.appendChild(empty);
    return;
  }

  state.queue.forEach((item, idx) => {
    if (!matchesSearch(item)) return;
    const isCurrent = idx === state.currentIndex;
    const removeAt = () => {
      state.queue.splice(idx, 1);
      saveMediaList("queue", state.queue);
      updateBadges();
      if (isCurrent) {
        if (state.queue.length === 0) {
          stopPlayback();
        } else {
          const next = Math.min(idx, state.queue.length - 1);
          playItemAt(next, false);
        }
      } else if (idx < state.currentIndex) {
        state.currentIndex--;
      }
      renderQueue();
    };
    const moveBy = (delta: number) => {
      const target = idx + delta;
      if (target < 0 || target >= state.queue.length) return;
      const [moved] = state.queue.splice(idx, 1);
      state.queue.splice(target, 0, moved);
      if (state.currentIndex === idx) state.currentIndex = target;
      else if (idx < state.currentIndex && target >= state.currentIndex) state.currentIndex--;
      else if (idx > state.currentIndex && target <= state.currentIndex) state.currentIndex++;
      saveMediaList("queue", state.queue);
      renderQueue();
    };

    list.appendChild(
      createListRow(
        item,
        isCurrent ? "▶" : String(idx + 1),
        isCurrent,
        () => playItemAt(idx, true),
        [
          { label: "↑", title: "Move up", onClick: () => moveBy(-1) },
          { label: "×", title: "Remove from queue", onClick: removeAt },
        ],
        [
          { label: "Move up", disabled: idx === 0, onClick: () => moveBy(-1) },
          { label: "Move down", disabled: idx === state.queue.length - 1, onClick: () => moveBy(1) },
          { label: "Remove from queue", danger: true, onClick: removeAt },
        ]
      )
    );
  });
}

function renderPlaylistsView() {
  const host = $("playlists-content");
  const detailBar = $("playlist-detail-bar");
  host.innerHTML = "";

  const active = state.playlists.find((p) => p.id === state.activePlaylistId) || null;
  if (active) {
    detailBar.classList.remove("hidden");
    $("pl-detail-title").textContent = `${active.name} (${active.items.length})`;
    if (active.items.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty-list-msg";
      empty.textContent = "This playlist is empty. Right-click any song or video to add it here.";
      host.appendChild(empty);
      return;
    }
    const list = document.createElement("div");
    list.className = "media-list";
    active.items.forEach((item, idx) => {
      list.appendChild(
        createListRow(
          item,
          String(idx + 1),
          false,
          () => enqueueAndPlay(active.items, idx),
          [
            {
              label: "×",
              title: "Remove from playlist",
              onClick: () => {
                active.items.splice(idx, 1);
                savePlaylists(state.playlists);
                renderPlaylistsView();
              },
            },
          ]
        )
      );
    });
    host.appendChild(list);
    return;
  }

  detailBar.classList.add("hidden");
  if (state.playlists.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-list-msg";
    empty.textContent = 'No playlists yet. Click "New playlist" or import an .m3u / .pls / .xspf playlist.';
    host.appendChild(empty);
    return;
  }

  const grid = document.createElement("div");
  grid.className = "media-grid";
  state.playlists.forEach((pl) => {
    const card = document.createElement("div");
    card.className = "media-card";
    const art = document.createElement("div");
    art.className = "card-art";
    art.textContent = "♫";
    art.style.fontSize = "30px";
    const title = document.createElement("div");
    title.className = "card-title";
    title.dir = "auto";
    title.textContent = pl.name;
    const sub = document.createElement("div");
    sub.className = "card-sub";
    sub.textContent = `${pl.items.length} item(s)`;
    card.append(art, title, sub);
    const openPl = () => {
      state.activePlaylistId = pl.id;
      renderPlaylistsView();
    };
    card.addEventListener("click", openPl);
    makeKeyboardClickable(card, openPl);
    grid.appendChild(card);
  });
  host.appendChild(grid);
}

function renderFavoritesView() {
  const list = $("favorites-list");
  const filtered = state.favorites.filter(matchesSearch);
  ($<HTMLButtonElement>("btn-fav-play-all")).disabled = filtered.length === 0;
  list.innerHTML = "";
  if (filtered.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-list-msg";
    empty.textContent = "No favorites yet. Click ★ on any song or video to add it here.";
    list.appendChild(empty);
    return;
  }
  filtered.forEach((item, idx) => {
    list.appendChild(
      createListRow(
        item,
        "★",
        item.path === state.queue[state.currentIndex]?.path,
        () => enqueueAndPlay(filtered, idx),
        [{ label: "★", title: "Remove favorite", active: true, onClick: () => toggleFavorite(item) }]
      )
    );
  });
}

function renderSettingsFolders() {
  const host = $("settings-folders-list");
  host.innerHTML = "";
  const all = [
    ...state.musicFolders.map((p) => ({ kind: "Music" as const, path: p })),
    ...state.videoFolders.map((p) => ({ kind: "Video" as const, path: p })),
  ];
  if (all.length === 0) {
    const p = document.createElement("div");
    p.className = "field-label";
    p.textContent = "Using default Windows Music and Videos libraries. Add custom folders from Music or Video views.";
    host.appendChild(p);
    return;
  }
  for (const entry of all) {
    const row = document.createElement("div");
    row.className = "folder-chip";
    const span = document.createElement("span");
    span.textContent = `[${entry.kind}] ${entry.path}`;
    const btn = document.createElement("button");
    btn.className = "mini-btn";
    btn.textContent = "Remove";
    btn.addEventListener("click", () => {
      if (entry.kind === "Music") {
        state.musicFolders = state.musicFolders.filter((x) => x !== entry.path);
        saveFolders("musicFolders", state.musicFolders);
      } else {
        state.videoFolders = state.videoFolders.filter((x) => x !== entry.path);
        saveFolders("videoFolders", state.videoFolders);
      }
      renderSettingsFolders();
      rescanAllLibraries();
    });
    row.append(span, btn);
    host.appendChild(row);
  }
}

function renderAllViews() {
  renderHome();
  renderMusicView();
  renderVideoView();
  renderQueue();
  renderPlaylistsView();
  renderFavoritesView();
  updateBadges();
}

// ============================================================================
// Modals (Equalizer, Video FX, Properties, Network URL, Prompt)
// ============================================================================

function closeAllModals() {
  modalBackdrop.classList.add("hidden");
  modalBackdrop.querySelectorAll<HTMLElement>(".modal-card").forEach((m) => m.classList.add("hidden"));
}

function openModal(id: string) {
  closeFlyouts();
  hideContextMenu();
  closeAllModals();
  modalBackdrop.classList.remove("hidden");
  $(id).classList.remove("hidden");
}

function openPropertiesModal(item: MediaItem | null) {
  if (!item) {
    showOsd("No media selected");
    return;
  }
  state.propsTarget = item;
  const table = $("props-table");
  table.innerHTML = "";
  const isCurrent = state.queue[state.currentIndex]?.path === item.path;
  const rows: [string, string][] = [
    ["Title", item.title],
    ["File name", item.fileName],
    ["Path / URL", item.path],
    ["Type", `${item.mediaType.toUpperCase()} (${item.extension.toUpperCase()})`],
    ["File size", formatSize(item.sizeBytes)],
    ["Duration", formatTime(isCurrent && videoEl.duration ? videoEl.duration : item.durationSecs)],
    ...(isCurrent && videoEl.videoWidth > 0 ? [["Resolution", `${videoEl.videoWidth} × ${videoEl.videoHeight}`] as [string, string]] : []),
    ...(item.artist ? [["Artist", item.artist] as [string, string]] : []),
    ...(item.album ? [["Album", item.album] as [string, string]] : []),
    ...(item.genre ? [["Genre", item.genre] as [string, string]] : []),
    ...(item.year ? [["Year", String(item.year)] as [string, string]] : []),
    ...(item.bitrateKbps ? [["Bitrate", `${item.bitrateKbps} kbps`] as [string, string]] : []),
    ...(item.sampleRateHz ? [["Sample rate", `${item.sampleRateHz} Hz`] as [string, string]] : []),
    ...(item.channels ? [["Channels", String(item.channels)] as [string, string]] : []),
  ];
  for (const [k, v] of rows) {
    const dk = document.createElement("div");
    dk.className = "prop-key";
    dk.textContent = k;
    const dv = document.createElement("div");
    dv.className = "prop-val";
    dv.dir = "auto";
    dv.textContent = v;
    table.append(dk, dv);
  }
  ($<HTMLButtonElement>("btn-props-reveal")).disabled = Boolean(item.isNetworkStream);
  openModal("modal-props");
}

let promptCallback: ((val: string) => void) | null = null;
function openPromptModal(title: string, label: string, initialValue: string, onOk: (val: string) => void) {
  $("prompt-title").textContent = title;
  $("prompt-label").textContent = label;
  const inp = $<HTMLInputElement>("prompt-input");
  inp.value = initialValue;
  promptCallback = onOk;
  openModal("modal-prompt");
  setTimeout(() => inp.focus(), 20);
}

function buildEqualizerUI() {
  const presetSel = $<HTMLSelectElement>("eq-preset");
  presetSel.innerHTML = "";
  for (const name of [...Object.keys(EQ_PRESETS), "Custom"]) {
    const opt = document.createElement("option");
    opt.value = name;
    opt.textContent = name;
    presetSel.appendChild(opt);
  }
  presetSel.value = settings.equalizer.preset;
  $<HTMLInputElement>("eq-enabled").checked = settings.equalizer.enabled;
  $<HTMLInputElement>("eq-balance").value = String(settings.equalizer.balance);
  $<HTMLSelectElement>("eq-visualizer").value = settings.equalizer.visualizer;
  updateSliderFill($<HTMLInputElement>("eq-balance"));

  const grid = $("eq-bands-grid");
  grid.innerHTML = "";
  EQ_FREQUENCIES.forEach((freq, idx) => {
    const col = document.createElement("div");
    col.className = "eq-band-col";
    const valLbl = document.createElement("span");
    valLbl.className = "eq-band-val";
    valLbl.id = `eq-val-${idx}`;
    valLbl.textContent = `${settings.equalizer.bands[idx] > 0 ? "+" : ""}${settings.equalizer.bands[idx]}`;

    const slider = document.createElement("input");
    slider.type = "range";
    slider.min = "-12";
    slider.max = "12";
    slider.step = "1";
    slider.value = String(settings.equalizer.bands[idx]);
    slider.id = `eq-band-${idx}`;
    slider.setAttribute("aria-label", `${freq} Hz band`);
    slider.addEventListener("input", () => {
      const db = Number(slider.value);
      settings.equalizer.bands[idx] = db;
      settings.equalizer.preset = "Custom";
      presetSel.value = "Custom";
      valLbl.textContent = `${db > 0 ? "+" : ""}${db}`;
      audioEngine.updateSettings(settings.equalizer);
      saveSettings(settings);
    });

    const freqLbl = document.createElement("span");
    freqLbl.className = "eq-band-freq";
    freqLbl.textContent = freq >= 1000 ? `${freq / 1000}k` : String(freq);

    col.append(valLbl, slider, freqLbl);
    grid.appendChild(col);
  });
}

function syncEqSliders() {
  EQ_FREQUENCIES.forEach((_, idx) => {
    const db = settings.equalizer.bands[idx];
    const s = $<HTMLInputElement>(`eq-band-${idx}`);
    const v = $(`eq-val-${idx}`);
    if (s) s.value = String(db);
    if (v) v.textContent = `${db > 0 ? "+" : ""}${db}`;
  });
}

function syncVideoFxUI() {
  const v = settings.video;
  $<HTMLInputElement>("fx-bright").value = String(v.brightness);
  $("fx-bright-val").textContent = `${v.brightness}%`;
  $<HTMLInputElement>("fx-contrast").value = String(v.contrast);
  $("fx-contrast-val").textContent = `${v.contrast}%`;
  $<HTMLInputElement>("fx-sat").value = String(v.saturation);
  $("fx-sat-val").textContent = `${v.saturation}%`;
  $<HTMLInputElement>("fx-hue").value = String(v.hue);
  $("fx-hue-val").textContent = `${v.hue}°`;
  $<HTMLSelectElement>("fx-aspect").value = v.aspect;
  ["fx-bright", "fx-contrast", "fx-sat", "fx-hue"].forEach((id) =>
    updateSliderFill($<HTMLInputElement>(id))
  );
}

// ============================================================================
// Flyouts & Event Binding
// ============================================================================

function closeFlyouts() {
  flyoutSpeed.classList.add("hidden");
  flyoutSubtitles.classList.add("hidden");
  flyoutMore.classList.add("hidden");
  btnSpeed.setAttribute("aria-expanded", "false");
  btnSubtitles.setAttribute("aria-expanded", "false");
  btnMore.setAttribute("aria-expanded", "false");
}

function toggleFlyout(btn: HTMLElement, flyout: HTMLElement) {
  const wasHidden = flyout.classList.contains("hidden");
  closeFlyouts();
  hideContextMenu();
  if (wasHidden) {
    flyout.classList.remove("hidden");
    btn.setAttribute("aria-expanded", "true");
  }
}

function updateVolumeUI() {
  const muted = videoEl.muted || videoEl.volume === 0;
  iconVol.classList.toggle("hidden", muted);
  iconMuted.classList.toggle("hidden", !muted);
  $("btn-mute").setAttribute("aria-pressed", String(muted));
  updateSliderFill(volumeSlider);
}

function bindEvents() {
  // Titlebar controls
  $("btn-min").addEventListener("click", () => appWindow.minimize());
  $("btn-max").addEventListener("click", async () => {
    await appWindow.toggleMaximize();
    syncMaximizeIcon();
  });
  $("btn-close").addEventListener("click", () => appWindow.close());
  $("btn-mini-player").addEventListener("click", toggleMiniPlayer);
  $("mini-p-expand").addEventListener("click", toggleMiniPlayer);
  $("mini-p-prev").addEventListener("click", playPrevious);
  $("mini-p-play").addEventListener("click", togglePlayPause);
  $("mini-p-next").addEventListener("click", () => playNext(false));

  $("btn-pin").addEventListener("click", async () => {
    state.alwaysOnTop = !state.alwaysOnTop;
    await appWindow.setAlwaysOnTop(state.alwaysOnTop);
    $("btn-pin").classList.toggle("active", state.alwaysOnTop);
    $("btn-pin").setAttribute("aria-pressed", String(state.alwaysOnTop));
    showOsd(state.alwaysOnTop ? "Keep on top: On" : "Keep on top: Off");
  });
  btnBack.addEventListener("click", () => switchView(state.prevView === "player" ? "home" : state.prevView));

  window.addEventListener("resize", () => syncMaximizeIcon());

  // Sidebar & Search
  $("btn-nav-toggle").addEventListener("click", () => {
    const collapsed = sidebar.classList.toggle("collapsed");
    $("btn-nav-toggle").setAttribute("aria-expanded", String(!collapsed));
  });
  document.querySelectorAll<HTMLElement>(".nav-item").forEach((btn) => {
    btn.addEventListener("click", () => {
      const v = btn.dataset.view as ViewId;
      if (v) switchView(v);
    });
  });

  let searchDebounce: number | null = null;
  searchInput.addEventListener("input", () => {
    if (searchDebounce) window.clearTimeout(searchDebounce);
    searchDebounce = window.setTimeout(() => {
      state.searchQuery = searchInput.value.trim();
      renderAllViews();
    }, 120);
  });

  // Home / Open actions
  $("btn-open-file").addEventListener("click", () => openMediaFiles(false));
  $("btn-hero-open").addEventListener("click", () => openMediaFiles(false));
  $("btn-stage-open").addEventListener("click", () => openMediaFiles(false));
  $("btn-open-folder").addEventListener("click", () => openMediaFolder());
  $("btn-hero-folder").addEventListener("click", () => openMediaFolder());
  const openUrlModal = () => {
    $<HTMLInputElement>("url-input").value = "";
    openModal("modal-url");
    setTimeout(() => $<HTMLInputElement>("url-input").focus(), 20);
  };
  $("btn-open-url").addEventListener("click", openUrlModal);
  $("btn-hero-url").addEventListener("click", openUrlModal);
  $("btn-stage-url").addEventListener("click", openUrlModal);
  $("btn-url-play").addEventListener("click", () => {
    const raw = $<HTMLInputElement>("url-input").value.trim();
    if (!/^https?:\/\/.+/i.test(raw)) {
      showOsd("Enter a valid http:// or https:// URL");
      return;
    }
    const name = raw.split("/").pop()?.split("?")[0] || "Network Stream";
    const ext = name.includes(".") ? name.split(".").pop()!.replace(/[^a-zA-Z0-9]/g, "") : "stream";
    const isAudio = ["mp3", "aac", "ogg", "opus", "wav", "flac", "m4a"].includes(ext.toLowerCase());
    const item: MediaItem = {
      path: raw,
      title: name,
      fileName: name,
      mediaType: isAudio ? "audio" : "video",
      extension: ext || "url",
      sizeBytes: 0,
      folderName: "Network Stream",
      isNetworkStream: true,
    };
    closeAllModals();
    enqueueAndPlay([item], 0);
  });

  $("btn-clear-recent").addEventListener("click", () => {
    state.recent = [];
    saveMediaList("recent", []);
    renderHome();
  });

  // Music library controls
  document.querySelectorAll<HTMLElement>("[data-music-tab]").forEach((tabBtn) => {
    tabBtn.addEventListener("click", () => {
      state.musicTab = tabBtn.dataset.musicTab as MusicTab;
      state.musicDetail = null;
      document.querySelectorAll<HTMLElement>("[data-music-tab]").forEach((b) => {
        const active = b.dataset.musicTab === state.musicTab;
        b.classList.toggle("active", active);
        b.setAttribute("aria-selected", String(active));
      });
      renderMusicView();
    });
  });
  $<HTMLSelectElement>("music-sort").addEventListener("change", (e) => {
    settings.musicSort = (e.target as HTMLSelectElement).value as AppSettings["musicSort"];
    saveSettings(settings);
    renderMusicView();
  });
  $("btn-music-detail-back").addEventListener("click", () => {
    state.musicDetail = null;
    renderMusicView();
  });
  $("btn-music-detail-play").addEventListener("click", () => {
    if (state.musicDetail) enqueueAndPlay(state.musicDetail.items, 0);
  });
  $("btn-music-add-folder").addEventListener("click", () => openMediaFolder("music"));
  $("btn-music-rescan").addEventListener("click", rescanAllLibraries);
  $("btn-music-play-all").addEventListener("click", () => enqueueAndPlay(getSortedFilteredMusic(), 0));

  // Video library controls
  $<HTMLSelectElement>("video-sort").addEventListener("change", (e) => {
    settings.videoSort = (e.target as HTMLSelectElement).value as AppSettings["videoSort"];
    saveSettings(settings);
    renderVideoView();
  });
  $("btn-video-layout").addEventListener("click", () => {
    settings.videoLayout = settings.videoLayout === "grid" ? "list" : "grid";
    saveSettings(settings);
    renderVideoView();
  });
  $("btn-videos-add-folder").addEventListener("click", () => openMediaFolder("videos"));
  $("btn-videos-rescan").addEventListener("click", rescanAllLibraries);
  $("btn-videos-play-all").addEventListener("click", () => enqueueAndPlay(getSortedFilteredVideos(), 0));

  // Queue controls (Resolves AUD-004)
  $("btn-queue-add").addEventListener("click", () => openMediaFiles(true));
  $("btn-queue-clear").addEventListener("click", () => {
    state.queue = [];
    saveMediaList("queue", []);
    stopPlayback();
    updateBadges();
    renderQueue();
    showOsd("Play queue cleared");
  });
  $("btn-queue-save-pl").addEventListener("click", () => {
    if (state.queue.length === 0) return;
    openPromptModal("Save queue as playlist", "Playlist name", "My Queue", (name) => {
      const pl: Playlist = {
        id: `pl_${Date.now()}`,
        name: name.trim() || "Untitled Playlist",
        items: [...state.queue],
        createdAt: Date.now(),
      };
      state.playlists.push(pl);
      savePlaylists(state.playlists);
      updateBadges();
      renderPlaylistsView();
      showOsd(`Saved playlist "${pl.name}"`);
    });
  });

  // Playlists controls
  $("btn-pl-create").addEventListener("click", () => {
    openPromptModal("Create playlist", "Playlist name", "", (name) => {
      if (!name.trim()) return;
      state.playlists.push({ id: `pl_${Date.now()}`, name: name.trim(), items: [], createdAt: Date.now() });
      savePlaylists(state.playlists);
      updateBadges();
      renderPlaylistsView();
    });
  });
  $("btn-pl-import").addEventListener("click", importPlaylistFile);
  $("btn-pl-back").addEventListener("click", () => {
    state.activePlaylistId = null;
    renderPlaylistsView();
  });
  $("btn-pl-play").addEventListener("click", () => {
    const pl = state.playlists.find((p) => p.id === state.activePlaylistId);
    if (pl && pl.items.length > 0) enqueueAndPlay(pl.items, 0);
  });
  $("btn-pl-shuffle").addEventListener("click", () => {
    const pl = state.playlists.find((p) => p.id === state.activePlaylistId);
    if (!pl || pl.items.length === 0) return;
    // Unbiased Fisher-Yates shuffle (Resolves AUD-017)
    const shuffled = [...pl.items];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    enqueueAndPlay(shuffled, 0);
  });
  $("btn-pl-rename").addEventListener("click", () => {
    const pl = state.playlists.find((p) => p.id === state.activePlaylistId);
    if (!pl) return;
    openPromptModal("Rename playlist", "New name", pl.name, (name) => {
      if (!name.trim()) return;
      pl.name = name.trim();
      savePlaylists(state.playlists);
      renderPlaylistsView();
    });
  });
  $("btn-pl-export").addEventListener("click", () => {
    const pl = state.playlists.find((p) => p.id === state.activePlaylistId);
    if (pl) exportPlaylistFile(pl);
  });
  $("btn-pl-delete").addEventListener("click", () => {
    const pl = state.playlists.find((p) => p.id === state.activePlaylistId);
    if (!pl || !window.confirm(`Delete playlist "${pl.name}"?`)) return;
    state.playlists = state.playlists.filter((p) => p.id !== pl.id);
    state.activePlaylistId = null;
    savePlaylists(state.playlists);
    updateBadges();
    renderPlaylistsView();
  });

  // Favorites
  $("btn-fav-play-all").addEventListener("click", () =>
    enqueueAndPlay(state.favorites.filter(matchesSearch), 0)
  );

  // Transport controls
  const miniBtn = $("now-playing-mini");
  miniBtn.addEventListener("click", () => switchView("player"));
  makeKeyboardClickable(miniBtn, () => switchView("player"));

  $("btn-play").addEventListener("click", togglePlayPause);
  $("btn-prev").addEventListener("click", playPrevious);
  $("btn-next").addEventListener("click", () => playNext(false));
  $("btn-back10").addEventListener("click", () => {
    videoEl.currentTime = Math.max(0, videoEl.currentTime - settings.skipBackSec);
    showOsd(`-${settings.skipBackSec}s`);
  });
  $("btn-fwd30").addEventListener("click", () => {
    videoEl.currentTime = Math.min(videoEl.duration || 0, videoEl.currentTime + settings.skipFwdSec);
    showOsd(`+${settings.skipFwdSec}s`);
  });
  btnShuffle.addEventListener("click", toggleShuffle);
  btnRepeat.addEventListener("click", cycleRepeat);
  $("btn-fullscreen").addEventListener("click", toggleFullscreen);

  // Stage interactions & Right-click Context Menus (Section 11)
  videoEl.addEventListener("click", togglePlayPause);
  videoEl.addEventListener("dblclick", toggleFullscreen);
  $("stage-container").addEventListener("mousemove", scheduleFsHide);
  $("stage-container").addEventListener("contextmenu", (e) => {
    e.preventDefault();
    const cur = state.queue[state.currentIndex] || null;
    showContextMenu(e.clientX, e.clientY, [
      { label: videoEl.paused ? "Play" : "Pause", shortcut: "Space", onClick: togglePlayPause },
      { label: "Open file(s)...", shortcut: "Ctrl+O", onClick: () => openMediaFiles(false) },
      { label: "Open network URL...", shortcut: "Ctrl+U", onClick: openUrlModal },
      { divider: true },
      { label: "Equalizer & Audio...", onClick: () => openModal("modal-eq") },
      { label: "Video enhancements...", onClick: () => openModal("modal-video-fx") },
      { label: "Rotate 90°", onClick: () => { settings.video.rotation = (settings.video.rotation + 90) % 360; applyVideoEnhancements(); saveSettings(settings); showOsd(`Rotation: ${settings.video.rotation}°`); } },
      { label: "Load subtitle...", onClick: pickSubtitleFile },
      { label: "Take screenshot", disabled: !cur || cur.mediaType !== "video", onClick: takeScreenshot },
      { label: state.abStart === null ? "A-B Repeat: Set A" : state.abEnd === null ? "A-B Repeat: Set B" : "A-B Repeat: Clear", disabled: !cur, onClick: cycleAbRepeat },
      { divider: true },
      { label: "Mini player", onClick: toggleMiniPlayer },
      { label: "Full screen", shortcut: "F", onClick: toggleFullscreen },
      { label: "Properties", shortcut: "Ctrl+I", disabled: !cur, onClick: () => openPropertiesModal(cur) },
    ]);
  });

  $("seek-row").addEventListener("contextmenu", (e) => {
    e.preventDefault();
    showContextMenu(e.clientX, e.clientY, [
      { label: "Go to beginning", onClick: () => { videoEl.currentTime = 0; } },
      { label: `Skip back ${settings.skipBackSec}s`, onClick: () => { videoEl.currentTime = Math.max(0, videoEl.currentTime - settings.skipBackSec); } },
      { label: `Skip forward ${settings.skipFwdSec}s`, onClick: () => { videoEl.currentTime = Math.min(videoEl.duration || 0, videoEl.currentTime + settings.skipFwdSec); } },
      { label: "Cycle A-B Repeat", onClick: cycleAbRepeat },
      { label: `Copy timestamp (${formatTime(videoEl.currentTime)})`, onClick: () => { navigator.clipboard?.writeText(formatTime(videoEl.currentTime)).catch(() => {}); showOsd("Timestamp copied"); } },
    ]);
  });

  $("volume-group").addEventListener("contextmenu", (e) => {
    e.preventDefault();
    const setVol = (v: number) => {
      videoEl.muted = v === 0;
      videoEl.volume = v;
      settings.volume = v;
      settings.muted = v === 0;
      volumeSlider.value = String(v);
      saveSettings(settings);
      updateVolumeUI();
    };
    showContextMenu(e.clientX, e.clientY, [
      { label: videoEl.muted ? "Unmute" : "Mute", shortcut: "M", onClick: () => $("btn-mute").click() },
      { divider: true },
      { label: "Volume 25%", onClick: () => setVol(0.25) },
      { label: "Volume 50%", onClick: () => setVol(0.5) },
      { label: "Volume 75%", onClick: () => setVol(0.75) },
      { label: "Volume 100%", onClick: () => setVol(1) },
      { divider: true },
      { label: "Equalizer & Audio...", onClick: () => openModal("modal-eq") },
    ]);
  });

  // Media element lifecycle
  let lastResumeSave = 0;
  videoEl.addEventListener("play", () => {
    applyPlaybackRateAndPitch();
    iconPlay.classList.add("hidden");
    iconPause.classList.remove("hidden");
    $("mini-p-play").textContent = "⏸";
    audioDisc.classList.add("spinning");
    if (state.view === "player" && !audioStage.classList.contains("hidden") && !state.miniMode) {
      audioEngine.startVisualizer();
    }
    if ("mediaSession" in navigator) navigator.mediaSession.playbackState = "playing";
  });

  videoEl.addEventListener("pause", () => {
    iconPlay.classList.remove("hidden");
    iconPause.classList.add("hidden");
    $("mini-p-play").textContent = "▶";
    audioDisc.classList.remove("spinning");
    audioEngine.stopVisualizer();
    if ("mediaSession" in navigator) navigator.mediaSession.playbackState = "paused";
    const cur = state.queue[state.currentIndex];
    if (cur && settings.resumePlayback && videoEl.duration > 0) {
      saveResumePosition(cur.path, videoEl.currentTime, videoEl.duration);
      state.resumeMap = loadResumeMap();
    }
  });

  videoEl.addEventListener("loadedmetadata", () => {
    applyPlaybackRateAndPitch();
    timeDuration.textContent = formatTime(videoEl.duration);
    seekSlider.value = "0";
    updateSliderFill(seekSlider);
  });

  videoEl.addEventListener("timeupdate", () => {
    if (state.abStart !== null && state.abEnd !== null && videoEl.currentTime >= state.abEnd) {
      videoEl.currentTime = state.abStart;
    }
    if (!state.isSeeking && videoEl.duration) {
      timeCurrent.textContent = formatTime(videoEl.currentTime);
      seekSlider.value = String((videoEl.currentTime / videoEl.duration) * 1000);
      updateSliderFill(seekSlider);
    }
    const now = Date.now();
    const cur = state.queue[state.currentIndex];
    if (cur && settings.resumePlayback && videoEl.duration > 0 && now - lastResumeSave > 5000) {
      lastResumeSave = now;
      saveResumePosition(cur.path, videoEl.currentTime, videoEl.duration);
      state.resumeMap[cur.path] = Math.floor(videoEl.currentTime);
    }
  });

  videoEl.addEventListener("ended", () => {
    const cur = state.queue[state.currentIndex];
    if (cur) {
      saveResumePosition(cur.path, 0, videoEl.duration || 0);
      delete state.resumeMap[cur.path];
    }
    playNext(true);
  });

  // Seek slider
  seekSlider.addEventListener("input", () => {
    state.isSeeking = true;
    updateSliderFill(seekSlider);
    if (videoEl.duration) {
      timeCurrent.textContent = formatTime((Number(seekSlider.value) / 1000) * videoEl.duration);
    }
  });
  seekSlider.addEventListener("change", () => {
    if (videoEl.duration) {
      videoEl.currentTime = (Number(seekSlider.value) / 1000) * videoEl.duration;
    }
    state.isSeeking = false;
  });

  // Volume
  volumeSlider.addEventListener("input", () => {
    const v = Number(volumeSlider.value);
    videoEl.volume = v;
    videoEl.muted = v === 0;
    settings.volume = v;
    settings.muted = v === 0;
    saveSettings(settings);
    updateVolumeUI();
  });

  $("btn-mute").addEventListener("click", () => {
    videoEl.muted = !videoEl.muted;
    settings.muted = videoEl.muted;
    saveSettings(settings);
    updateVolumeUI();
    showOsd(videoEl.muted ? "Muted" : `Volume: ${Math.round(videoEl.volume * 100)}%`);
  });

  // Flyouts
  btnSpeed.addEventListener("click", (e) => { e.stopPropagation(); toggleFlyout(btnSpeed, flyoutSpeed); });
  document.querySelectorAll<HTMLElement>(".speed-opt").forEach((opt) => {
    opt.addEventListener("click", () => { setSpeed(Number(opt.dataset.speed), true); closeFlyouts(); });
  });

  btnSubtitles.addEventListener("click", (e) => { e.stopPropagation(); toggleFlyout(btnSubtitles, flyoutSubtitles); });
  $("btn-sub-load").addEventListener("click", () => { closeFlyouts(); pickSubtitleFile(); });
  btnSubToggle.addEventListener("click", () => {
    if (state.activeSubName) {
      state.subtitlesEnabled = !state.subtitlesEnabled;
      updateSubtitleUI();
      showOsd(state.subtitlesEnabled ? "Subtitles: On" : "Subtitles: Off");
    }
    closeFlyouts();
  });
  $("btn-sub-delay-minus").addEventListener("click", (e) => {
    e.stopPropagation();
    settings.subtitles.delayMs = Math.max(-5000, settings.subtitles.delayMs - 100);
    saveSettings(settings);
    applySubtitleAppearance();
    reloadCurrentSubtitle();
  });
  $("btn-sub-delay-plus").addEventListener("click", (e) => {
    e.stopPropagation();
    settings.subtitles.delayMs = Math.min(5000, settings.subtitles.delayMs + 100);
    saveSettings(settings);
    applySubtitleAppearance();
    reloadCurrentSubtitle();
  });

  btnMore.addEventListener("click", (e) => { e.stopPropagation(); toggleFlyout(btnMore, flyoutMore); });
  $("btn-open-eq").addEventListener("click", () => openModal("modal-eq"));
  $("btn-open-video-fx").addEventListener("click", () => openModal("modal-video-fx"));
  $("btn-take-screenshot").addEventListener("click", () => { closeFlyouts(); takeScreenshot(); });
  $("btn-ab-cycle").addEventListener("click", () => { closeFlyouts(); cycleAbRepeat(); });
  $("btn-open-props").addEventListener("click", () => openPropertiesModal(state.queue[state.currentIndex] || null));

  document.addEventListener("click", closeFlyouts);

  // Modal controls
  modalBackdrop.addEventListener("click", (e) => {
    if (e.target === modalBackdrop) closeAllModals();
  });
  document.querySelectorAll<HTMLElement>("[data-close-modal]").forEach((btn) =>
    btn.addEventListener("click", closeAllModals)
  );
  $("btn-props-reveal").addEventListener("click", () => {
    if (state.propsTarget && !state.propsTarget.isNetworkStream) {
      invoke("reveal_in_explorer", { path: state.propsTarget.path }).catch((err) => showOsd(String(err)));
    }
  });
  $("btn-prompt-ok").addEventListener("click", () => {
    const val = $<HTMLInputElement>("prompt-input").value;
    closeAllModals();
    if (promptCallback) promptCallback(val);
    promptCallback = null;
  });

  // Equalizer modal events
  $<HTMLInputElement>("eq-enabled").addEventListener("change", (e) => {
    settings.equalizer.enabled = (e.target as HTMLInputElement).checked;
    audioEngine.ensureConnected();
    audioEngine.updateSettings(settings.equalizer);
    saveSettings(settings);
  });
  $<HTMLInputElement>("eq-432hz").addEventListener("change", (e) => {
    setTuning432Hz((e.target as HTMLInputElement).checked);
  });
  $<HTMLSelectElement>("eq-preset").addEventListener("change", (e) => {
    const name = (e.target as HTMLSelectElement).value;
    if (EQ_PRESETS[name]) {
      settings.equalizer.preset = name;
      settings.equalizer.bands = [...EQ_PRESETS[name]];
      settings.equalizer.enabled = true;
      $<HTMLInputElement>("eq-enabled").checked = true;
      syncEqSliders();
      audioEngine.ensureConnected();
      audioEngine.updateSettings(settings.equalizer);
      saveSettings(settings);
    }
  });
  $("eq-reset").addEventListener("click", () => {
    settings.equalizer.preset = "Flat";
    settings.equalizer.bands = [...EQ_PRESETS.Flat];
    settings.equalizer.balance = 0;
    $<HTMLSelectElement>("eq-preset").value = "Flat";
    $<HTMLInputElement>("eq-balance").value = "0";
    $("eq-balance-val").textContent = "Center";
    updateSliderFill($<HTMLInputElement>("eq-balance"));
    syncEqSliders();
    audioEngine.updateSettings(settings.equalizer);
    saveSettings(settings);
  });
  $<HTMLInputElement>("eq-balance").addEventListener("input", (e) => {
    const b = Number((e.target as HTMLInputElement).value);
    settings.equalizer.balance = b;
    $("eq-balance-val").textContent = b === 0 ? "Center" : b < 0 ? `L ${Math.round(-b * 100)}%` : `R ${Math.round(b * 100)}%`;
    updateSliderFill(e.target as HTMLInputElement);
    audioEngine.ensureConnected();
    audioEngine.updateSettings(settings.equalizer);
    saveSettings(settings);
  });
  $<HTMLSelectElement>("eq-visualizer").addEventListener("change", (e) => {
    settings.equalizer.visualizer = (e.target as HTMLSelectElement).value as AppSettings["equalizer"]["visualizer"];
    audioEngine.updateSettings(settings.equalizer);
    saveSettings(settings);
    if (state.view === "player" && !videoEl.paused && !audioStage.classList.contains("hidden")) {
      audioEngine.startVisualizer();
    }
  });

  // Video FX modal events
  const bindFxSlider = (id: string, key: "brightness" | "contrast" | "saturation" | "hue", valId: string, suffix: string) => {
    const el = $<HTMLInputElement>(id);
    el.addEventListener("input", () => {
      settings.video[key] = Number(el.value);
      $(valId).textContent = `${el.value}${suffix}`;
      updateSliderFill(el);
      applyVideoEnhancements();
      saveSettings(settings);
    });
  };
  bindFxSlider("fx-bright", "brightness", "fx-bright-val", "%");
  bindFxSlider("fx-contrast", "contrast", "fx-contrast-val", "%");
  bindFxSlider("fx-sat", "saturation", "fx-sat-val", "%");
  bindFxSlider("fx-hue", "hue", "fx-hue-val", "°");

  $<HTMLSelectElement>("fx-aspect").addEventListener("change", (e) => {
    settings.video.aspect = (e.target as HTMLSelectElement).value as AspectMode;
    applyVideoEnhancements();
    saveSettings(settings);
  });
  $("fx-rotate").addEventListener("click", () => {
    settings.video.rotation = (settings.video.rotation + 90) % 360;
    applyVideoEnhancements();
    saveSettings(settings);
    showOsd(`Rotation: ${settings.video.rotation}°`);
  });
  $("fx-flip-h").addEventListener("click", () => {
    settings.video.flipH = !settings.video.flipH;
    applyVideoEnhancements();
    saveSettings(settings);
  });
  $("fx-flip-v").addEventListener("click", () => {
    settings.video.flipV = !settings.video.flipV;
    applyVideoEnhancements();
    saveSettings(settings);
  });
  $("fx-reset").addEventListener("click", () => {
    settings.video = { ...DEFAULT_VIDEO_ENHANCEMENTS };
    syncVideoFxUI();
    applyVideoEnhancements();
    saveSettings(settings);
  });

  // Settings view bindings
  $<HTMLSelectElement>("setting-theme").addEventListener("change", (e) =>
    applyTheme((e.target as HTMLSelectElement).value as "dark" | "light", true)
  );
  $<HTMLInputElement>("setting-432hz").addEventListener("change", (e) =>
    setTuning432Hz((e.target as HTMLInputElement).checked)
  );
  $("btn-register-assoc").addEventListener("click", async () => {
    try {
      const msg = await invoke<string>("register_file_associations");
      showOsd(msg);
    } catch (err) {
      showOsd(`Registration failed: ${err}`);
    }
  });
  $("btn-open-default-apps").addEventListener("click", async () => {
    try {
      await invoke("open_default_apps_settings");
    } catch (err) {
      showOsd(`Could not open Default Apps: ${err}`);
    }
  });
  $<HTMLInputElement>("setting-resume").addEventListener("change", (e) => {
    settings.resumePlayback = (e.target as HTMLInputElement).checked;
    saveSettings(settings);
  });
  $<HTMLInputElement>("setting-skip-back").addEventListener("change", (e) => {
    const v = Math.max(1, Math.min(120, Number((e.target as HTMLInputElement).value) || 10));
    settings.skipBackSec = v;
    $("lbl-back-sec").textContent = String(v);
    saveSettings(settings);
  });
  $<HTMLInputElement>("setting-skip-fwd").addEventListener("change", (e) => {
    const v = Math.max(1, Math.min(120, Number((e.target as HTMLInputElement).value) || 30));
    settings.skipFwdSec = v;
    $("lbl-fwd-sec").textContent = String(v);
    saveSettings(settings);
  });
  $<HTMLSelectElement>("setting-sleep").addEventListener("change", (e) =>
    setSleepTimer(Number((e.target as HTMLSelectElement).value))
  );
  $<HTMLSelectElement>("setting-sub-size").addEventListener("change", (e) => {
    settings.subtitles.size = (e.target as HTMLSelectElement).value as AppSettings["subtitles"]["size"];
    applySubtitleAppearance();
    saveSettings(settings);
  });
  $<HTMLSelectElement>("setting-sub-font").addEventListener("change", (e) => {
    settings.subtitles.fontFamily = (e.target as HTMLSelectElement).value;
    applySubtitleAppearance();
    saveSettings(settings);
  });
  $<HTMLSelectElement>("setting-sub-encoding").addEventListener("change", (e) => {
    settings.subtitles.encoding = (e.target as HTMLSelectElement).value as AppSettings["subtitles"]["encoding"];
    saveSettings(settings);
    reloadCurrentSubtitle();
  });
  $<HTMLInputElement>("setting-sub-color").addEventListener("input", (e) => {
    settings.subtitles.color = (e.target as HTMLInputElement).value;
    applySubtitleAppearance();
    saveSettings(settings);
  });
  $<HTMLInputElement>("setting-auto-sub").addEventListener("change", (e) => {
    settings.subtitles.autoLoad = (e.target as HTMLInputElement).checked;
    saveSettings(settings);
  });

  // Global Keyboard Shortcuts (Section 12)
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (!modalBackdrop.classList.contains("hidden")) {
        closeAllModals();
        return;
      }
      appWindow.isFullscreen().then((fs) => {
        if (fs) toggleFullscreen();
      });
      return;
    }

    if (e.ctrlKey) {
      const k = e.key.toLowerCase();
      if (k === "o" && e.shiftKey) { e.preventDefault(); openMediaFolder(); return; }
      if (k === "o") { e.preventDefault(); openMediaFiles(false); return; }
      if (k === "u") { e.preventDefault(); openUrlModal(); return; }
      if (k === "f") { e.preventDefault(); sidebar.classList.remove("collapsed"); searchInput.focus(); searchInput.select(); return; }
      if (k === "i") { e.preventDefault(); openPropertiesModal(state.queue[state.currentIndex] || null); return; }
      if (k === "q") { e.preventDefault(); appWindow.close(); return; }
    }

    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;

    switch (e.key) {
      case " ": e.preventDefault(); togglePlayPause(); break;
      case "ArrowLeft": e.preventDefault(); videoEl.currentTime = Math.max(0, videoEl.currentTime - 5); showOsd("-5s"); break;
      case "ArrowRight": e.preventDefault(); videoEl.currentTime = Math.min(videoEl.duration || 0, videoEl.currentTime + 5); showOsd("+5s"); break;
      case "ArrowUp": {
        e.preventDefault();
        videoEl.muted = false;
        videoEl.volume = Math.min(1, Math.round((videoEl.volume + 0.05) * 100) / 100);
        settings.volume = videoEl.volume; settings.muted = false;
        volumeSlider.value = String(videoEl.volume);
        saveSettings(settings); updateVolumeUI();
        showOsd(`Volume: ${Math.round(videoEl.volume * 100)}%`);
        break;
      }
      case "ArrowDown": {
        e.preventDefault();
        videoEl.volume = Math.max(0, Math.round((videoEl.volume - 0.05) * 100) / 100);
        settings.volume = videoEl.volume;
        volumeSlider.value = String(videoEl.volume);
        saveSettings(settings); updateVolumeUI();
        showOsd(`Volume: ${Math.round(videoEl.volume * 100)}%`);
        break;
      }
      case "m": case "M": $("btn-mute").click(); break;
      case "f": case "F": toggleFullscreen(); break;
      case "n": case "N": playNext(false); break;
      case "p": case "P": playPrevious(); break;
      case "[": setSpeed(settings.playbackRate - 0.25, true); break;
      case "]": setSpeed(settings.playbackRate + 0.25, true); break;
      case "s": case "S": toggleShuffle(); break;
      case "r": case "R": cycleRepeat(); break;
      case ".": videoEl.pause(); videoEl.currentTime = Math.min(videoEl.duration || 0, videoEl.currentTime + 1 / 30); showOsd("Frame +1"); break;
      case ",": videoEl.pause(); videoEl.currentTime = Math.max(0, videoEl.currentTime - 1 / 30); showOsd("Frame -1"); break;
    }
  });

  // Windows SMTC / Hardware Media Keys via WebView2 MediaSession API (Section 19.2)
  if ("mediaSession" in navigator) {
    try {
      navigator.mediaSession.setActionHandler("play", () => videoEl.play().catch(() => {}));
      navigator.mediaSession.setActionHandler("pause", () => videoEl.pause());
      navigator.mediaSession.setActionHandler("previoustrack", () => playPrevious());
      navigator.mediaSession.setActionHandler("nexttrack", () => playNext(false));
      navigator.mediaSession.setActionHandler("seekbackward", () => {
        videoEl.currentTime = Math.max(0, videoEl.currentTime - settings.skipBackSec);
      });
      navigator.mediaSession.setActionHandler("seekforward", () => {
        videoEl.currentTime = Math.min(videoEl.duration || 0, videoEl.currentTime + settings.skipFwdSec);
      });
    } catch {
      // Ignore unsupported handlers
    }
  }

  // Tauri Native Drag & Drop (Files, Folders, Playlists, Subtitles)
  const dropOverlay = $("drop-overlay");
  appWindow.onDragDropEvent(async (event) => {
    if (event.payload.type === "enter" || event.payload.type === "over") {
      dropOverlay.classList.remove("hidden");
    } else if (event.payload.type === "leave") {
      dropOverlay.classList.add("hidden");
    } else if (event.payload.type === "drop") {
      dropOverlay.classList.add("hidden");
      const paths = event.payload.paths;
      if (!paths || paths.length === 0) return;

      const mediaItems: MediaItem[] = [];
      for (const p of paths) {
        const ext = p.split(".").pop()?.toLowerCase() || "";
        if (SUB_EXTENSIONS.includes(ext)) {
          await loadSubtitleFile(p, state.playSeq);
        } else if (PLAYLIST_EXTENSIONS.includes(ext)) {
          try {
            const plItems = await invoke<MediaItem[]>("import_playlist", { path: p });
            mediaItems.push(...plItems);
          } catch {
            // Skip invalid playlist
          }
        } else {
          try {
            const info = await invoke<MediaItem>("get_file_info", { path: p });
            mediaItems.push(info);
          } catch {
            // Try as directory scan
            try {
              const scanned = await scanAndMergeFolder(p);
              mediaItems.push(...scanned);
            } catch {
              // Skip unsupported
            }
          }
        }
      }
      if (mediaItems.length > 0) enqueueAndPlay(mediaItems, 0);
    }
  });
}

// ============================================================================
// Bootstrap & Initialization
// ============================================================================

async function bootstrap() {
  // Hydrate settings UI
  applyTheme(settings.theme, false);
  $<HTMLInputElement>("setting-resume").checked = settings.resumePlayback;
  $<HTMLInputElement>("setting-skip-back").value = String(settings.skipBackSec);
  $<HTMLInputElement>("setting-skip-fwd").value = String(settings.skipFwdSec);
  $("lbl-back-sec").textContent = String(settings.skipBackSec);
  $("lbl-fwd-sec").textContent = String(settings.skipFwdSec);
  $<HTMLSelectElement>("setting-sub-size").value = settings.subtitles.size;
  $<HTMLSelectElement>("setting-sub-font").value = settings.subtitles.fontFamily;
  $<HTMLSelectElement>("setting-sub-encoding").value = settings.subtitles.encoding;
  $<HTMLInputElement>("setting-sub-color").value = settings.subtitles.color;
  $<HTMLInputElement>("setting-auto-sub").checked = settings.subtitles.autoLoad;
  $<HTMLSelectElement>("music-sort").value = settings.musicSort;
  $<HTMLSelectElement>("video-sort").value = settings.videoSort;

  videoEl.volume = settings.volume;
  videoEl.muted = settings.muted;
  volumeSlider.value = String(settings.volume);
  updateVolumeUI();
  setSpeed(settings.playbackRate, false);
  syncShuffleRepeatUI();
  applySubtitleAppearance();
  applyVideoEnhancements();
  buildEqualizerUI();
  syncVideoFxUI();

  bindEvents();
  renderAllViews();
  renderSettingsFolders();
  syncMaximizeIcon();

  // Re-authorize persisted local media paths on startup (dynamic asset scope)
  const persistedPaths = [
    ...state.recent.filter((i) => !i.isNetworkStream).map((i) => i.path),
    ...state.queue.filter((i) => !i.isNetworkStream).map((i) => i.path),
    ...state.favorites.filter((i) => !i.isNetworkStream).map((i) => i.path),
  ];
  if (persistedPaths.length > 0) {
    invoke("authorize_media_paths", { paths: persistedPaths }).catch(() => {});
  }

  // Handle OS multi-file opens (cold-start + Windows Explorer multi-select burst batching)
  const OS_MULTI_OPEN_BURST_MS = 1200;
  let lastOsOpenBatchMs = 0;
  let drainingOsFiles = false;

  const handleOsOpenedFiles = (items: MediaItem[]) => {
    if (!items || items.length === 0) return;
    const now = Date.now();
    const isBurstAppend =
      lastOsOpenBatchMs > 0 &&
      now - lastOsOpenBatchMs <= OS_MULTI_OPEN_BURST_MS &&
      state.queue.length > 0;
    lastOsOpenBatchMs = now;

    if (isBurstAppend) {
      const existing = new Set(state.queue.map((q) => q.path));
      const fresh = items.filter((item) => !existing.has(item.path));
      if (fresh.length > 0) {
        state.queue.push(...fresh);
        saveMediaList("queue", state.queue);
        updateBadges();
        renderQueue();
        showOsd(`Queue: ${state.queue.length} track(s)`);
      }
    } else {
      enqueueAndPlay(items, 0);
    }
  };

  const drainPendingOsFiles = async () => {
    if (drainingOsFiles) return;
    drainingOsFiles = true;
    try {
      while (true) {
        const batch = await invoke<MediaItem[]>("get_startup_files");
        if (!Array.isArray(batch) || batch.length === 0) break;
        handleOsOpenedFiles(batch);
      }
    } catch {
      // Ignore
    } finally {
      drainingOsFiles = false;
    }
  };

  // Register listener BEFORE initial drain so zero files are lost during startup
  await listen("mpr://open-files", () => {
    drainPendingOsFiles();
  }).catch(() => {});

  // Drain any files passed via CLI / "Open with" / multi-select Enter during cold start
  await drainPendingOsFiles();

  // Async background library scan
  rescanAllLibraries();
}

bootstrap();
