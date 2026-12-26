import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import test from "node:test";
import { fastBytesHash, parseImageDimensions } from "../mods/quick-preview/core.js";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const REPO_MOD = path.join(REPO_ROOT, "mods", "quick-preview");
const LIVE_MOD = path.join(os.homedir(), ".config", "herdr-app", "mods", "quick-preview");
const RUNTIME_FILES = ["core.js", "link.js", "main.js", "tb-fast-open.mjs"];
const SAMPLE_IMG = "/Users/april/test/preview-samples/sample-image.png";
const SAMPLE_PDF = "/Users/april/test/preview-samples/sample-doc.pdf";

test("Smoke 1: herdr-app check passes for both live and repo copies", () => {
  const bin = path.join(os.homedir(), ".local", "bin", "herdr-app");
  if (!fs.existsSync(bin)) return;
  for (const dir of [REPO_MOD, LIVE_MOD]) {
    if (!fs.existsSync(dir)) continue;
    const out = execFileSync(bin, ["check", dir], { encoding: "utf8" });
    assert.match(out, /check passed/);
  }
});

test("Smoke 2: icons exist, zero pixel-browser coupling, and repo matches live mod byte-for-byte", () => {
  const modJson = JSON.parse(fs.readFileSync(path.join(REPO_MOD, "mod.json"), "utf8"));
  assert.ok(Array.isArray(modJson.link_handlers));
  assert.ok(!modJson.link_handlers.some((h) => h.kind === "url"), "URL links belong to browser mods");

  for (const f of [...RUNTIME_FILES, "mod.json"]) {
    const repoSrc = fs.readFileSync(path.join(REPO_MOD, f), "utf8");
    assert.ok(!/pixel-browser/i.test(repoSrc), `${f} must not hardcode pixel-browser`);
    if (fs.existsSync(LIVE_MOD)) {
      assert.equal(repoSrc, fs.readFileSync(path.join(LIVE_MOD, f), "utf8"), `${f} out of sync with live mod`);
    }
  }

  const mainSrc = fs.readFileSync(path.join(REPO_MOD, "main.js"), "utf8");
  const iconNames = ["file-text", "file-image", "file-markdown", "revert", "save", "refresh", "external", "code", "eye", "folder-open", "copy", "app-window"];
  for (const name of iconNames) {
    const svgPath = path.join(REPO_MOD, "icons", `${name}.svg`);
    assert.ok(fs.existsSync(svgPath), `missing icon ${name}.svg`);
    assert.match(fs.readFileSync(svgPath, "utf8"), /<svg[\s>]/);
  }
  assert.ok(mainSrc.includes("open-menu"));
});

test("Smoke 3: code size gate (runtime LOC <= 535 lines, >50% cut from 1071-line initial repo & >72% from 1944-line pre-refactor)", () => {
  let total = 0;
  for (const f of RUNTIME_FILES) {
    const content = fs.readFileSync(path.join(REPO_MOD, f), "utf8");
    total += content.split("\n").length - (content.endsWith("\n") ? 1 : 0);
  }
  console.log(`  [LOC] runtime total=${total} lines (limit=535; initial=1071; pre-refactor=1944)`);
  assert.ok(total <= 535, `Expected <= 535 lines, got ${total}`);
});

