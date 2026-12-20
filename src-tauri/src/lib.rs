use base64::Engine as _;
use lofty::file::{AudioFile, TaggedFileExt};
use lofty::prelude::Accessor;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager};
use url::Url;
use walkdir::WalkDir;

const MAX_SUBTITLE_BYTES: u64 = 10 * 1024 * 1024; // 10 MB safety cap
const MAX_ARTWORK_BYTES: usize = 5 * 1024 * 1024; // 5 MB safety cap
const MAX_PLAYLIST_BYTES: u64 = 5 * 1024 * 1024; // 5 MB safety cap
const MAX_SCREENSHOT_DATA_URL_BYTES: usize = 20 * 1024 * 1024; // 20 MB base64 cap
const MAX_SCREENSHOT_BYTES: usize = 15 * 1024 * 1024; // 15 MB decoded cap
const DEFAULT_SCAN_MAX_DEPTH: usize = 12;

const VIDEO_EXTS: &[&str] = &[
    "mp4", "m4v", "webm", "mkv", "mov", "avi", "wmv", "ogv", "3gp", "ts",
];
const AUDIO_EXTS: &[&str] = &[
    "mp3", "wav", "flac", "ogg", "m4a", "aac", "opus", "wma", "weba", "aiff", "aif",
];
const SUB_EXTS: &[&str] = &["srt", "vtt", "ass", "ssa"];
const PLAYLIST_EXTS: &[&str] = &["m3u", "m3u8", "pls", "xspf"];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaItem {
    pub path: String,
    pub title: String,
    pub file_name: String,
    pub media_type: String,
    pub extension: String,
    pub size_bytes: u64,
    pub folder_name: String,
    pub artist: Option<String>,
    pub album: Option<String>,
    pub album_artist: Option<String>,
    pub genre: Option<String>,
    pub year: Option<u32>,
    pub track_number: Option<u32>,
    pub duration_secs: Option<f64>,
    pub bitrate_kbps: Option<u32>,
    pub sample_rate_hz: Option<u32>,
    pub channels: Option<u8>,
    pub has_artwork: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanResult {
    pub items: Vec<MediaItem>,
    pub skipped_errors: usize,
    pub truncated_depth: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DefaultFolders {
    pub music: Option<String>,
    pub videos: Option<String>,
}

fn classify_extension(ext: &str) -> Option<&'static str> {
    let lower = ext.to_ascii_lowercase();
    if VIDEO_EXTS.contains(&lower.as_str()) {
        Some("video")
    } else if AUDIO_EXTS.contains(&lower.as_str()) {
        Some("audio")
    } else {
        None
    }
}

fn is_allowed_subtitle_ext(ext: &str) -> bool {
    let lower = ext.to_ascii_lowercase();
    SUB_EXTS.contains(&lower.as_str())
}

fn is_allowed_playlist_ext(ext: &str) -> bool {
    let lower = ext.to_ascii_lowercase();
    PLAYLIST_EXTS.contains(&lower.as_str())
}

fn strip_win_verbatim_prefix(p: &Path) -> PathBuf {
    let s = p.to_string_lossy();
    let clean = s.strip_prefix(r"\\?\").unwrap_or(&s);
    PathBuf::from(clean)
}

fn find_folder_artwork(media_path: &Path) -> Option<PathBuf> {
    let parent = media_path.parent()?;
    let candidates = [
        "cover.jpg",
        "cover.jpeg",
        "cover.png",
        "cover.webp",
        "folder.jpg",
        "folder.jpeg",
        "folder.png",
        "album.jpg",
        "album.png",
        "front.jpg",
        "front.png",
    ];
    for name in candidates {
        let p = parent.join(name);
        if p.is_file() {
            return Some(p);
        }
    }
    None
}

fn build_media_item(path: &Path) -> Option<MediaItem> {
    if !path.is_file() {
        return None;
    }
    let ext = path.extension()?.to_string_lossy().to_ascii_lowercase();
    let media_type = classify_extension(&ext)?;
    let file_name = path.file_name()?.to_string_lossy().to_string();
    let default_title = path
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| file_name.clone());
    let folder_name = path
        .parent()
        .and_then(|p| p.file_name())
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "Unknown Folder".to_string());
    let size_bytes = fs::metadata(path).map(|m| m.len()).unwrap_or(0);

    let mut title = default_title;
    let mut artist = None;
    let mut album = None;
    let mut album_artist = None;
    let mut genre = None;
    let mut year = None;
    let mut track_number = None;
    let mut duration_secs = None;
    let mut bitrate_kbps = None;
    let mut sample_rate_hz = None;
    let mut channels = None;
    let mut has_artwork = false;

    if media_type == "audio" {
        if let Ok(tagged) = lofty::read_from_path(path) {
            let props = tagged.properties();
            let dur = props.duration().as_secs_f64();
            if dur > 0.0 {
                duration_secs = Some(dur);
            }
            bitrate_kbps = props.audio_bitrate();
            sample_rate_hz = props.sample_rate();
            channels = props.channels();

            if let Some(tag) = tagged.primary_tag().or_else(|| tagged.first_tag()) {
                if let Some(t) = tag.title() {
                    let s = t.trim();
                    if !s.is_empty() {
                        title = s.to_string();
                    }
                }
                artist = tag.artist().map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
                album = tag.album().map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
                genre = tag.genre().map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
                year = tag.year();
                track_number = tag.track();
                if let Some(aa) = tag.get_string(&lofty::tag::ItemKey::AlbumArtist) {
                    let s = aa.trim();
                    if !s.is_empty() {
                        album_artist = Some(s.to_string());
                    }
                }
                has_artwork = !tag.pictures().is_empty();
            }
        }
        if !has_artwork {
            has_artwork = find_folder_artwork(path).is_some();
        }
    }

    Some(MediaItem {
        path: path.to_string_lossy().to_string(),
        title,
        file_name,
        media_type: media_type.to_string(),
        extension: ext,
        size_bytes,
        folder_name,
        artist,
        album,
        album_artist,
        genre,
        year,
        track_number,
        duration_secs,
        bitrate_kbps,
        sample_rate_hz,
        channels,
        has_artwork,
    })
}

/// Authorizes ONLY an individual validated media file on the Tauri asset protocol scope.
/// Never grants blanket directory scope (Resolves AUD-014).
fn authorize_media_file(app: &AppHandle, path: &Path) -> bool {
    if !path.is_file() {
        return false;
    }
    let ext = match path.extension().and_then(|e| e.to_str()) {
        Some(e) => e,
        None => return false,
    };
    if classify_extension(ext).is_none() {
        return false;
    }
    app.asset_protocol_scope().allow_file(path).is_ok()
}

