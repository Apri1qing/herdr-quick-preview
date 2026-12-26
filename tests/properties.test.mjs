import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  ZOOM_MAX,
  ZOOM_MIN,
  applyTabClose,
  applyTabOpen,
  computeFitScale,
  computeLineRange,
  computeTabLabels,
  parseImageDimensions,
  resolveRelativePath,
  stepZoom,
  toFileUrl,
  toggleDoubleClickZoom,
} from "../mods/quick-preview/core.js";
import { forall, gen } from "./pbt.mjs";

const encodePng = (w, h) => {
  const b = new Uint8Array(24);
  const dv = new DataView(b.buffer);
  dv.setUint32(0, 0x89504e47);
  dv.setUint32(4, 0x0d0a1a0a);
  dv.setUint32(8, 13);
  dv.setUint32(12, 0x49484452);
  dv.setUint32(16, w);
  dv.setUint32(20, h);
  return b;
};

const encodeGif = (w, h, ver89) => {
  const b = new Uint8Array(10);
  const dv = new DataView(b.buffer);
  b.set([0x47, 0x49, 0x46, 0x38, ver89 ? 0x39 : 0x37, 0x61]);
  dv.setUint16(6, w, true);
  dv.setUint16(8, h, true);
  return b;
};

const encodeBmp = (w, h, topDown) => {
  const b = new Uint8Array(26);
  const dv = new DataView(b.buffer);
  b[0] = 0x42;
  b[1] = 0x4d;
  dv.setInt32(18, w, true);
  dv.setInt32(22, topDown ? -h : h, true);
  return b;
};

const encodeIco = (w, h) => {
  const b = new Uint8Array(12);
  const dv = new DataView(b.buffer);
  dv.setUint16(2, 1, true);
  dv.setUint16(4, 1, true);
  b[6] = w === 256 ? 0 : w;
  b[7] = h === 256 ? 0 : h;
  return b;
};

const encodeWebpVp8x = (w, h) => {
  const b = new Uint8Array(30);
  const dv = new DataView(b.buffer);
  dv.setUint32(0, 0x52494646);
  dv.setUint32(8, 0x57454250);
  dv.setUint32(12, 0x56503858);
  const wm = w - 1;
  const hm = h - 1;
  b[24] = wm & 0xff; b[25] = (wm >> 8) & 0xff; b[26] = (wm >> 16) & 0xff;
  b[27] = hm & 0xff; b[28] = (hm >> 8) & 0xff; b[29] = (hm >> 16) & 0xff;
  return b;
};

const encodeWebpVp8l = (w, h) => {
  const b = new Uint8Array(25);
  const dv = new DataView(b.buffer);
  dv.setUint32(0, 0x52494646);
  dv.setUint32(8, 0x57454250);
  dv.setUint32(12, 0x5650384c);
  dv.setUint32(21, ((w - 1) & 0x3fff) | (((h - 1) & 0x3fff) << 14), true);
  return b;
};

const encodeWebpVp8 = (w, h) => {
  const b = new Uint8Array(30);
  const dv = new DataView(b.buffer);
  dv.setUint32(0, 0x52494646);
  dv.setUint32(8, 0x57454250);
  dv.setUint32(12, 0x56503820);
  b[23] = 0x9d; b[24] = 0x01; b[25] = 0x2a;
  dv.setUint16(26, w, true);
  dv.setUint16(28, h, true);
  return b;
};

const encodeJpeg = (w, h, appCount, padCount) => {
  const chunks = [0xff, 0xd8];
  for (let i = 0; i < appCount; i++) {
    chunks.push(0xff);
    for (let p = 0; p < padCount; p++) chunks.push(0xff);
    const payload = 2 + (i % 7);
    chunks.push(0xe0 + (i % 10), 0x00, payload);
    for (let k = 0; k < payload - 2; k++) chunks.push(k & 0xff);
  }
  chunks.push(0xff, 0xc0, 0x00, 0x0b, 0x08, (h >> 8) & 0xff, h & 0xff, (w >> 8) & 0xff, w & 0xff, 0x01, 0x01, 0x11, 0x00);
  return new Uint8Array(chunks);
};

