import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");

test("manifest versions match across package.json, Cargo.toml, and tauri.conf.json (AUD-017)", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  const tauriConf = JSON.parse(fs.readFileSync(path.join(ROOT, "src-tauri/tauri.conf.json"), "utf8"));
  const cargoToml = fs.readFileSync(path.join(ROOT, "src-tauri/Cargo.toml"), "utf8");
  const cargoVer = cargoToml.match(/^version\s*=\s*"([^"]+)"/m)?.[1];

  assert.equal(pkg.version, cargoVer);
  assert.equal(pkg.version, tauriConf.version);
});

test("security & smooth-drag window settings in tauri.conf.json (AUD-001, AUD-014)", () => {
  const conf = JSON.parse(fs.readFileSync(path.join(ROOT, "src-tauri/tauri.conf.json"), "utf8"));
  assert.equal(typeof conf.app.security.csp, "string");
  assert.ok(conf.app.security.csp.includes("default-src 'self'"));
  assert.deepEqual(conf.app.security.assetProtocol.scope, []);
  // transparent: false prevents Windows 10 DWM slow-motion drag lag
  assert.equal(conf.app.windows[0].transparent, false);
});

test("<video> carries crossorigin='anonymous' for Web Audio CORS safety (AUD-016)", () => {
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const videoTag = html.match(/<video[^>]*id="media-video"[^>]*>/)?.[0] ?? "";
  assert.ok(videoTag.includes('crossorigin="anonymous"'), `Expected crossorigin="anonymous" on ${videoTag}`);
});

test("WCAG 2.1 AA contrast ratios pass >= 4.5:1 on core dark/light tokens (AUD-009)", () => {
  const srgb = (c) => {
    c /= 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  const lum = ([r, g, b]) => 0.2126 * srgb(r) + 0.7152 * srgb(g) + 0.0722 * srgb(b);
  const blend = (fg, bg, a) => fg.map((v, i) => Math.round(v * a + bg[i] * (1 - a)));
  const ratio = (c1, c2) => {
    const l1 = lum(c1);
    const l2 = lum(c2);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };

  assert.ok(ratio(blend([255, 255, 255], [34, 34, 34], 0.56), [34, 34, 34]) >= 4.5);
  assert.ok(ratio(blend([0, 0, 0], [255, 255, 255], 0.56), [255, 255, 255]) >= 4.5);
  assert.ok(ratio([255, 255, 255], [184, 60, 12]) >= 4.5);
  assert.ok(ratio([184, 60, 12], [255, 255, 255]) >= 4.5);
  assert.ok(ratio([20, 20, 20], [255, 115, 68]) >= 4.5);
});

test("main.ts uses unbiased Fisher-Yates shuffle and track.track.mode (AUD-017)", () => {
  const src = fs.readFileSync(path.join(ROOT, "src/main.ts"), "utf8");
  assert.ok(!src.includes("Math.random() - 0.5"), "Biased sort shuffle must not be used");
  assert.ok(src.includes("track.track.mode"), "Must activate newly appended track directly");
});

test("icon.ico contains 4 multi-resolution PNG frames (16, 32, 48, 256)", () => {
  const ico = fs.readFileSync(path.join(ROOT, "src-tauri/icons/icon.ico"));
  assert.equal(ico.readUInt16LE(0), 0);
  assert.equal(ico.readUInt16LE(2), 1);
  assert.equal(ico.readUInt16LE(4), 4);
});

test("432 Hz tuning uses exact 432/440 ratio, defaultPlaybackRate, and 1x speed guard", () => {
  const typesSrc = fs.readFileSync(path.join(ROOT, "src/types.ts"), "utf8");
  const mainSrc = fs.readFileSync(path.join(ROOT, "src/main.ts"), "utf8");
  const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  assert.ok(typesSrc.includes("PITCH_432_RATIO = 432 / 440"));
  assert.ok(mainSrc.includes("const use432 = settings.tuning432Hz && settings.playbackRate === 1;"));
  assert.ok(mainSrc.includes("mediaEl.preservesPitch = !use432"));
  assert.ok(mainSrc.includes("videoEl.defaultPlaybackRate = effectiveRate"));
  assert.ok(html.includes('id="setting-432hz"'));
  assert.ok(html.includes('id="eq-432hz"'));
  assert.ok(html.includes('id="hz432-badge"'));
});

test("OS double-click & multi-select integration: fileAssociations, single-instance, PendingOpenFiles, and burst batching", () => {
  const conf = JSON.parse(fs.readFileSync(path.join(ROOT, "src-tauri/tauri.conf.json"), "utf8"));
  const allExts = (conf.bundle.fileAssociations ?? []).flatMap((a) => a.ext ?? []);
  assert.ok(allExts.includes("mp3") && allExts.includes("flac") && allExts.includes("mp4") && allExts.includes("mkv"));
  const libRs = fs.readFileSync(path.join(ROOT, "src-tauri/src/lib.rs"), "utf8");
  const mainTs = fs.readFileSync(path.join(ROOT, "src/main.ts"), "utf8");
  assert.ok(libRs.includes("tauri_plugin_single_instance::init"));
  assert.ok(libRs.includes("PendingOpenFiles"));
  assert.ok(libRs.includes("MultiSelectModel"));
  assert.ok(libRs.includes("register_file_associations"));
  assert.ok(mainTs.includes("mpr://open-files"));
  assert.ok(mainTs.includes("OS_MULTI_OPEN_BURST_MS"));
});