#[tauri::command]
fn get_file_info(app: AppHandle, path: String) -> Result<MediaItem, String> {
    let p = Path::new(&path);
    let item = build_media_item(p)
        .ok_or_else(|| format!("Unsupported or unreadable media file: {path}"))?;
    authorize_media_file(&app, p);
    Ok(item)
}

#[tauri::command]
fn authorize_media_paths(app: AppHandle, paths: Vec<String>) -> usize {
    // Strictly authorizes ONLY individual existing media files (never directories — resolves AUD-014).
    let mut count = 0;
    for raw in paths {
        if authorize_media_file(&app, Path::new(&raw)) {
            count += 1;
        }
    }
    count
}

fn scan_media_folder_inner(root: &Path, max_depth: usize) -> Result<ScanResult, String> {
    if !root.exists() || !root.is_dir() {
        return Err(format!("Folder does not exist: {}", root.display()));
    }

    let mut items: Vec<MediaItem> = Vec::new();
    let mut skipped_errors: usize = 0;
    let mut truncated_depth = false;

    for entry_res in WalkDir::new(root)
        .max_depth(max_depth + 1)
        .follow_links(false)
        .into_iter()
    {
        match entry_res {
            Ok(entry) => {
                if entry.depth() > max_depth {
                    truncated_depth = true;
                    continue;
                }
                if entry.file_type().is_file() {
                    if let Some(item) = build_media_item(entry.path()) {
                        items.push(item);
                    }
                }
            }
            Err(_) => {
                skipped_errors += 1;
            }
        }
    }

    items.sort_by(|a, b| a.title.to_lowercase().cmp(&b.title.to_lowercase()));
    Ok(ScanResult {
        items,
        skipped_errors,
        truncated_depth,
    })
}

#[tauri::command]
fn scan_media_folder(
    app: AppHandle,
    path: String,
    max_depth: Option<usize>,
) -> Result<ScanResult, String> {
    let root = Path::new(&path);
    let depth = max_depth.unwrap_or(DEFAULT_SCAN_MAX_DEPTH).clamp(1, 32);
    let result = scan_media_folder_inner(root, depth)?;
    // Authorize ONLY the discovered media files individually — never expose non-media sibling files (AUD-014)
    for item in &result.items {
        authorize_media_file(&app, Path::new(&item.path));
    }
    Ok(result)
}

#[tauri::command]
fn get_default_media_folders() -> DefaultFolders {
    let music = dirs::audio_dir()
        .filter(|p| p.exists())
        .map(|p| p.to_string_lossy().to_string());
    let videos = dirs::video_dir()
        .filter(|p| p.exists())
        .map(|p| p.to_string_lossy().to_string());
    DefaultFolders { music, videos }
}

#[tauri::command]
fn get_media_artwork(path: String) -> Option<String> {
    let p = Path::new(&path);
    if !p.is_file() {
        return None;
    }
    let ext = p.extension().and_then(|e| e.to_str())?;
    classify_extension(ext)?;

    // 1. Embedded artwork via lofty
    if let Ok(tagged) = lofty::read_from_path(p) {
        if let Some(tag) = tagged.primary_tag().or_else(|| tagged.first_tag()) {
            if let Some(pic) = tag.pictures().first() {
                if pic.data().len() <= MAX_ARTWORK_BYTES {
                    let mime = pic
                        .mime_type()
                        .map(|m| m.as_str())
                        .unwrap_or("image/jpeg");
                    let b64 = base64::engine::general_purpose::STANDARD.encode(pic.data());
                    return Some(format!("data:{mime};base64,{b64}"));
                }
            }
        }
    }

    // 2. Folder artwork fallback (cover.jpg, folder.png, etc.)
    if let Some(art_path) = find_folder_artwork(p) {
        if let Ok(meta) = fs::metadata(&art_path) {
            if meta.len() as usize <= MAX_ARTWORK_BYTES {
                if let Ok(bytes) = fs::read(&art_path) {
                    let mime = match art_path
                        .extension()
                        .and_then(|e| e.to_str())
                        .map(|e| e.to_ascii_lowercase())
                        .as_deref()
                    {
                        Some("png") => "image/png",
                        Some("webp") => "image/webp",
                        Some("bmp") => "image/bmp",
                        _ => "image/jpeg",
                    };
                    let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
                    return Some(format!("data:{mime};base64,{b64}"));
                }
            }
        }
    }

    None
}

// ============================================================================
// Subtitle Decoding & Spec-Compliant WebVTT Conversion (Resolves AUD-003, AUD-015)
// ============================================================================

fn detect_legacy_encoding(bytes: &[u8]) -> &'static encoding_rs::Encoding {
    let mut detector = chardetng::EncodingDetector::new();
    detector.feed(bytes, true);
    let guessed = detector.guess(None, true);
    if guessed == encoding_rs::WINDOWS_1256 || guessed == encoding_rs::WINDOWS_1252 {
        return guessed;
    }

    // If chardetng returned another single-byte encoding on short samples,
    // check for Persian-exclusive CP1256 bytes (پ 0x81, چ 0x8D, ژ 0x8E, گ 0x90, ک 0x98)
    // and Arabic range 0xC1..=0xDA without Western Latin lowercase cues.
    let has_persian_exclusive = bytes
        .iter()
        .any(|&b| matches!(b, 0x81 | 0x8D | 0x8E | 0x90 | 0x98));
    if has_persian_exclusive {
        return encoding_rs::WINDOWS_1256;
    }

    guessed
}

fn decode_subtitle_bytes(bytes: &[u8], encoding_hint: Option<&str>) -> String {
    let hint = encoding_hint.unwrap_or("auto").to_ascii_lowercase();
    match hint.as_str() {
        "utf-8" | "utf8" => {
            let clean = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(bytes);
            String::from_utf8_lossy(clean).into_owned()
        }
        "windows-1256" | "cp1256" | "persian" => {
            let (decoded, _, _) = encoding_rs::WINDOWS_1256.decode(bytes);
            decoded.into_owned()
        }
        "windows-1252" | "cp1252" | "latin1" => {
            let (decoded, _, _) = encoding_rs::WINDOWS_1252.decode(bytes);
            decoded.into_owned()
        }
        "utf-16le" => {
            let clean = bytes.strip_prefix(&[0xFF, 0xFE]).unwrap_or(bytes);
            let (decoded, _, _) = encoding_rs::UTF_16LE.decode(clean);
            decoded.into_owned()
        }
        "utf-16be" => {
            let clean = bytes.strip_prefix(&[0xFE, 0xFF]).unwrap_or(bytes);
            let (decoded, _, _) = encoding_rs::UTF_16BE.decode(clean);
            decoded.into_owned()
        }
        _ => {
            if let Some(clean) = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]) {
                return String::from_utf8_lossy(clean).into_owned();
            }
            if let Some(clean) = bytes.strip_prefix(&[0xFF, 0xFE]) {
                let (decoded, _, _) = encoding_rs::UTF_16LE.decode(clean);
                return decoded.into_owned();
            }
            if let Some(clean) = bytes.strip_prefix(&[0xFE, 0xFF]) {
                let (decoded, _, _) = encoding_rs::UTF_16BE.decode(clean);
                return decoded.into_owned();
            }
            if let Ok(utf8) = std::str::from_utf8(bytes) {
                return utf8.to_string();
            }
            let enc = detect_legacy_encoding(bytes);
            let (decoded, _, _) = enc.decode(bytes);
            decoded.into_owned()
        }
    }
}