test("Property 1: multi-tab state machine preserves uniqueness, capacity, active invariant, drafts, and disambiguation", () => {
  forall(
    "tab open/close/cold-reopen invariants",
    (r) => ({
      maxTabs: gen.int(1, 8)(r),
      ops: gen.array((rr) => ({
        op: gen.pick(["open", "open-cold", "close"])(rr),
        path: `/root/${gen.pick(["a", "b", "c"])(rr)}/${gen.pick(["src", "pkg"])(rr)}/${gen.pick(["index.js", "app.ts", "img.png", "doc.md"])(rr)}`,
        line: gen.bool(rr) ? gen.int(1, 100)(rr) : null,
      }), 1, 35)(r),
    }),
    ({ maxTabs, ops }) => {
      let items = [];
      let activePath = null;
      const drafts = new Map();
      let seq = 1;
      for (const step of ops) {
        if (step.op === "open" || step.op === "open-cold") {
          const hasPane = step.op === "open" && items.length > 0;
          const res = applyTabOpen(items, { path: step.path, line: step.line, column: null, seq: seq++ }, hasPane, maxTabs);
          if (!hasPane) drafts.clear();
          if (!drafts.has(step.path)) drafts.set(step.path, `draft:${step.path}`);
          items = res.items;
          activePath = res.activePath;
          const paths = items.map((i) => i.path);
          assert.equal(new Set(paths).size, paths.length, "paths must be unique");
          assert.ok(items.length <= maxTabs, "must not exceed maxTabs");
          assert.equal(activePath, step.path, "newly opened tab must be active");
          assert.ok(paths.includes(activePath), "active tab must exist in items");
          if (!hasPane) assert.equal(items.length, 1, "cold reopen must clear stale tabs");
          for (const it of items) assert.equal(drafts.get(it.path), `draft:${it.path}`, "existing drafts must survive");
        } else {
          const res = applyTabClose(items, activePath, step.path);
          drafts.delete(step.path);
          items = res.items;
          activePath = res.activePath;
          const paths = items.map((i) => i.path);
          assert.equal(new Set(paths).size, paths.length, "paths unique after close");
          if (items.length === 0) assert.equal(activePath, null);
          else assert.ok(paths.includes(activePath), "activePath valid after close");
        }
        // Multi-level disambiguation: distinct paths produce distinct labels.
        const labels = computeTabLabels(items);
        const vals = [...labels.values()];
        assert.equal(new Set(vals).size, items.length, "labels must uniquely disambiguate distinct paths");
      }
      return true;
    },
    300
  );
});