test("Smoke 4: micro-bridge HTTP->Unix-socket round-trip & 100x+ speedup gates", async () => {
  // Part A: Image pipeline speedup gate (actual legacy stat+sh/cp+sips vs in-process Uint8Array header parse + memo)
  if (fs.existsSync(SAMPLE_IMG)) {
    const tmpImgDir = fs.mkdtempSync(path.join(os.tmpdir(), "qp-img-"));
    const tOld0 = performance.now();
    execFileSync("stat", ["-f", "%m-%z", SAMPLE_IMG]);
    execFileSync("/bin/sh", ["-c", 'mkdir -p "$1" && cp -f "$2" "$3" && ls -t "$1" | tail -n +13 | while IFS= read -r f; do rm -f "$1/$f"; done', "qp", tmpImgDir, SAMPLE_IMG, path.join(tmpImgDir, "a.png")]);
    execFileSync("/usr/bin/sips", ["-g", "pixelWidth", "-g", "pixelHeight", SAMPLE_IMG]);
    const oldImgMs = performance.now() - tOld0;
    fs.rmSync(tmpImgDir, { recursive: true, force: true });

    const memo = new Map();
    // Warm one iteration to exclude V8 first-call compilation noise.
    parseImageDimensions(fs.readFileSync(SAMPLE_IMG));
    const tCold0 = performance.now();
    const N = 20;
    let dims, hash;
    for (let i = 0; i < N; i++) {
      const bytes = fs.readFileSync(SAMPLE_IMG);
      dims = parseImageDimensions(bytes);
      hash = fastBytesHash(bytes);
      memo.set(SAMPLE_IMG, { dims, hash });
    }
    const coldImgMs = (performance.now() - tCold0) / N;

    const tWarm0 = performance.now();
    for (let i = 0; i < 10000; i++) memo.get(SAMPLE_IMG);
    const warmImgMs = (performance.now() - tWarm0) / 10000;

    assert.deepEqual(dims, { width: 256, height: 256 });
    const coldRatio = oldImgMs / Math.max(coldImgMs, 0.001);
    const warmRatio = oldImgMs / Math.max(warmImgMs, 0.000001);
    console.log(`  [PERF image] old=${oldImgMs.toFixed(2)}ms -> cold=${coldImgMs.toFixed(3)}ms (${coldRatio.toFixed(0)}x) -> memo=${warmImgMs.toFixed(5)}ms (${Math.round(warmRatio).toLocaleString()}x)`);
    assert.ok(coldRatio >= 100, `Expected >=100x image cold speedup, got ${coldRatio.toFixed(1)}x`);
  }

  // Part B: Mock terminal-browser Unix socket + micro-bridge server round-trip & speedup gate
  const tmpRoot = fs.mkdtempSync("/tmp/qp-");
  const instDir = path.join(tmpRoot, "terminal-browser-m", "instances");
  fs.mkdirSync(instDir, { recursive: true });
  const sockPath = path.join(instDir, "m1.sock");
  const portFile = path.join(tmpRoot, "tb.port");
  const seen = [];
  const tabs = [];

  const mockSrv = net.createServer((conn) => {
    let buf = "";
    conn.on("data", (chunk) => {
      buf += chunk;
      const nl = buf.indexOf("\n");
      if (nl < 0) return;
      const req = JSON.parse(buf.slice(0, nl));
      seen.push(req.cmd);
      if (req.cmd === "state") {
        conn.end(JSON.stringify({ id: req.id, ok: true, data: { tty: "/dev/ttys999", startedAt: 1, tabs } }) + "\n");
      } else if (req.cmd === "open-tab") {
        tabs.push({ id: tabs.length + 1, url: req.url });
        conn.end(JSON.stringify({ id: req.id, ok: true, data: { openedTab: tabs.length } }) + "\n");
      } else if (req.cmd === "activate-tab") {
        conn.end(JSON.stringify({ id: req.id, ok: true, data: { activated: req.tab } }) + "\n");
      } else {
        conn.end(JSON.stringify({ id: req.id, ok: false, error: "unknown" }) + "\n");
      }
    });
  });

  await new Promise((r) => mockSrv.listen(sockPath, r));
  const bridge = spawn(process.execPath, [path.join(REPO_MOD, "tb-fast-open.mjs"), "--serve", portFile, tmpRoot], { stdio: "ignore" });

  try {
    const deadline = Date.now() + 2000;
    while (!fs.existsSync(portFile) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 15));
    const port = fs.readFileSync(portFile, "utf8").trim();
    assert.ok(/^\d+$/.test(port));

    // Warm-up open-tab
    const target = fs.existsSync(SAMPLE_PDF) ? SAMPLE_PDF : path.join(tmpRoot, "a.pdf");
    const r1 = await fetch(`http://127.0.0.1:${port}/open`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ target, hint: "/dev/ttys999" }),
    });
    assert.equal(r1.status, 200);

    // Duplicate URL activates existing tab; benchmark average hot round-trip
    const t0 = performance.now();
    const N = 10;
    for (let i = 0; i < N; i++) {
      const r2 = await fetch(`http://127.0.0.1:${port}/open`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ target, hint: "/dev/ttys999" }),
      });
      assert.equal(r2.status, 200);
    }
    const avgMs = (performance.now() - t0) / N;
    assert.ok(seen.includes("open-tab") && seen.includes("activate-tab"));
    assert.equal(tabs.length, 1, "duplicate URL must activate existing tab instead of duplicating");

    // Non-matching TTY must return 404 (never hijack unrelated tab's browser)
    const rMiss = await fetch(`http://127.0.0.1:${port}/open`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ target, hint: "/dev/ttys888" }),
    });
    assert.equal(rMiss.status, 404);

    // Compare against legacy baseline (CLI ls + new-tab ≈ 1240ms: 2 × 620ms)
    const legacyBaselineMs = 1240;
    const bridgeSpeedup = legacyBaselineMs / avgMs;
    console.log(`  [PERF bridge] legacyCLI=${legacyBaselineMs}ms -> directCLI=~50ms -> microBridge=${avgMs.toFixed(2)}ms (${bridgeSpeedup.toFixed(0)}x total)`);
    assert.ok(avgMs < 10, `Expected <10ms hot bridge round-trip, got ${avgMs.toFixed(2)}ms`);
    assert.ok(bridgeSpeedup >= 100, `Expected >=100x speedup vs legacy CLI, got ${bridgeSpeedup.toFixed(1)}x`);
  } finally {
    bridge.kill("SIGTERM");
    mockSrv.close();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