fn parse_timestamp_ms(raw: &str) -> Option<i64> {
    let s = raw.trim();
    let parts: Vec<&str> = s.split(':').collect();
    if parts.len() != 2 && parts.len() != 3 {
        return None;
    }

    let (h, m, sec_str) = if parts.len() == 3 {
        (
            parts[0].trim().parse::<i64>().ok()?,
            parts[1].trim().parse::<i64>().ok()?,
            parts[2].trim(),
        )
    } else {
        (0i64, parts[0].trim().parse::<i64>().ok()?, parts[1].trim())
    };

    if !(0..=999).contains(&h) || !(0..=59).contains(&m) {
        return None;
    }

    let (sec_part, frac_part) = if let Some((a, b)) = sec_str.split_once(',') {
        (a, b)
    } else if let Some((a, b)) = sec_str.split_once('.') {
        (a, b)
    } else {
        (sec_str, "000")
    };

    let sec: i64 = sec_part.parse().ok()?;
    if !(0..=59).contains(&sec) {
        return None;
    }

    let digits: String = frac_part.chars().take_while(|c| c.is_ascii_digit()).collect();
    let ms: i64 = match digits.len() {
        0 => 0,
        1 => digits.parse::<i64>().ok()? * 100,
        2 => digits.parse::<i64>().ok()? * 10,
        _ => digits[..3].parse::<i64>().ok()?,
    };

    Some(((h * 3600 + m * 60 + sec) * 1000) + ms)
}

fn format_vtt_timestamp(total_ms: i64) -> String {
    let clamped = total_ms.max(0);
    let hours = clamped / 3_600_000;
    let minutes = (clamped % 3_600_000) / 60_000;
    let seconds = (clamped % 60_000) / 1000;
    let millis = clamped % 1000;
    format!("{:02}:{:02}:{:02}.{:03}", hours, minutes, seconds, millis)
}

enum TimingParseResult {
    NotTiming,
    ShiftedOut,
    Valid(String),
}

fn parse_cue_timing_line(line: &str, delay_ms: i64) -> TimingParseResult {
    let trimmed = line.trim();
    let Some((left, right_all)) = trimmed.split_once("-->") else {
        return TimingParseResult::NotTiming;
    };
    let Some(start_ms) = parse_timestamp_ms(left) else {
        return TimingParseResult::NotTiming;
    };
    let right_trimmed = right_all.trim();
    let mut right_iter = right_trimmed.split_whitespace();
    let Some(end_token) = right_iter.next() else {
        return TimingParseResult::NotTiming;
    };
    let Some(end_ms) = parse_timestamp_ms(end_token) else {
        return TimingParseResult::NotTiming;
    };
    let settings: Vec<&str> = right_iter.collect();

    let adj_start = (start_ms + delay_ms).max(0);
    let adj_end = end_ms + delay_ms;
    if adj_end <= adj_start {
        return TimingParseResult::ShiftedOut;
    }

    let s = format_vtt_timestamp(adj_start);
    let e = format_vtt_timestamp(adj_end);
    if settings.is_empty() {
        TimingParseResult::Valid(format!("{s} --> {e}"))
    } else {
        TimingParseResult::Valid(format!("{s} --> {e} {}", settings.join(" ")))
    }
}

fn sanitize_vtt_payload_line(line: &str) -> String {
    line.replace("-->", "--&gt;")
}

fn transform_cue_blocks(normalized: &str, delay_ms: i64, prepend_header: bool) -> String {
    let mut out = if prepend_header {
        String::from("WEBVTT\n\n")
    } else {
        String::new()
    };

    for block in normalized.split("\n\n") {
        let lines: Vec<&str> = block.lines().collect();
        if lines.is_empty() {
            continue;
        }
        let mut block_out = Vec::with_capacity(lines.len());
        let mut drop_block = false;
        for line in lines {
            match parse_cue_timing_line(line, delay_ms) {
                TimingParseResult::Valid(timing) => block_out.push(timing),
                TimingParseResult::ShiftedOut => {
                    drop_block = true;
                    break;
                }
                TimingParseResult::NotTiming => {
                    block_out.push(sanitize_vtt_payload_line(line));
                }
            }
        }
        if !drop_block && !block_out.is_empty() {
            out.push_str(&block_out.join("\n"));
            out.push_str("\n\n");
        }
    }
    out
}

fn srt_to_vtt(input: &str, delay_ms: i64) -> String {
    let normalized = input.replace("\r\n", "\n").replace('\r', "\n");
    transform_cue_blocks(&normalized, delay_ms, true)
}

fn normalize_vtt(input: &str, delay_ms: i64) -> String {
    let normalized = input.replace("\r\n", "\n").replace('\r', "\n");
    let has_header = normalized.trim_start().starts_with("WEBVTT");
    transform_cue_blocks(&normalized, delay_ms, !has_header)
}

fn strip_ass_tags(text: &str) -> String {
    let mut result = String::with_capacity(text.len());
    let chars: Vec<char> = text.chars().collect();
    let mut i = 0;
    while i < chars.len() {
        if chars[i] == '{' {
            if let Some(rel_close) = chars[i + 1..].iter().position(|&c| c == '}') {
                i += rel_close + 2;
                continue;
            }
        }
        result.push(chars[i]);
        i += 1;
    }
    result
        .replace("\\N", "\n")
        .replace("\\n", "\n")
        .replace("\\h", "\u{00A0}")
}

