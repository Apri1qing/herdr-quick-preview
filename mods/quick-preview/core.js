export const PREVIEW_MOD = "quick-preview";
export const TABS_KEY = "quick-preview.tabs";
export const IMAGE_EXT = /\.(png|jpe?g|webp|gif|bmp|ico|svg)$/i;
export const MARKDOWN_EXT = /\.(md|markdown|mdx)$/i;
export const BROWSER_EXT = /\.(html?|pdf|mp4|webm|mov|m4v|mp3|wav|ogg|m4a|flac)$/i;
export const ZOOM_MIN = 0.1, ZOOM_MAX = 5.0, ZOOM_STEP = 1.25, MAX_TEXT_BYTES = 450_000;
export const LANG_MAP = { ts: "js", tsx: "js", mts: "js", cts: "js", jsx: "js", mjs: "js", cjs: "js", toml: "yaml", yml: "yaml", jsonc: "json", svelte: "html", vue: "html", md: "markdown", mdx: "markdown", markdown: "markdown", zsh: "sh", bash: "sh", env: "sh", kt: "kotlin" };

export const clamp = (v, min, max) => (Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : min);
export const baseName = (p) => String(p || "").split(/[\\/]/).filter(Boolean).pop() || p || "Preview";
export const dirName = (p) => { const s = String(p || ""), i = s.lastIndexOf("/"); return i > 0 ? s.slice(0, i) : "/"; };
export const extOf = (p) => { const n = baseName(p), d = n.lastIndexOf("."); return d > 0 ? n.slice(d + 1).toLowerCase() : ""; };
export const classifyFile = (p) => (IMAGE_EXT.test(p || "") ? "image" : MARKDOWN_EXT.test(p || "") ? "markdown" : "code");
export const fileIconPath = (p) => `mods/${PREVIEW_MOD}/icons/file-${classifyFile(p) === "code" ? "text" : classifyFile(p)}.svg`;

export const toFileUrl = (filePath) => {
  const clean = String(filePath || "").replace(/\\/g, "/");
  return `file://${(clean.startsWith("/") ? clean : `/${clean}`).split("/").map(encodeURIComponent).join("/")}`;
};

