import { View, div, image, svg } from "gpui-kit";
import { Editor, EditorState, TextView, h_flex, v_flex } from "gpui-base";
import {
  appHome,
  checking,
  exec,
  panes,
  props,
  readTextFile,
  run,
  setShared,
  settings,
  shared,
  spaces,
  theme,
  watchFolder,
  window,
} from "herdr";
import { openExternally, openInTerminalBrowser } from "./browser.js";

const PREVIEW_MOD = "quick-preview";
const IMAGE_EXT = /\.(png|jpe?g|webp|gif|bmp|ico|svg)$/i;
const MARKDOWN_EXT = /\.(md|markdown|mdx)$/i;
const MAX_TEXT_BYTES = 450_000;
const MAX_CACHED_IMAGES = 12;
const ZOOM_STEPS = ["fit", 0.5, 1, 1.5, 2];

const LANG_MAP = {
  ts: "js",
  tsx: "js",
  mts: "js",
  cts: "js",
  jsx: "js",
  mjs: "js",
  cjs: "js",
  toml: "yaml",
  jsonc: "json",
  svelte: "html",
  vue: "html",
  md: "markdown",
  mdx: "markdown",
  markdown: "markdown",
  zsh: "sh",
  bash: "sh",
  env: "sh",
  kt: "kotlin",
  yml: "yaml",
};

function baseName(filePath) {
  const parts = String(filePath || "").split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || filePath || "Preview";
}

function dirName(filePath) {
  const idx = String(filePath || "").lastIndexOf("/");
  return idx > 0 ? filePath.slice(0, idx) : "/";
}