fn ass_to_vtt(input: &str, delay_ms: i64) -> String {
    let normalized = input.replace("\r\n", "\n").replace('\r', "\n");
    let mut start_idx: usize = 1;
    let mut end_idx: usize = 2;
    let mut text_idx: usize = 9;
    let mut total_fields: usize = 10;
    let mut in_events = false;

    let mut cues: Vec<(i64, i64, String)> = Vec::new();

    for line in normalized.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with('[') && trimmed.ends_with(']') {
            in_events = trimmed.eq_ignore_ascii_case("[Events]");
            continue;
        }
        if in_events {
            if let Some(fmt) = trimmed
                .strip_prefix("Format:")
                .or_else(|| trimmed.strip_prefix("format:"))
            {
                let cols: Vec<String> = fmt
                    .split(',')
                    .map(|c| c.trim().to_ascii_lowercase())
                    .collect();
                if let (Some(si), Some(ei), Some(ti)) = (
                    cols.iter().position(|c| c == "start"),
                    cols.iter().position(|c| c == "end"),
                    cols.iter().position(|c| c == "text"),
                ) {
                    start_idx = si;
                    end_idx = ei;
                    text_idx = ti;
                    total_fields = cols.len();
                }
                continue;
            }
        }

        if trimmed.len() >= 9 && trimmed[..9].eq_ignore_ascii_case("dialogue:") {
            let rest = &trimmed[9..];
            let fields: Vec<&str> = rest.splitn(total_fields, ',').collect();
            if fields.len() > text_idx && fields.len() > start_idx && fields.len() > end_idx {
                if let (Some(s_ms), Some(e_ms)) = (
                    parse_timestamp_ms(fields[start_idx]),
                    parse_timestamp_ms(fields[end_idx]),
                ) {
                    let adj_start = (s_ms + delay_ms).max(0);
                    let adj_end = e_ms + delay_ms;
                    // Drop cues shifted entirely before t=0 (Resolves AUD-015)
                    if adj_end <= adj_start {
                        continue;
                    }
                    let text = sanitize_vtt_payload_line(&strip_ass_tags(fields[text_idx]))
                        .trim()
                        .to_string();
                    if !text.is_empty() {
                        cues.push((adj_start, adj_end, text));
                    }
                }
            }
        }
    }

    cues.sort_by_key(|(s, e, _)| (*s, *e));

    let mut out = String::from("WEBVTT\n\n");
    for (s_ms, e_ms, text) in cues {
        out.push_str(&format!(
            "{} --> {}\n{}\n\n",
            format_vtt_timestamp(s_ms),
            format_vtt_timestamp(e_ms),
            text
        ));
    }
    out
}