export function resolveRelativePath(baseFile, href) {
  let clean = String(href || "").split(/[?#]/)[0];
  if (!clean) return null;
  try { clean = decodeURIComponent(clean); } catch {}
  const segs = clean.startsWith("/") ? [] : dirName(baseFile).split("/").filter(Boolean);
  for (const s of clean.split("/")) if (s && s !== ".") s === ".." ? segs.pop() : segs.push(s);
  return `/${segs.join("/")}`;
}

export function computeLineRange(text, line, column) {
  if (!line || line < 1 || !text) return null;
  let cur = 1, off = 0;
  while (cur++ < line) {
    const nl = text.indexOf("\n", off);
    if (nl < 0) return null;
    off = nl + 1;
  }
  const nl = text.indexOf("\n", off), end = nl < 0 ? text.length : nl;
  if (column > 1) { const c = Math.min(end, off + column - 1); return { start: c, end: Math.min(end, c + 1) }; }
  return { start: off, end };
}

export function computeTabLabels(tabList) {
  const unique = [...new Set(tabList.map((it) => it.path))], parts = new Map(unique.map((p) => [p, p.split(/[\\/]/).filter(Boolean)]));
  const depth = new Map(unique.map((p) => [p, 1])), labelOf = (p) => parts.get(p).slice(-depth.get(p)).join("/") || p;
  for (let r = 0, grew = true; r < 64 && grew; r++) {
    const groups = new Map(); grew = false;
    for (const p of unique) { const lb = labelOf(p); (groups.get(lb) ?? groups.set(lb, []).get(lb)).push(p); }
    for (const ps of groups.values()) if (ps.length > 1) for (const p of ps) if (depth.get(p) < parts.get(p).length) { depth.set(p, depth.get(p) + 1); grew = true; }
  }
  return new Map(unique.map((p) => [p, labelOf(p)]));
}

export function applyTabOpen(prevItems, entry, hasExistingPane, maxTabs = 20) {
  const prev = hasExistingPane && Array.isArray(prevItems) ? prevItems : [];
  const idx = prev.findIndex((it) => it?.path === entry.path);
  const items = idx >= 0 ? prev.map((it, i) => (i === idx ? { ...it, ...entry } : it)) : [...prev, entry];
  while (items.length > maxTabs) items.splice(Math.max(0, items.findIndex((it) => it.path !== entry.path)), 1);
  return { items, activePath: entry.path, seq: entry.seq };
}

export function applyTabClose(tabList, activePath, pathToClose) {
  const idx = tabList.findIndex((it) => it.path === pathToClose);
  if (idx < 0) return { items: tabList, activePath };
  const items = tabList.filter((it) => it.path !== pathToClose);
  return { items, activePath: items.length ? (activePath === pathToClose ? items[Math.min(idx, items.length - 1)].path : activePath) : null };
}

export const computeFitScale = (dims, vp, pad = 20) =>
  dims?.width > 0 && dims?.height > 0 ? Math.min(1, Math.max(120, vp.width - pad * 2) / dims.width, Math.max(120, vp.height - pad * 2) / dims.height) : 1;
export const stepZoom = (mode, scale, fit, factor) => ({ zoomMode: "custom", zoomScale: clamp((mode === "fit" ? fit : scale) * factor, ZOOM_MIN, ZOOM_MAX) });
export const toggleDoubleClickZoom = (mode, fit) => (mode === "fit" ? { zoomMode: "custom", zoomScale: fit < 0.99 ? 1 : 2 } : { zoomMode: "fit", zoomScale: 1 });

export function fastBytesHash(bytes) {
  let h = 2166136261;
  for (let i = 0, step = Math.max(1, bytes.length >> 12); i < bytes.length; i += step) h = Math.imul(h ^ bytes[i], 16777619);
  return `${(h >>> 0).toString(16)}-${bytes.length.toString(16)}`;
}

export function parseImageDimensions(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 4) return null;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), len = bytes.length;
  const ok = (w, h) => (w > 0 && h > 0 ? { width: w, height: h } : null);
  if (len >= 24 && dv.getUint32(0) === 0x89504e47 && dv.getUint32(4) === 0x0d0a1a0a) return ok(dv.getUint32(16), dv.getUint32(20));
  if (len >= 10 && dv.getUint32(0) === 0x47494638) return ok(dv.getUint16(6, true), dv.getUint16(8, true));
  if (len >= 26 && dv.getUint16(0) === 0x424d) return ok(dv.getInt32(18, true), Math.abs(dv.getInt32(22, true)));
  if (len >= 8 && dv.getUint16(0, true) === 0 && dv.getUint16(2, true) === 1 && dv.getUint16(4, true) >= 1) return ok(bytes[6] || 256, bytes[7] || 256);
  if (len >= 16 && dv.getUint32(0) === 0x52494646 && dv.getUint32(8) === 0x57454250) {
    const tag = dv.getUint32(12);
    if (tag === 0x56503858 && len >= 30) return ok(1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16)), 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16)));
    if (tag === 0x5650384c && len >= 25) { const b = dv.getUint32(21, true); return ok((b & 0x3fff) + 1, ((b >>> 14) & 0x3fff) + 1); }
    if (tag === 0x56503820 && len >= 30 && bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a) return ok(dv.getUint16(26, true) & 0x3fff, dv.getUint16(28, true) & 0x3fff);
  }
  if (dv.getUint16(0) === 0xffd8) {
    for (let i = 2; i + 3 < len;) {
      while (i < len && bytes[i] !== 0xff) i++;
      while (i < len && bytes[i] === 0xff) i++;
      if (i >= len) break;
      const m = bytes[i++];
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) continue;
      if (m === 0xd9 || m === 0xda || i + 1 >= len) break;
      const seg = dv.getUint16(i);
      if (seg < 2 || i + seg > len) break;
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return i + 7 <= len ? ok(dv.getUint16(i + 5), dv.getUint16(i + 3)) : null;
      i += seg;
    }
  }
  const head = new TextDecoder().decode(bytes.subarray(0, Math.min(len, 1024)));
  if (/<svg[\s>]/i.test(head)) {
    const vb = head.match(/viewBox=["']\s*[-\d.]+\s+[-\d.]+\s+([\d.]+)\s+([\d.]+)/i);
    if (vb) return ok(Math.round(Number(vb[1])), Math.round(Number(vb[2])));
    const wm = head.match(/\bwidth=["']\s*([\d.]+)(?:px)?["']/i), hm = head.match(/\bheight=["']\s*([\d.]+)(?:px)?["']/i);
    if (wm && hm) return ok(Math.round(Number(wm[1])), Math.round(Number(hm[1])));
  }
  return null;
}
