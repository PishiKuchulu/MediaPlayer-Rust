<div align="center">

<p align="center">
  <img src="assets/banner.jpg" alt="MPR — Media Player Rust Banner" width="100%" />
</p>

<h1>MPR — Media Player Rust</h1>

<p>
  <strong>A blazing-fast, ultra-lightweight Windows 11-style Media Player powered by Rust &amp; Tauri v2.</strong>
</p>

<p>
  <a href="README.md"><strong>🇬🇧 English</strong></a>
  &nbsp;&nbsp;|&nbsp;&nbsp;
  <a href="README.fa.md"><strong>🇮🇷 فارسی (Persian)</strong></a>
</p>

<p>
  <a href="https://github.com/PishiKuchulu/MediaPlayer-Rust/actions/workflows/release.yml">
    <img src="https://img.shields.io/github/actions/workflow/status/PishiKuchulu/MediaPlayer-Rust/release.yml?style=for-the-badge&logo=githubactions&logoColor=white&label=Windows%20Build" alt="Windows Build Status" />
  </a>
  <a href="https://github.com/PishiKuchulu/MediaPlayer-Rust/releases">
    <img src="https://img.shields.io/github/v/release/PishiKuchulu/MediaPlayer-Rust?style=for-the-badge&color=00d2ff&label=Release" alt="Latest Release" />
  </a>
  <img src="https://img.shields.io/badge/Rust-2021-orange?style=for-the-badge&logo=rust&logoColor=white" alt="Rust" />
  <img src="https://img.shields.io/badge/Tauri-v2-24C8DB?style=for-the-badge&logo=tauri&logoColor=white" alt="Tauri v2" />
  <img src="https://img.shields.io/badge/Platform-Windows%2010%20%2F%2011-0078D6?style=for-the-badge&logo=windows&logoColor=white" alt="Windows 10/11" />
</p>

</div>

---

## Why MPR?

Modern desktop media players shouldn't eat hundreds of megabytes of RAM just to play an MP3 or MKV. **MPR (Media Player Rust)** combines a native **Rust** backend with a sleek **Windows 11 Fluent** interface to deliver instant startup, audiophile-grade sound tools, and featherweight resource usage.

### Efficiency vs. Built-in Windows 11 Media Player

| Metric | MPR (Media Player Rust) | Windows 11 Media Player | Advantage |
| :--- | :---: | :---: | :--- |
| **RAM Usage** | **> 50% Less RAM** | Heavy UWP / WinUI runtime | Over **50% lower memory footprint** during playback & idle |
| **App Size** | **~4.8 MB** portable `.exe` | ~35+ MB package | **7× smaller footprint** than the built-in Windows 11 Media Player |
| **Startup Speed** | Instant native Rust binary | Noticeable UWP cold start | Zero bloat, zero background telemetry |
| **432 Hz Audio Tuning** | Built-in, FFT-verified (`432.008 Hz`) | Not available | Audiophile varispeed resampling without phase artifacts |

---

## Key Features

- **Real 432 Hz Audiophile Tuning**
  - One-click toggle in **Settings** and the **Equalizer** popover (with live `432 Hz` badge).
  - Exact `432 / 440` (`0.981818...`) varispeed resampling with `preservesPitch = false` — empirically verified via 16384-point FFT (`440.000 Hz` sine → **`432.008 Hz`**).
  - Smart `1x` speed guard: automatically protects pitch if playback speed is changed away from `1x`, and resumes `432 Hz` when returning to `1x`.
- **10-Band Web Audio Equalizer & Visualizer**
  - Custom 10-band EQ (`32 Hz` to `16 kHz`) with presets, stereo L/R balance, and real-time **Spectrum Bars** & **Waveform** visualizers.
- **Fluent Windows 11 Design (Smooth on Windows 10 & 11)**
  - Native Windows 11 Mica backdrop + smooth, zero-lag window dragging on Windows 10.
  - Dark & Light themes, **Always on Top** pin, **Compact Mini Player**, and **Fullscreen** mode.
- **Smart Subtitle Engine (Persian & Multilingual Ready)**
  - Supports `SRT`, `ASS`, `SSA`, and `VTT` with automatic matching subtitle discovery.
  - Automatic character-encoding detection (`UTF-8`, `Windows-1256`, `UTF-16`, etc. via `chardetng`) plus customizable font, size, color, and sync offset.
- **Full Library, Queue & Playlist Manager**
  - Automatic Music & Video folder scanning with embedded metadata & album art extraction (`lofty`).
  - Import & export `M3U`, `M3U8`, `PLS`, and `XSPF` playlists, Favorites, Recent history, and smart Resume Playback.
  - Drag & drop files/folders, OS *"Open with"* support, Network Stream URLs, and safe **Move to Recycle Bin** (`trash`).
- **Pro Playback Controls**
  - **A-B Loop Repeat**, frame-by-frame seek, playback speed (`0.25x` – `4x`), Video FX (brightness, contrast, saturation, hue, rotation), and one-click PNG **Screenshot Capture**.

---

## Download

Grab the latest pre-built Windows binary from the [**Releases**](https://github.com/PishiKuchulu/MediaPlayer-Rust/releases) page:

- **`MPR-Windows-x64-Portable.zip`** — Extract & run `MPR.exe` immediately (no installation required).
- **`MPR-x64.exe`** — Standalone portable executable.
- **`.exe` (NSIS) / `.msi`** — Standard Windows installers.

> **Requirement:** Windows 10 (1809+) or Windows 11 (64-bit) with Microsoft Edge WebView2 Runtime (pre-installed on Windows 11 and updated Windows 10).

---

## Keyboard Shortcuts

| Shortcut | Action | Shortcut | Action |
| :--- | :--- | :--- | :--- |
| `Space` / `K` | Play / Pause | `F` / `Double Click` | Toggle Fullscreen |
| `←` / `→` | Skip Back / Forward | `M` | Mute / Unmute |
| `↑` / `↓` | Volume Up / Down | `S` | Cycle Shuffle |
| `[` / `]` | Decrease / Increase Speed | `R` | Cycle Repeat (Off / All / One) |
| `Ctrl + O` | Open Media Files | `Ctrl + L` | Toggle Mini Player |
| `Esc` | Exit Fullscreen / Close Dialog | | |

---

## Tech Stack

- **Backend:** Rust (`tauri v2`, `lofty`, `chardetng`, `encoding_rs`, `walkdir`, `url`, `trash`, `window-vibrancy`)
- **Frontend:** TypeScript, Vite, Web Audio API, HTML5 Media Engine
- **Security:** Strict Content Security Policy (CSP), zero wildcard filesystem scope (per-file dynamic asset authorization), hardened playlist path canonicalization

---

## Build from Source

### Prerequisites
- [Node.js](https://nodejs.org/) `v20+`
- [Rust](https://rustup.rs/) `stable`
- Windows 10/11 SDK & MSVC Build Tools (or MinGW-w64)

### Commands

```bash
# 1. Clone the repository
git clone https://github.com/PishiKuchulu/MediaPlayer-Rust.git
cd MediaPlayer-Rust

# 2. Install frontend dependencies
npm ci

# 3. Run unit tests (Frontend + Rust Backend)
npm test
cargo test --manifest-path src-tauri/Cargo.toml --lib

# 4. Run in development mode
npx tauri dev

# 5. Build production Windows .exe & installers
npx tauri build
```

---

<div align="center">
  <sub>Built with ❤️ and 🦀 Rust — <strong>MPR (Media Player Rust)</strong></sub>
</div>