fn load_subtitle_as_vtt_inner(
    path: &Path,
    encoding: Option<&str>,
    delay_ms: i64,
) -> Result<String, String> {
    if !path.is_file() {
        return Err(format!("Subtitle file not found: {}", path.display()));
    }
    let ext = path
        .extension()
        .map(|e| e.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();
    if !is_allowed_subtitle_ext(&ext) {
        return Err(format!(
            "Unsupported subtitle format '.{ext}'. Allowed: .srt, .vtt, .ass, .ssa"
        ));
    }

    let meta = fs::metadata(path).map_err(|e| format!("Failed to stat subtitle file: {e}"))?;
    if meta.len() > MAX_SUBTITLE_BYTES {
        return Err(format!(
            "Subtitle file exceeds maximum allowed size of 10 MB ({} bytes)",
            meta.len()
        ));
    }

    let bytes = fs::read(path).map_err(|e| format!("Failed to read subtitle file: {e}"))?;
    let text = decode_subtitle_bytes(&bytes, encoding);

    if ext == "vtt" {
        Ok(normalize_vtt(&text, delay_ms))
    } else if ext == "ass" || ext == "ssa" {
        Ok(ass_to_vtt(&text, delay_ms))
    } else {
        Ok(srt_to_vtt(&text, delay_ms))
    }
}

#[tauri::command]
fn load_subtitle_as_vtt(
    path: String,
    encoding: Option<String>,
    delay_ms: Option<i64>,
) -> Result<String, String> {
    load_subtitle_as_vtt_inner(Path::new(&path), encoding.as_deref(), delay_ms.unwrap_or(0))
}

#[tauri::command]
fn find_matching_subtitle(media_path: String) -> Option<String> {
    let p = Path::new(&media_path);
    let parent = p.parent()?;
    let stem = p.file_stem()?.to_string_lossy();
    let candidates = [
        format!("{stem}.vtt"),
        format!("{stem}.srt"),
        format!("{stem}.fa.srt"),
        format!("{stem}.fa.vtt"),
        format!("{stem}.en.srt"),
        format!("{stem}.en.vtt"),
        format!("{stem}.ass"),
        format!("{stem}.ssa"),
    ];
    for name in candidates {
        let candidate = parent.join(name);
        if candidate.is_file() {
            return Some(candidate.to_string_lossy().to_string());
        }
    }
    None
}

// ============================================================================
// Playlist Import / Export (.m3u, .m3u8, .pls, .xspf) (Resolves AUD-014, AUD-015)
// ============================================================================

fn parse_playlist_paths(playlist_path: &Path, content: &str) -> Vec<PathBuf> {
    let base_dir = playlist_path.parent().unwrap_or_else(|| Path::new("."));
    let canon_base = fs::canonicalize(base_dir).ok();
    let ext = playlist_path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_default();

    let mut raw_entries: Vec<String> = Vec::new();

    if ext == "pls" {
        for line in content.lines() {
            let t = line.trim();
            if let Some((k, v)) = t.split_once('=') {
                if k.len() >= 4 && k[..4].eq_ignore_ascii_case("file") {
                    let val = v.trim();
                    if !val.is_empty() {
                        raw_entries.push(val.to_string());
                    }
                }
            }
        }
    } else if ext == "xspf" {
        let mut rest = content;
        while let Some(start) = rest.find("<location>") {
            let after = &rest[start + 10..];
            if let Some(end) = after.find("</location>") {
                let loc = after[..end]
                    .trim()
                    .replace("&amp;", "&")
                    .replace("&lt;", "<")
                    .replace("&gt;", ">")
                    .replace("&quot;", "\"")
                    .replace("&apos;", "'");
                if !loc.is_empty() {
                    raw_entries.push(loc);
                }
                rest = &after[end + 11..];
            } else {
                break;
            }
        }
    } else {
        for line in content.lines() {
            let t = line.trim();
            if t.is_empty() || t.starts_with('#') {
                continue;
            }
            raw_entries.push(t.to_string());
        }
    }

    let mut resolved = Vec::new();
    for entry in raw_entries {
        if entry.starts_with("http://") || entry.starts_with("https://") {
            continue;
        }
        // RFC-3986 file:// URI decoding (handles #, %, spaces, UTF-8 Persian filenames)
        let candidate_path = if entry.starts_with("file://") {
            match Url::parse(&entry).ok().and_then(|u| u.to_file_path().ok()) {
                Some(fp) => fp,
                None => continue,
            }
        } else {
            PathBuf::from(&entry)
        };

        let is_relative = !candidate_path.is_absolute();
        // Block relative parent-directory traversal (.. — Resolves AUD-015)
        if is_relative
            && candidate_path
                .components()
                .any(|c| matches!(c, Component::ParentDir))
        {
            continue;
        }

        let full = if is_relative {
            base_dir.join(&candidate_path)
        } else {
            candidate_path
        };

        if let Ok(canon) = fs::canonicalize(&full) {
            if is_relative {
                if let Some(ref cb) = canon_base {
                    if !canon.starts_with(cb) {
                        continue;
                    }
                }
            }
            resolved.push(strip_win_verbatim_prefix(&canon));
        }
    }
    resolved
}

#[tauri::command]
fn import_playlist(app: AppHandle, path: String) -> Result<Vec<MediaItem>, String> {
    let p = Path::new(&path);
    if !p.is_file() {
        return Err(format!("Playlist not found: {path}"));
    }
    let ext = p
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or_default();
    if !is_allowed_playlist_ext(ext) {
        return Err(format!("Unsupported playlist format '.{ext}'"));
    }
    let meta = fs::metadata(p).map_err(|e| format!("Failed to read playlist: {e}"))?;
    if meta.len() > MAX_PLAYLIST_BYTES {
        return Err("Playlist file exceeds 5 MB limit".to_string());
    }
    let bytes = fs::read(p).map_err(|e| format!("Failed to read playlist: {e}"))?;
    let text = decode_subtitle_bytes(&bytes, Some("auto"));
    let paths = parse_playlist_paths(p, &text);

    let mut items = Vec::new();
    for media_p in paths {
        if let Some(item) = build_media_item(&media_p) {
            authorize_media_file(&app, &media_p);
            items.push(item);
        }
    }
    Ok(items)
}

fn format_playlist_export(format: &str, name: &str, items: &[MediaItem]) -> String {
    match format.to_ascii_lowercase().as_str() {
        "pls" => {
            let mut out = String::from("[playlist]\n");
            for (i, it) in items.iter().enumerate() {
                let idx = i + 1;
                out.push_str(&format!("File{idx}={}\n", it.path));
                out.push_str(&format!("Title{idx}={}\n", it.title));
                let dur = it.duration_secs.map(|d| d.round() as i64).unwrap_or(-1);
                out.push_str(&format!("Length{idx}={dur}\n"));
            }
            out.push_str(&format!("NumberOfEntries={}\nVersion=2\n", items.len()));
            out
        }
        "xspf" => {
            let xml_esc = |s: &str| {
                s.replace('&', "&amp;")
                    .replace('<', "&lt;")
                    .replace('>', "&gt;")
                    .replace('"', "&quot;")
            };
            let mut out = String::from(
                "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<playlist version=\"1\" xmlns=\"http://xspf.org/ns/0/\">\n",
            );
            out.push_str(&format!(
                "  <title>{}</title>\n  <trackList>\n",
                xml_esc(name)
            ));
            for it in items {
                // RFC-3986 compliant file:/// URI encoding (Resolves AUD-015)
                let loc = Url::from_file_path(&it.path)
                    .map(|u| u.to_string())
                    .unwrap_or_else(|_| it.path.clone());
                out.push_str("    <track>\n");
                out.push_str(&format!("      <location>{}</location>\n", xml_esc(&loc)));
                out.push_str(&format!("      <title>{}</title>\n", xml_esc(&it.title)));
                if let Some(ref artist) = it.artist {
                    out.push_str(&format!(
                        "      <creator>{}</creator>\n",
                        xml_esc(artist)
                    ));
                }
                out.push_str("    </track>\n");
            }
            out.push_str("  </trackList>\n</playlist>\n");
            out
        }
        _ => {
            let mut out = String::from("#EXTM3U\n");
            for it in items {
                let dur = it.duration_secs.map(|d| d.round() as i64).unwrap_or(-1);
                let label = match &it.artist {
                    Some(a) => format!("{a} - {}", it.title),
                    None => it.title.clone(),
                };
                out.push_str(&format!("#EXTINF:{dur},{label}\n{}\n", it.path));
            }
            out
        }
    }
}

#[tauri::command]
fn export_playlist(path: String, name: String, items: Vec<MediaItem>) -> Result<String, String> {
    let p = Path::new(&path);
    let ext = p
        .extension()
        .and_then(|e| e.to_str())
        .ok_or_else(|| "Export path must have a playlist extension (.m3u8, .m3u, .pls, .xspf)".to_string())?;
    if !is_allowed_playlist_ext(ext) {
        return Err(format!(
            "Refusing to write unsupported playlist extension '.{ext}'. Allowed: .m3u8, .m3u, .pls, .xspf"
        ));
    }
    let content = format_playlist_export(ext, &name, &items);
    fs::write(p, content.as_bytes()).map_err(|e| format!("Failed to export playlist: {e}"))?;
    Ok(path)
}

// ============================================================================
// OS Integration: CLI Args, Explorer Reveal, Recycle Bin Delete, Screenshots, Theme
// ============================================================================

struct PendingOpenFiles(Mutex<Vec<MediaItem>>);

fn push_pending_open_files(app: &AppHandle, items: Vec<MediaItem>) -> bool {
    if items.is_empty() {
        return false;
    }
    let state = app.state::<PendingOpenFiles>();
    let mut guard = state.0.lock().unwrap_or_else(|e| e.into_inner());
    let mut added = false;
    for item in items {
        if !guard.iter().any(|existing| existing.path == item.path) {
            guard.push(item);
            added = true;
        }
    }
    added
}

fn collect_media_items_from_args<I, S>(app: &AppHandle, args: I) -> Vec<MediaItem>
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    let mut items = Vec::new();
    for arg in args {
        let raw = arg.as_ref().trim();
        if raw.is_empty() || raw.starts_with('-') {
            continue;
        }
        let p = Path::new(raw);
        if let Some(item) = build_media_item(p) {
            authorize_media_file(app, p);
            items.push(item);
        }
    }
    items
}

#[tauri::command]
fn get_startup_files(app: AppHandle) -> Vec<MediaItem> {
    let state = app.state::<PendingOpenFiles>();
    let mut guard = state.0.lock().unwrap_or_else(|e| e.into_inner());
    std::mem::take(&mut *guard)
}

#[cfg(target_os = "windows")]
fn run_reg_add(args: &[&str]) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let status = std::process::Command::new("reg.exe")
        .args(args)
        .creation_flags(CREATE_NO_WINDOW)
        .status()
        .map_err(|e| format!("Failed to launch reg.exe: {e}"))?;
    if !status.success() {
        return Err(format!("reg.exe exited with status {status}"));
    }
    Ok(())
}