function extOf(filePath) {
  const name = baseName(filePath);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

function resolveRelativePath(baseFile, href) {
  let clean = String(href || "").split(/[?#]/)[0];
  if (!clean) return null;
  try {
    clean = decodeURIComponent(clean);
  } catch {
    // Keep raw path if percent-encoding is malformed.
  }
  if (clean.startsWith("/")) return clean;
  const baseParts = dirName(baseFile).split("/").filter(Boolean);
  for (const seg of clean.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") baseParts.pop();
    else baseParts.push(seg);
  }
  return "/" + baseParts.join("/");
}

function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

function computeLineRange(text, line, column) {
  if (!line || line < 1 || !text) return null;
  let currentLine = 1;
  let offset = 0;
  while (currentLine < line && offset < text.length) {
    const nl = text.indexOf("\n", offset);
    if (nl < 0) return null;
    offset = nl + 1;
    currentLine++;
  }
  const lineEnd = text.indexOf("\n", offset);
  const endOfLine = lineEnd < 0 ? text.length : lineEnd;
  if (column && column > 1) {
    const colOffset = Math.min(endOfLine, offset + column - 1);
    return { start: colOffset, end: Math.min(endOfLine, colOffset + 1) };
  }
  return { start: offset, end: endOfLine };
}

function buildSyntaxPalette(t, isMarkdown) {
  const base = {
    keyword: t.ansi5,
    string: t.ansi2,
    comment: t.dim,
    function: t.ansi4,
    type: t.ansi3,
    number: t.ansi1,
    constant: t.ansi6,
  };
  if (isMarkdown) {
    return {
      ...base,
      heading: t.ansi4,
      strong: t.foreground,
      emphasis: t.ansi3,
      code: t.ansi2,
      quote: t.muted,
      list: t.ansi5,
      link: t.accent,
    };
  }
  return base;
}

async function getFileMtime(filePath) {
  const platform = window()?.platform;
  const args = platform === "macos" ? ["-f", "%m-%z", filePath] : ["-c", "%Y-%s", filePath];
  const res = await exec("stat", args).catch(() => ({ code: 1, stdout: "" }));
  return res.code === 0 && res.stdout.trim() ? res.stdout.trim() : String(Date.now());
}

async function getImageDimensions(filePath, ext) {
  if (ext === "svg" || window()?.platform !== "macos") return null;
  const sipsRes = await exec("/usr/bin/sips", [
    "-g",
    "pixelWidth",
    "-g",
    "pixelHeight",
    filePath,
  ]).catch(() => ({ code: 1, stdout: "" }));
  if (sipsRes.code !== 0) return null;
  const wMatch = sipsRes.stdout.match(/pixelWidth:\s*(\d+)/);
  const hMatch = sipsRes.stdout.match(/pixelHeight:\s*(\d+)/);
  if (!wMatch || !hMatch) return null;
  return { width: Number(wMatch[1]), height: Number(hMatch[1]) };
}

export default class QuickPreview extends View {
  init(_props, cx) {
    const p = props() ?? {};
    this.paneId = null;
    this.tabKey = typeof p.tabKey === "string" && p.tabKey ? p.tabKey : null;
    this.lastSeq = 0;
    this.filePath = null;
    this.line = null;
    this.column = null;
    this.mode = "preview";
    this.softWrap = true;
    this.zoom = "fit";
    this.viewport = { width: 640, height: 480 };

    this.loading = false;
    this.error = null;
    this.kind = null; // "image" | "markdown" | "code"
    this.markdownText = "";
    this.editor = null;
    this.imageAsset = null;
    this.imageDims = null;
    this.watchHandle = null;
    this.watchedDir = null;
    this.loadGen = 0;

    if (checking()) return;

    this.resolveOwnPane();
    const key = this.tabKey || "global";
    const targets = shared("quick-preview.targets");
    const entry =
      targets && typeof targets === "object" ? targets[key] : null;

    if (entry?.path && (entry.seq ?? 0) >= (p.seq ?? 0)) {
      this.lastSeq = entry.seq || Date.now();
      this.loadFile(entry.path, entry.line ?? null, entry.column ?? null, cx, {
        fromRender: true,
      });
    } else if (p.path) {
      this.lastSeq = p.seq || Date.now();
      this.loadFile(p.path, p.line ?? null, p.column ?? null, cx, {
        fromRender: true,
      });
    } else {
      this.syncFromShared(cx, { fromRender: true });
    }
  }

  close() {
    this.editor?.release();
    this.editor = null;
    this.stopWatch();
  }

  stopWatch() {
    if (this.watchHandle) {
      try {
        this.watchHandle.cancel();
      } catch {
        // ignore
      }
      this.watchHandle = null;
    }
    this.watchedDir = null;
  }

  resolveOwnPane() {
    const all = panes();
    const rawTab = props()?.tabKey;
    const fixedTab = typeof rawTab === "string" && rawTab ? rawTab : null;
    if (fixedTab && fixedTab !== "global") {
      this.tabKey = fixedTab;
    }

    if (this.paneId) {
      const exact = all.find((p) => p.pane === this.paneId && p.mod === PREVIEW_MOD);
      if (exact && (!fixedTab || fixedTab === "global" || exact.tab === fixedTab)) {
        this.tabKey = exact.tab;
        return exact;
      }
      this.paneId = null;
    }

    if (this.tabKey && this.tabKey !== "global") {
      const byTab = all.find((p) => p.mod === PREVIEW_MOD && p.tab === this.tabKey);
      if (byTab) {
        this.paneId = byTab.pane;
        return byTab;
      }
      if (fixedTab && fixedTab !== "global") {
        return null;
      }
    }

    const activeTab =
      spaces()
        .find((s) => s.active)
        ?.tabs?.find((t) => t.active)?.id ?? null;
    const byActive =
      (activeTab && all.find((p) => p.mod === PREVIEW_MOD && p.tab === activeTab)) ||
      all.find((p) => p.mod === PREVIEW_MOD && p.focused) ||
      null;
    if (byActive) {
      this.paneId = byActive.pane;
      this.tabKey = byActive.tab;
    }
    return byActive;
  }

  syncFromShared(cx, opts = {}) {
    if (checking()) return;
    this.resolveOwnPane();
    const targets = shared("quick-preview.targets");
    if (!targets || typeof targets !== "object") return;
    const key = this.tabKey || "global";
    const entry = targets[key];
    if (!entry || !entry.path) return;
    if (entry.seq && entry.seq === this.lastSeq) return;
    if (!entry.seq && entry.path === this.filePath) return;

    this.lastSeq = entry.seq || Date.now();
    this.loadFile(entry.path, entry.line ?? null, entry.column ?? null, cx, {
      fromRender: opts.fromRender ?? true,
    });
  }

  ensureWatch(filePath, cx) {
    if (checking() || !filePath) return;
    const dir = dirName(filePath);
    if (this.watchedDir === dir && this.watchHandle) return;
    this.stopWatch();
    this.watchedDir = dir;
    const targetName = baseName(filePath);

    cx.spawn(async (cx) => {
      try {
        while (this.watchedDir === dir && this.filePath === filePath) {
          const handle = watchFolder(dir);
          this.watchHandle = handle;
          const changed = await handle;
          if (this.watchedDir !== dir || this.filePath !== filePath) break;
          const hit = Array.isArray(changed)
            ? changed.some((p) => p === filePath || baseName(p) === targetName)
            : true;
          if (hit) {
            this.loadFile(filePath, this.line, this.column, cx, { silent: true });
          }
        }
      } catch {
        if (this.watchedDir === dir) this.watchHandle = null;
      }
    });
  }

  loadFile(filePath, line, column, cx, opts = {}) {
    const gen = ++this.loadGen;
    const switchedFile = this.filePath !== filePath;
    this.filePath = filePath;
    this.line = line ?? null;
    this.column = column ?? null;

    if (switchedFile) {
      this.mode = MARKDOWN_EXT.test(filePath) ? "preview" : "source";
      this.zoom = "fit";
    }
    if (!opts.silent) {
      this.loading = true;
      this.error = null;
      if (!opts.fromRender) cx.notify();
    }

    if (this.paneId && !opts.fromRender) {
      run("pane.rename", { pane: this.paneId, name: baseName(filePath) });
    }
    this.ensureWatch(filePath, cx);

    if (IMAGE_EXT.test(filePath)) {
      this.loadImage(filePath, gen, cx);
      return;
    }
    this.loadText(filePath, line, column, gen, cx);
  }

  loadImage(filePath, gen, cx) {
    this.editor?.release();
    this.editor = null;
    this.markdownText = "";
    this.kind = "image";

    cx.spawn(async (cx) => {
      try {
        const cacheDir = `${appHome()}/mods/${PREVIEW_MOD}/.cache`;
        const ext = extOf(filePath) || "png";
        const mtime = await getFileMtime(filePath);
        if (gen !== this.loadGen) return;

        const fileName = `${hashString(filePath)}-${mtime}.${ext}`;
        const destPath = `${cacheDir}/${fileName}`;
        const keepTail = `+${MAX_CACHED_IMAGES + 1}`;
        const copyScript = [
          'mkdir -p "$1"',
          'cp -f "$2" "$3"',
          `ls -t "$1" | tail -n ${keepTail} | while IFS= read -r f; do rm -f "$1/$f"; done`,
        ].join(" && ");

        const cpRes = await exec("/bin/sh", [
          "-c",
          copyScript,
          "qp-cache",
          cacheDir,
          filePath,
          destPath,
        ]);
        if (gen !== this.loadGen) return;
        if (cpRes.code !== 0) {
          throw new Error(cpRes.stderr || "Failed to stage image for preview");
        }

        const dims = await getImageDimensions(filePath, ext);
        if (gen !== this.loadGen) return;

        this.imageAsset = `mods/${PREVIEW_MOD}/.cache/${fileName}`;
        this.imageDims = dims;
        this.error = null;
      } catch (err) {
        if (gen !== this.loadGen) return;
        this.error = String(err?.message || err || "Failed to load image");
        this.imageAsset = null;
      } finally {
        if (gen === this.loadGen) {
          this.loading = false;
          cx.notify();
        }
      }
    });
  }

  loadText(filePath, line, column, gen, cx) {
    const isMd = MARKDOWN_EXT.test(filePath);
    this.kind = isMd ? "markdown" : "code";
    this.imageAsset = null;
    this.imageDims = null;

    cx.spawn(async (cx) => {
      try {
        const raw = await readTextFile(filePath);
        if (gen !== this.loadGen) return;
        if (raw === null) {
          this.error = "File not found or unreadable";
          this.editor?.release();
          this.editor = null;
          return;
        }
        if (raw.includes("\0")) {
          this.error = "Binary file · click Open to view in the default app";
          this.editor?.release();
          this.editor = null;
          return;
        }

        const truncated = raw.length > MAX_TEXT_BYTES;
        const content = truncated
          ? `${raw.slice(0, MAX_TEXT_BYTES)}\n\n… (truncated at 450 KB)`
          : raw;
        this.markdownText = isMd ? content : "";

        const ext = extOf(filePath);
        const language = LANG_MAP[ext] ?? (ext || "txt");
        const t = theme();

        this.editor?.release();
        const state = EditorState.new({
          language,
          value: content,
          readonly: true,
          soft_wrap: this.softWrap,
          line_numbers: true,
          folding: true,
          font_family: settings().font_family,
          font_size: settings().font_size,
          syntax: buildSyntaxPalette(t, isMd),
        });

        if (line && line > 0) {
          const range = computeLineRange(content, line, column);
          if (range) state.set_selected_range(range);
        }

        this.editor = state;
        this.error = null;
      } catch (err) {
        if (gen !== this.loadGen) return;
        this.error = String(err?.message || err || "Cannot preview this file");
        this.editor?.release();
        this.editor = null;
      } finally {
        if (gen === this.loadGen) {
          this.loading = false;
          cx.notify();
        }
      }
    });
  }

  openHistoryItem(item, cx) {
    if (!item?.path) return;
    const key = this.tabKey || "global";
    const nextSeq = item.seq || Date.now();
    this.lastSeq = nextSeq;
    const targets = shared("quick-preview.targets");
    const nextTargets =
      targets && typeof targets === "object" && !Array.isArray(targets)
        ? { ...targets }
        : {};
    nextTargets[key] = {
      path: item.path,
      line: item.line ?? null,
      column: item.column ?? null,
      seq: nextSeq,
    };
    setShared("quick-preview.targets", nextTargets);
    this.loadFile(item.path, item.line ?? null, item.column ?? null, cx);
  }

  closeHistoryItem(pathToRemove, cx) {
    const key = this.tabKey || "global";
    const map = shared("quick-preview.history");
    if (!map || typeof map !== "object") return;
    const list = Array.isArray(map[key]) ? map[key] : [];
    const nextList = list.filter((item) => item && item.path !== pathToRemove);
    setShared("quick-preview.history", { ...map, [key]: nextList });

    const targets = shared("quick-preview.targets");
    const nextTargets =
      targets && typeof targets === "object" && !Array.isArray(targets)
        ? { ...targets }
        : {};

    if (this.filePath === pathToRemove) {
      if (nextList.length > 0) {
        const nextItem = nextList[0];
        const nextSeq = nextItem.seq || Date.now();
        this.lastSeq = nextSeq;
        nextTargets[key] = {
          path: nextItem.path,
          line: nextItem.line ?? null,
          column: nextItem.column ?? null,
          seq: nextSeq,
        };
        setShared("quick-preview.targets", nextTargets);
        this.loadFile(nextItem.path, nextItem.line ?? null, nextItem.column ?? null, cx);
      } else {
        delete nextTargets[key];
        setShared("quick-preview.targets", nextTargets);
        const own = this.resolveOwnPane();
        if (own?.pane) run("pane.close", { pane: own.pane });
      }
    } else {
      cx.notify();
    }
  }

  handleMarkdownLink(url, cx) {
    if (!url) return;
    if (/^https?:\/\//i.test(url)) {
      const own = this.resolveOwnPane();
      cx.spawn(async () => {
        const opened = await openInTerminalBrowser(url, {
          tabId: own?.tab ?? this.tabKey,
          paneId: own?.pane ?? null,
          isFile: false,
        });
        if (!opened) {
          await openExternally(url).catch(() => {});
        }
      });
      return;
    }
    const resolved = resolveRelativePath(this.filePath, url);
    if (resolved) {
      this.loadFile(resolved, null, null, cx);
    }
  }

  renderImageBody(t) {
    if (!this.imageAsset) {
      return div().p(16).text_color(t.dim).child(this.loading ? "Loading image…" : this.error || "No image");
    }

    const pad = 28;
    const availW = Math.max(120, this.viewport.width - pad * 2);
    const availH = Math.max(120, this.viewport.height - pad * 2);
    let imgEl = image(this.imageAsset).rounded(6);

    if (this.imageDims && this.imageDims.width > 0 && this.imageDims.height > 0) {
      const { width: nw, height: nh } = this.imageDims;
      let scale = 1;
      if (this.zoom === "fit") {
        scale = Math.min(1, availW / nw, availH / nh);
      } else if (typeof this.zoom === "number") {
        scale = this.zoom;
      }
      imgEl = imgEl.w(Math.max(24, Math.round(nw * scale))).h(Math.max(24, Math.round(nh * scale)));
    } else if (this.zoom === "fit") {
      imgEl = imgEl.max_w(availW).max_h(availH);
    }

    return v_flex()
      .id("qp-img-scroll")
      .flex_1()
      .min_h(0)
      .overflow_y_scrollbar()
      .overflow_x_scroll()
      .p(pad)
      .items_center()
      .justify_center()
      .on_size_change((size, cx) => {
        const w = Math.round(size.width || 0);
        const h = Math.round(size.height || 0);
        if (
          w > 0 &&
          h > 0 &&
          (Math.abs(w - this.viewport.width) > 4 || Math.abs(h - this.viewport.height) > 4)
        ) {
          this.viewport = { width: w, height: h };
          cx.notify();
        }
      })
      .child(
        div()
          .p(6)
          .rounded(10)
          .bg(t.surface)
          .border_1()
          .border_color(t.border)
          .child(imgEl)
      );
  }

  renderBody(t) {
    if (this.loading && !this.editor && !this.imageAsset && !this.markdownText) {
      return div().flex_1().p(16).text_color(t.dim).child("Loading…");
    }
    if (this.error) {
      return v_flex()
        .flex_1()
        .p(18)
        .gap(8)
        .child(div().text_color(t.blocked).font_medium().child(this.error))
        .when(Boolean(this.filePath), (el) =>
          el.child(div().text_size(12).text_color(t.dim).child(this.filePath))
        );
    }
    if (this.kind === "image") {
      return this.renderImageBody(t);
    }
    if (this.kind === "markdown" && this.mode === "preview") {
      return v_flex()
        .id("qp-md-scroll")
        .flex_1()
        .min_h(0)
        .overflow_y_scrollbar()
        .px(20)
        .py(16)
        .child(
          TextView.markdown("qp-md-view", this.markdownText || "")
            .selectable(true)
            .raw_html(false)
            .on_link_click((url, cx) => this.handleMarkdownLink(url, cx))
        );
    }
    if (this.editor) {
      const f = settings();
      return Editor.new(this.editor)
        .font_family(f.font_family)
        .text_size(f.font_size)
        .flex_1()
        .min_h(0);
    }
    return div()
      .flex_1()
      .p(16)
      .text_color(t.dim)
      .child("Cmd/Ctrl-click a file path, image, or Markdown link in a terminal to preview it here.");
  }

  render(cx) {
    this.syncFromShared(cx, { fromRender: true });
    const t = theme();
    this.resolveOwnPane();

    const histMap = shared("quick-preview.history");
    const histKey = this.tabKey || "global";
    const history =
      histMap && typeof histMap === "object" && Array.isArray(histMap[histKey])
        ? histMap[histKey]
        : [];
    const tabs =
      history.length > 0
        ? history
        : this.filePath
          ? [{ path: this.filePath, line: this.line, column: this.column }]
          : [];

    const pillBtn = (id, label, active, onClick) =>
      div()
        .id(id)
        .px(7)
        .py(3)
        .rounded(6)
        .text_size(11.5)
        .flex_none()
        .cursor_pointer()
        .when(active, (el) => el.bg(t.selected).text_color(t.foreground).font_medium())
        .when(!active, (el) =>
          el.text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
        )
        .on_click(onClick)
        .child(label);

    const meta =
      this.kind === "image" && this.imageDims
        ? `${this.imageDims.width}×${this.imageDims.height}`
        : this.line
          ? `L${this.line}${this.column ? `:${this.column}` : ""}`
          : "";

    return v_flex()
      .id("quick-preview-root")
      .size_full()
      .min_h(0)
      .overflow_hidden()
      .bg(t.background)
      .text_color(t.foreground)
      .text_size(13)
      .child(
        h_flex()
          .h(34)
          .flex_none()
          .px(10)
          .gap(8)
          .items_center()
          .border_b(1)
          .border_color(t.border)
          .bg(t.chrome)
          .child(
            h_flex()
              .id("qp-tabs-scroll")
              .flex_1()
              .min_w(0)
              .gap(4)
              .items_center()
              .overflow_x_scroll()
              .children(
                tabs.map((item, idx) => {
                  const active = item.path === this.filePath;
                  const label = item.line
                    ? `${baseName(item.path)}:${item.line}`
                    : baseName(item.path);
                  return h_flex()
                    .id(`qp-tab-${idx}`)
                    .px(8)
                    .py(3)
                    .gap(6)
                    .rounded(6)
                    .items_center()
                    .flex_none()
                    .text_size(12)
                    .cursor_pointer()
                    .tooltip(item.path)
                    .when(active, (el) => el.bg(t.selected).text_color(t.foreground).font_medium())
                    .when(!active, (el) =>
                      el.text_color(t.muted).hover((s) => s.bg(t.hover).text_color(t.foreground))
                    )
                    .on_click((_e, cx) => this.openHistoryItem(item, cx))
                    .child(div().max_w(160).truncate().child(label))
                    .when(tabs.length > 1, (el) =>
                      el.child(
                        div()
                          .id(`qp-tab-close-${idx}`)
                          .size(14)
                          .flex()
                          .items_center()
                          .justify_center()
                          .rounded(3)
                          .text_color(t.dim)
                          .hover((s) => s.bg(t.hover).text_color(t.foreground))
                          .on_click((_e, cx) => {
                            cx.stop_propagation();
                            this.closeHistoryItem(item.path, cx);
                          })
                          .child(svg("mods/pane/close.svg").size(10))
                      )
                    );
                })
              )
          )
          .when(Boolean(meta), (el) =>
            el.child(div().flex_none().text_size(11).text_color(t.dim).child(meta))
          )
          .when(this.kind === "markdown", (el) =>
            el.child(
              h_flex()
                .flex_none()
                .gap(2)
                .items_center()
                .child(
                  pillBtn("qp-mode-preview", "Preview", this.mode === "preview", (_e, cx) => {
                    this.mode = "preview";
                    cx.notify();
                  })
                )
                .child(
                  pillBtn("qp-mode-source", "Source", this.mode === "source", (_e, cx) => {
                    this.mode = "source";
                    cx.notify();
                  })
                )
            )
          )
          .when(this.kind === "image", (el) =>
            el.child(
              h_flex()
                .flex_none()
                .gap(2)
                .items_center()
                .children(
                  ZOOM_STEPS.map((z) =>
                    pillBtn(
                      `qp-zoom-${z}`,
                      z === "fit" ? "Fit" : `${Math.round(z * 100)}%`,
                      this.zoom === z,
                      (_e, cx) => {
                        this.zoom = z;
                        cx.notify();
                      }
                    )
                  )
                )
            )
          )
          .when(this.kind === "code" || (this.kind === "markdown" && this.mode === "source"), (el) =>
            el.child(
              pillBtn("qp-wrap", "Wrap", this.softWrap, (_e, cx) => {
                this.softWrap = !this.softWrap;
                this.editor?.set_soft_wrap(this.softWrap);
                cx.notify();
              })
            )
          )
          .when(Boolean(this.filePath), (el) =>
            el.child(
              pillBtn("qp-open-ext", "Open", false, () => {
                openExternally(this.filePath).catch(() => {});
              })
            )
          )
      )
      .child(this.renderBody(t));
  }
}