test("Property 2: binary image header parser round-trips all formats and safely fuzzes random bytes", () => {
  forall(
    "all image format dimension round-trips",
    (r) => ({
      w: gen.int(1, 16000)(r),
      h: gen.int(1, 16000)(r),
      iw: gen.int(1, 256)(r),
      ih: gen.int(1, 256)(r),
      bool: gen.bool(r),
      appCount: gen.int(0, 6)(r),
      padCount: gen.int(0, 4)(r),
    }),
    ({ w, h, iw, ih, bool, appCount, padCount }) => {
      assert.deepEqual(parseImageDimensions(encodePng(w, h)), { width: w, height: h });
      assert.deepEqual(parseImageDimensions(encodeGif(w, h, bool)), { width: w, height: h });
      assert.deepEqual(parseImageDimensions(encodeBmp(w, h, bool)), { width: w, height: h });
      assert.deepEqual(parseImageDimensions(encodeIco(iw, ih)), { width: iw, height: ih });
      assert.deepEqual(parseImageDimensions(encodeWebpVp8x(w, h)), { width: w, height: h });
      const lw = Math.min(16384, w), lh = Math.min(16384, h);
      assert.deepEqual(parseImageDimensions(encodeWebpVp8l(lw, lh)), { width: lw, height: lh });
      const vw = Math.min(16383, w), vh = Math.min(16383, h);
      assert.deepEqual(parseImageDimensions(encodeWebpVp8(vw, vh)), { width: vw, height: vh });
      assert.deepEqual(parseImageDimensions(encodeJpeg(w, h, appCount, padCount)), { width: w, height: h });
      const svg = new TextEncoder().encode(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"></svg>`);
      assert.deepEqual(parseImageDimensions(svg), { width: w, height: h });
      return true;
    },
    300
  );

  forall(
    "fuzz parser with arbitrary/truncated bytes without throwing",
    gen.bytes(0, 96),
    (noise) => {
      const res = parseImageDimensions(noise);
      if (res !== null) {
        assert.ok(Number.isFinite(res.width) && res.width > 0);
        assert.ok(Number.isFinite(res.height) && res.height > 0);
      }
      return true;
    },
    500
  );
});

test("Property 3: file:// URL encoding and relative path resolution satisfy round-trip and normalization invariants", () => {
  forall(
    "toFileUrl <-> fileURLToPath lossless round-trip",
    (r) => `/${gen.array(gen.pathSegment, 1, 5)(r).join("/")}`,
    (absPath) => {
      const url = toFileUrl(absPath);
      assert.ok(url.startsWith("file:///"));
      assert.equal(fileURLToPath(url), absPath);
      return true;
    },
    300
  );

  forall(
    "resolveRelativePath always emits normalized absolute path without dot segments or query/hash",
    (r) => ({
      base: `/${gen.array(gen.pathSegment, 1, 4)(r).join("/")}/note.md`,
      segs: gen.array(gen.pick([".", "..", "docs", "sub dir", "中文", "a.png", ""]), 1, 6)(r),
      suffix: gen.pick(["", "?v=1", "#L12", "?a=1#top"])(r),
    }),
    ({ base, segs, suffix }) => {
      const bare = segs.join("/");
      const resolved = resolveRelativePath(base, `${bare}${suffix}`);
      const withoutSuffix = resolveRelativePath(base, bare);
      assert.equal(resolved, withoutSuffix, "query/hash suffix must never change resolved path");
      if (resolved === null) return true;
      assert.ok(resolved.startsWith("/"));
      const parts = resolved.split("/").filter(Boolean);
      assert.ok(!parts.includes(".") && !parts.includes(".."));
      assert.ok(!resolved.includes("//"));
      return true;
    },
    300
  );
});

test("Property 4: computeLineRange never overflows UTF-16 bounds, spans no newline, and lands on exact line", () => {
  forall(
    "line/column selection invariants",
    (r) => ({
      text: gen.multiLineText(r),
      line: gen.int(-2, 24)(r),
      col: gen.int(-2, 30)(r),
    }),
    ({ text, line, col }) => {
      const range = computeLineRange(text, line, col);
      const totalLines = text ? text.split("\n").length : 0;
      if (line < 1 || line > totalLines || !text) {
        assert.equal(range, null);
        return true;
      }
      assert.ok(range !== null);
      assert.ok(range.start >= 0 && range.start <= range.end && range.end <= text.length);
      const slice = text.slice(range.start, range.end);
      assert.ok(!slice.includes("\n"), "selection must stay inside single line");
      const prefixNewlines = text.slice(0, range.start).split("\n").length - 1;
      assert.equal(prefixNewlines, line - 1, "must land on exact 1-based line");
      return true;
    },
    300
  );
});

test("Property 5: image zoom geometry stays finite, bounded, non-upscaling on Fit, and reversible on double-click", () => {
  forall(
    "fit/step/double-click zoom invariants",
    (r) => ({
      w: gen.int(1, 10000)(r),
      h: gen.int(1, 10000)(r),
      vw: gen.int(100, 3000)(r),
      vh: gen.int(100, 2000)(r),
      factors: gen.array(gen.pick([0.1, 0.5, 1.25, 2, 10, Number.NaN, Number.POSITIVE_INFINITY, -3]), 1, 8)(r),
    }),
    ({ w, h, vw, vh, factors }) => {
      const fit = computeFitScale({ width: w, height: h }, { width: vw, height: vh });
      assert.ok(Number.isFinite(fit) && fit > 0 && fit <= 1, "Fit must never upscale");
      let state = { zoomMode: "fit", zoomScale: 1 };
      for (const f of factors) {
        state = stepZoom(state.zoomMode, state.zoomScale, fit, f);
        assert.ok(Number.isFinite(state.zoomScale));
        assert.ok(state.zoomScale >= ZOOM_MIN && state.zoomScale <= ZOOM_MAX);
      }
      const d1 = toggleDoubleClickZoom("fit", fit);
      assert.equal(d1.zoomMode, "custom");
      const d2 = toggleDoubleClickZoom(d1.zoomMode, fit);
      assert.equal(d2.zoomMode, "fit");
      return true;
    },
    300
  );
});