/// Registers MPR as a media handler in HKCU (no Administrator privileges required).
/// Makes MPR appear in Windows "Open with" and Settings -> Default Apps even for Portable builds.
#[tauri::command]
fn register_file_associations() -> Result<String, String> {
    #[cfg(target_os = "windows")]
    {
        let exe = std::env::current_exe()
            .map_err(|e| format!("Cannot resolve current executable path: {e}"))?;
        let exe_clean = strip_win_verbatim_prefix(&exe);
        let exe_str = exe_clean.to_string_lossy().to_string();
        let exe_name = exe_clean
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("MPR.exe")
            .to_string();
        let open_cmd = format!("\"{exe_str}\" \"%1\"");
        let icon_val = format!("\"{exe_str}\",0");

        // 1. ProgID: HKCU\Software\Classes\MPR.MediaFile
        run_reg_add(&[
            "add",
            r"HKCU\Software\Classes\MPR.MediaFile",
            "/ve",
            "/t",
            "REG_SZ",
            "/d",
            "MPR Media File",
            "/f",
        ])?;
        run_reg_add(&[
            "add",
            r"HKCU\Software\Classes\MPR.MediaFile\DefaultIcon",
            "/ve",
            "/t",
            "REG_SZ",
            "/d",
            &icon_val,
            "/f",
        ])?;
        run_reg_add(&[
            "add",
            r"HKCU\Software\Classes\MPR.MediaFile\shell\open",
            "/v",
            "MultiSelectModel",
            "/t",
            "REG_SZ",
            "/d",
            "Player",
            "/f",
        ])?;
        run_reg_add(&[
            "add",
            r"HKCU\Software\Classes\MPR.MediaFile\shell\open\command",
            "/ve",
            "/t",
            "REG_SZ",
            "/d",
            &open_cmd,
            "/f",
        ])?;

        // 2. Applications\<exeName>
        let app_key = format!(r"HKCU\Software\Classes\Applications\{exe_name}");
        run_reg_add(&[
            "add",
            &app_key,
            "/v",
            "FriendlyAppName",
            "/t",
            "REG_SZ",
            "/d",
            "MPR (Media Player Rust)",
            "/f",
        ])?;
        let app_open_key = format!(r"{app_key}\shell\open");
        run_reg_add(&[
            "add",
            &app_open_key,
            "/v",
            "MultiSelectModel",
            "/t",
            "REG_SZ",
            "/d",
            "Player",
            "/f",
        ])?;
        let app_cmd_key = format!(r"{app_key}\shell\open\command");
        run_reg_add(&[
            "add",
            &app_cmd_key,
            "/ve",
            "/t",
            "REG_SZ",
            "/d",
            &open_cmd,
            "/f",
        ])?;

        // 3. Capabilities + RegisteredApplications (appears in Windows Default Apps)
        let cap_key = r"HKCU\Software\Clients\Media\MPR\Capabilities";
        run_reg_add(&[
            "add",
            cap_key,
            "/v",
            "ApplicationName",
            "/t",
            "REG_SZ",
            "/d",
            "MPR (Media Player Rust)",
            "/f",
        ])?;
        run_reg_add(&[
            "add",
            cap_key,
            "/v",
            "ApplicationDescription",
            "/t",
            "REG_SZ",
            "/d",
            "Ultra-lightweight Rust Media Player with 432 Hz tuning and 10-band EQ",
            "/f",
        ])?;
        run_reg_add(&[
            "add",
            r"HKCU\Software\RegisteredApplications",
            "/v",
            "MPR",
            "/t",
            "REG_SZ",
            "/d",
            r"Software\Clients\Media\MPR\Capabilities",
            "/f",
        ])?;

        // 4. Register all supported audio & video extensions
        let assoc_key = r"HKCU\Software\Clients\Media\MPR\Capabilities\FileAssociations";
        let mut count = 0usize;
        for ext in AUDIO_EXTS.iter().chain(VIDEO_EXTS.iter()) {
            let dot_ext = format!(".{ext}");
            let open_with_key = format!(r"HKCU\Software\Classes\{dot_ext}\OpenWithProgids");
            run_reg_add(&[
                "add",
                &open_with_key,
                "/v",
                "MPR.MediaFile",
                "/t",
                "REG_NONE",
                "/f",
            ])?;
            run_reg_add(&[
                "add",
                assoc_key,
                "/v",
                &dot_ext,
                "/t",
                "REG_SZ",
                "/d",
                "MPR.MediaFile",
                "/f",
            ])?;
            count += 1;
        }

        // 5. Notify Windows Explorer of association changes
        #[link(name = "shell32")]
        extern "system" {
            fn SHChangeNotify(
                w_event_id: i32,
                u_flags: u32,
                dw_item1: *const std::ffi::c_void,
                dw_item2: *const std::ffi::c_void,
            );
        }
        unsafe {
            // SHCNE_ASSOCCHANGED = 0x08000000, SHCNF_IDLIST = 0x0000
            SHChangeNotify(0x0800_0000, 0x0000, std::ptr::null(), std::ptr::null());
        }

        return Ok(format!(
            "Registered {count} audio & video formats in Windows for MPR"
        ));
    }
    #[cfg(not(target_os = "windows"))]
    {
        Ok("File association registration is only supported on Windows".to_string())
    }
}

#[tauri::command]
fn open_default_apps_settings() -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer.exe")
            .arg("ms-settings:defaultapps")
            .spawn()
            .map_err(|e| format!("Failed to open Windows Default Apps: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
fn reveal_in_explorer(path: String) -> Result<(), String> {
    let p = Path::new(&path);
    if !p.exists() {
        return Err(format!("Path does not exist: {path}"));
    }
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        let canon = fs::canonicalize(p)
            .map(|c| strip_win_verbatim_prefix(&c))
            .unwrap_or_else(|_| p.to_path_buf());
        let escaped = canon.to_string_lossy().replace('"', "");
        std::process::Command::new("explorer.exe")
            .raw_arg(format!("/select,\"{escaped}\""))
            .spawn()
            .map_err(|e| format!("Failed to open Explorer: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
fn delete_media_file(path: String) -> Result<(), String> {
    let p = Path::new(&path);
    if !p.is_file() {
        return Err(format!("File not found: {path}"));
    }
    let ext = p
        .extension()
        .and_then(|e| e.to_str())
        .ok_or_else(|| "Refusing to delete file without extension".to_string())?;
    if classify_extension(ext).is_none() {
        return Err("Refusing to delete non-media file".to_string());
    }
    // Move safely to OS Recycle Bin rather than permanent unlink (Resolves AUD-014)
    trash::delete(p).map_err(|e| format!("Failed to move file to Recycle Bin: {e}"))
}

#[tauri::command]
fn save_screenshot(
    data_url: String,
    base_name: String,
    format: String,
) -> Result<String, String> {
    if data_url.len() > MAX_SCREENSHOT_DATA_URL_BYTES {
        return Err("Screenshot payload exceeds 20 MB limit".to_string());
    }
    let (_, b64) = data_url
        .split_once(',')
        .ok_or_else(|| "Invalid screenshot data URL".to_string())?;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(b64)
        .map_err(|e| format!("Invalid screenshot base64: {e}"))?;
    if bytes.len() > MAX_SCREENSHOT_BYTES {
        return Err("Decoded screenshot exceeds 15 MB limit".to_string());
    }

    let ext = if format.eq_ignore_ascii_case("jpeg") || format.eq_ignore_ascii_case("jpg") {
        "jpg"
    } else {
        "png"
    };

    let safe_base: String = base_name
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || c == ' ' || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .take(64)
        .collect::<String>()
        .trim()
        .to_string();
    let stem = if safe_base.is_empty() {
        "screenshot".to_string()
    } else {
        safe_base
    };

    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);

    let out_dir = dirs::picture_dir()
        .or_else(dirs::desktop_dir)
        .unwrap_or_else(|| PathBuf::from("."))
        .join("MPR Screenshots");
    fs::create_dir_all(&out_dir)
        .map_err(|e| format!("Failed to create screenshots directory: {e}"))?;

    let out_path = out_dir.join(format!("{stem}_{ts}.{ext}"));
    fs::write(&out_path, bytes).map_err(|e| format!("Failed to save screenshot: {e}"))?;
    Ok(out_path.to_string_lossy().to_string())
}

/// Applies native Windows 11 Mica when supported (Build >= 22000).
/// Intentionally avoids Windows 10 `apply_acrylic` because Win10 DWM Acrylic causes severe
/// slow-motion window dragging lag. Returns `true` if Mica is active, `false` for fast solid Fluent surface.
#[tauri::command]
fn apply_window_theme(window: tauri::WebviewWindow, dark: bool) -> Result<bool, String> {
    let tauri_theme = if dark {
        tauri::Theme::Dark
    } else {
        tauri::Theme::Light
    };
    let _ = window.set_theme(Some(tauri_theme));

    #[cfg(target_os = "windows")]
    {
        let _ = window_vibrancy::clear_acrylic(&window);
        let _ = window_vibrancy::clear_mica(&window);
        let mica_active = window_vibrancy::apply_mica(&window, Some(dark)).is_ok();
        return Ok(mica_active);
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (&window, dark);
        Ok(false)
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(PendingOpenFiles(Mutex::new(Vec::new())))
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            let items = collect_media_items_from_args(app, argv.iter().skip(1));
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
            if push_pending_open_files(app, items) {
                let _ = app.emit("mpr://open-files", ());
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let startup_items =
                collect_media_items_from_args(app.handle(), std::env::args().skip(1));
            push_pending_open_files(app.handle(), startup_items);

            if let Some(window) = app.get_webview_window("main") {
                let _ = window.set_theme(Some(tauri::Theme::Dark));
                #[cfg(target_os = "windows")]
                {
                    // Apply Mica ONLY on Windows 11+; never apply Win10 Acrylic (prevents drag lag)
                    let _ = window_vibrancy::apply_mica(&window, Some(true));
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_file_info,
            authorize_media_paths,
            scan_media_folder,
            get_default_media_folders,
            get_media_artwork,
            load_subtitle_as_vtt,
            find_matching_subtitle,
            import_playlist,
            export_playlist,
            get_startup_files,
            register_file_associations,
            open_default_apps_settings,
            reveal_in_explorer,
            delete_media_file,
            save_screenshot,
            apply_window_theme
        ])
        .run(tauri::generate_context!())
        .expect("error while running MPR (Media Player Rust)");
}

// ============================================================================
// Automated Regression & Forensic Unit Tests (13 Tests covering AUD-001..AUD-015)
// ============================================================================
#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn make_temp_dir(label: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("wmp_test_{label}_{nanos}"));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn test_srt_utf8_bom_persian_and_edge_cases() {
        let raw = "\u{FEFF}1\r\n0:00:01,500 --> 0:00:03,200\r\nStep 1, go A --> B\r\nسلام دنیا\r\n";
        let decoded = decode_subtitle_bytes(raw.as_bytes(), Some("auto"));
        let vtt = srt_to_vtt(&decoded, 0);
        assert!(vtt.starts_with("WEBVTT\n\n"));
        assert!(vtt.contains("00:00:01.500 --> 00:00:03.200"));
        assert!(vtt.contains("Step 1, go A --&gt; B"));
        assert!(vtt.contains("سلام دنیا"));
    }

    #[test]
    fn test_subtitle_delay_shift_and_drop_shifted_out() {
        let srt = "1\n00:00:01,000 --> 00:00:03,000\nHello\n";
        let plus = srt_to_vtt(srt, 1500);
        assert!(plus.contains("00:00:02.500 --> 00:00:04.500"));
        let partial_minus = srt_to_vtt(srt, -2000);
        assert!(partial_minus.contains("00:00:00.000 --> 00:00:01.000"));
        let fully_shifted_out = srt_to_vtt(srt, -5000);
        assert!(!fully_shifted_out.contains("Hello"));
    }

    #[test]
    fn test_cp1252_spanish_and_cp1256_persian_auto_detection() {
        let (eu1, _, _) = encoding_rs::WINDOWS_1252.encode("Café naïve mañana über");
        assert_eq!(decode_subtitle_bytes(&eu1, Some("auto")), "Café naïve mañana über");

        // Regression for AUD-015 / T9: Spanish CP1252 must NOT be corrupted as Arabic
        let (es, _, _) = encoding_rs::WINDOWS_1252.encode("Sí, Málaga está aquí");
        assert_eq!(decode_subtitle_bytes(&es, Some("auto")), "Sí, Málaga está aquí");

        // Persian CP1256 must decode cleanly
        let (fa, _, _) = encoding_rs::WINDOWS_1256.encode("سلام جهان فارسی و فیلم");
        let dec_fa = decode_subtitle_bytes(&fa, Some("auto"));
        assert!(dec_fa.contains("سلام جهان"));
    }

    #[test]
    fn test_ass_edge_cases_format_header_and_no_ghost_cue() {
        let ass = r#"[Script Info]
ScriptType: v4.00+

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:04.123,0:00:06.500,Default,,0,0,0,,Three-digit ms test
Dialogue: 0,0:00:01.25,0:00:03.50,Default,,0,0,0,,{\an8\b1}Hello\NWorld\hHard
Dialogue: 0,0:00:07.00,0:00:09.00,Default,,0,0,0,,Before {unclosed brace text after
  Dialogue: 0,0:00:10.00,0:00:12.00,Default,,0,0,0,,Indented line
"#;
        let vtt = ass_to_vtt(ass, 0);
        assert!(vtt.starts_with("WEBVTT\n\n"));
        let pos1 = vtt.find("00:00:01.250 --> 00:00:03.500").unwrap();
        let pos2 = vtt.find("00:00:04.123 --> 00:00:06.500").unwrap();
        assert!(pos1 < pos2);
        assert!(vtt.contains("Hello\nWorld\u{00A0}Hard"));
        assert!(vtt.contains("Before {unclosed brace text after"));
        assert!(vtt.contains("Indented line"));

        // Regression for AUD-015 / T13: negative delay must not emit 00:00:00.000 --> 00:00:00.000
        let shifted = ass_to_vtt(ass, -5000);
        assert!(!shifted.contains("00:00:00.000 --> 00:00:00.000"));
        assert!(!shifted.contains("Hello\nWorld"));
    }

    #[test]
    fn test_headerless_vtt_and_arrow_sanitization() {
        // Regression for AUD-015 / T12
        let raw = "00:00:01.000 --> 00:00:02.000\nArrow A --> B in VTT\n";
        let vtt = normalize_vtt(raw, 0);
        assert!(vtt.starts_with("WEBVTT\n\n"));
        assert!(vtt.contains("Arrow A --&gt; B in VTT"));
        assert!(!vtt.contains("Arrow A --> B"));
    }

    #[test]
    fn test_subtitle_security_rejects_non_subtitle() {
        let dir = make_temp_dir("sub_sec");
        let env_file = dir.join("secret.env");
        fs::write(&env_file, "SECRET=123").unwrap();
        assert!(load_subtitle_as_vtt_inner(&env_file, None, 0).is_err());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_find_matching_subtitle_includes_ssa_and_scan_depth() {
        let dir = make_temp_dir("scan_ssa");
        let deep = dir.join("d1").join("d2").join("d3").join("d4").join("d5");
        fs::create_dir_all(&deep).unwrap();
        let video = dir.join("movie.mp4");
        let ssa = dir.join("movie.ssa");
        fs::write(&video, b"fake").unwrap();
        fs::write(&ssa, b"Dialogue: 0,0:00:01.00,0:00:02.00,Default,,0,0,0,,Hi").unwrap();
        fs::write(deep.join("deep_track.mp3"), b"ID3").unwrap();

        let matched = find_matching_subtitle(video.to_string_lossy().to_string());
        assert_eq!(matched, Some(ssa.to_string_lossy().to_string()));

        let scan = scan_media_folder_inner(&dir, 12).unwrap();
        assert_eq!(scan.items.len(), 2);
        assert!(!scan.truncated_depth);

        let shallow = scan_media_folder_inner(&dir, 2).unwrap();
        assert_eq!(shallow.items.len(), 1);
        assert!(shallow.truncated_depth);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_playlist_rfc3986_xspf_and_roundtrip() {
        // Regression for AUD-015 / T10
        let dir = make_temp_dir("xspf_rfc");
        let song = dir.join("Track #1 (50%) سلام.mp3");
        fs::write(&song, b"ID3").unwrap();
        let item = build_media_item(&song).unwrap();

        let xspf = format_playlist_export("xspf", "Tricky", std::slice::from_ref(&item));
        let loc_start = xspf.find("<location>").unwrap() + 10;
        let loc_end = xspf.find("</location>").unwrap();
        let location = &xspf[loc_start..loc_end];
        assert!(location.contains("%231"), "Hash # must be percent-encoded as %23 in <location>");
        assert!(location.contains("%25"), "Percent % must be percent-encoded as %25 in <location>");
        assert!(!location.contains("#1"), "Raw # must not appear in XSPF <location> URI");

        let pl = dir.join("tricky.xspf");
        fs::write(&pl, &xspf).unwrap();
        let parsed = parse_playlist_paths(&pl, &xspf);
        assert_eq!(parsed.len(), 1);
        assert_eq!(parsed[0], strip_win_verbatim_prefix(&fs::canonicalize(&song).unwrap()));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_playlist_blocks_relative_path_traversal() {
        // Regression for AUD-015 / T14
        let dir = make_temp_dir("pl_trav");
        let sub = dir.join("sub");
        fs::create_dir_all(&sub).unwrap();
        fs::write(dir.join("outside.mp3"), b"ID3").unwrap();
        fs::write(sub.join("inside.mp3"), b"ID3").unwrap();
        let pl = sub.join("list.m3u8");
        let content = "#EXTM3U\n../outside.mp3\ninside.mp3\n";
        fs::write(&pl, content).unwrap();

        let parsed = parse_playlist_paths(&pl, content);
        assert_eq!(parsed.len(), 1);
        assert!(parsed[0].ends_with("inside.mp3"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_export_playlist_rejects_arbitrary_extension() {
        // Regression for AUD-014 / T11
        let dir = make_temp_dir("exp_sec");
        let bat = dir.join("evil.bat");
        let res = export_playlist(bat.to_string_lossy().to_string(), "Test".into(), vec![]);
        assert!(res.is_err());
        assert!(!bat.exists());

        let m3u8 = dir.join("good.m3u8");
        let ok = export_playlist(m3u8.to_string_lossy().to_string(), "Test".into(), vec![]);
        assert!(ok.is_ok());
        assert!(m3u8.exists());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_save_screenshot_enforces_size_cap() {
        // Regression for AUD-014
        let huge = format!("data:image/png;base64,{}", "A".repeat(MAX_SCREENSHOT_DATA_URL_BYTES + 10));
        let res = save_screenshot(huge, "test".into(), "png".into());
        assert!(res.is_err());
    }

    #[test]
    fn test_delete_media_file_rejects_non_media() {
        let dir = make_temp_dir("del_sec");
        let txt = dir.join("notes.txt");
        fs::write(&txt, "keep").unwrap();
        assert!(delete_media_file(txt.to_string_lossy().to_string()).is_err());
        assert!(txt.exists());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_playlist_export_and_parse_m3u8_pls_xspf() {
        let dir = make_temp_dir("playlists_all");
        let song = dir.join("track.mp3");
        fs::write(&song, b"ID3").unwrap();
        let item = build_media_item(&song).unwrap();

        for ext in ["m3u8", "pls", "xspf"] {
            let pl = dir.join(format!("test.{ext}"));
            let content = format_playlist_export(ext, "Test", std::slice::from_ref(&item));
            fs::write(&pl, &content).unwrap();
            let parsed = parse_playlist_paths(&pl, &content);
            assert_eq!(parsed.len(), 1, "Failed round-trip for {ext}");
        }
        let _ = fs::remove_dir_all(&dir);
    }
}
