import * as fs from "fs/promises";
import { View, div, image, svg } from "gpui-kit";
import { Editor, EditorState, TextView, h_flex, v_flex } from "gpui-base";
import { appHome, checking, closeOverlay, exec, notify, openOverlay, panes, props, readTextFile, run, setShared, settings, shared, spaces, theme, watchFolder, window, writeTextFile } from "herdr";
import { LANG_MAP, MAX_TEXT_BYTES, PREVIEW_MOD, TABS_KEY, ZOOM_STEP, applyTabClose, baseName, classifyFile, computeFitScale, computeLineRange, computeTabLabels, dirName, extOf, fastBytesHash, fileIconPath, parseImageDimensions, resolveRelativePath, stepZoom, toggleDoubleClickZoom } from "./core.js";
import { openExternally, openInTerminalBrowser } from "./link.js";

const imageMemo = new Map(), appsByExt = new Map();
const syntaxFor = (t, isMd, dk) => {
  const b = dk ? { keyword: "#89b4fa", string: "#73daca", comment: "#6b7388", function: "#89b4fa", type: "#7dcfff", number: "#ff9e64", constant: "#2ac3de", boolean: "#2ac3de", variable: "#c0caf5", operator: "#89ddff", punctuation: "#9aa5ce", "string.escape": "#ff9e64" } : { keyword: t.ansi4, string: t.ansi2, comment: t.dim, function: t.ansi4, type: t.ansi6, number: t.ansi3, constant: t.ansi6, boolean: t.ansi6, operator: t.muted, punctuation: t.muted };
  return isMd ? { ...b, heading: dk ? "#89b4fa" : t.ansi4, strong: t.foreground, emphasis: dk ? "#e0af68" : t.ansi3, code: dk ? "#73daca" : t.ansi2, quote: dk ? "#7f889e" : t.muted, list: dk ? "#bb9af7" : t.ansi5, link: t.accent } : b;
};
const JXA = `ObjC.import("AppKit");function run(a){if(!a[0])return"[]";const u=$.NSURL.fileURLWithPath(a[0]),w=$.NSWorkspace.sharedWorkspace,f=$.NSFileManager.defaultManager,ok=x=>{const p=x&&x.path&&ObjC.unwrap(x.path);if(!p||p.includes("/Library/Caches/")||/\\/herdr\\.app(\\/|$)/i.test(p))return null;const n=(ObjC.unwrap(f.displayNameAtPath(p))||"").replace(/\\.app$/i,"");return n?{path:p,name:n}:null;},o=[],s=new Set(),d=ok(w.URLForApplicationToOpenURL(u));if(d){s.add(d.path);o.push({...d,isDefault:true});}const l=w.URLsForApplicationsToOpenURL(u),c=l?l.count:0;for(let i=0;i<c&&o.length<8;i++){const x=ok(l.objectAtIndex(i));if(x&&!s.has(x.path)){s.add(x.path);o.push({...x,isDefault:false});}}return JSON.stringify(o);}`;
const resolveApps = async (fp) => {
  if (!fp || window()?.platform !== "macos") return [];
  const k = extOf(fp) || "__none__";
  if (appsByExt.has(k)) return appsByExt.get(k);
  const r = await exec("/usr/bin/osascript", ["-l", "JavaScript", "-e", JXA, fp], { timeout: 6000 }).catch(() => ({ code: 1 }));
  try { return appsByExt.set(k, r.code === 0 ? JSON.parse(r.stdout.trim() || "[]") : []).get(k); } catch { return []; }
};
const isMac = () => window()?.platform === "macos";
const openWith = (fp, app) => (app && isMac() ? exec("/usr/bin/open", ["-a", app, fp]) : openExternally(fp));
const copyPath = (p) => (isMac() ? exec("/bin/sh", ["-c", 'printf "%s" "$1" | /usr/bin/pbcopy', "qp", p]) : exec("cmd", ["/c", `echo|set /p="${p}"|clip`]));

export default class QuickPreview extends View {
  init(_p, cx) {
    const p = props() ?? {};
    this.isMenu = Boolean(p.menu); this.focusHandle = cx.focus_handle();
    if (this.isMenu) {
      Object.assign(this, { menuPath: p.filePath || "", menuApps: Array.isArray(p.apps) ? p.apps : [], menuIndex: 0 });
      this.focusHandle.focus();
      if (!checking() && this.menuPath && !this.menuApps.length) cx.spawn(async (cx) => { this.menuApps = await resolveApps(this.menuPath); cx.notify(); });
      return;
    }
    Object.assign(this, { paneId: null, tabKey: p.tabKey || null, lastSeq: 0, tabList: [], activePath: null, sessions: new Map(), hoveredTab: null, imgHovered: false, viewport: { width: 640, height: 480 }, watchHandle: null, watchedDir: null });
    if (checking()) return;
    this.resolveOwnPane();
    const st = shared(TABS_KEY)?.[this.tabKey || "global"];
    const seed = Array.isArray(p.tabs) && p.tabs.length ? p.tabs : p.path && !(st?.items?.length && (st.seq ?? 0) >= (p.seq ?? 0)) ? [p] : null;
    if (seed) {
      this.lastSeq = p.seq || Date.now();
      this.tabList = seed.filter((i) => i?.path).map(({ path, line = null, column = null }) => ({ path, line, column }));
      if (this.tabList.length) this.activateTab(this.tabList.find((i) => i.path === p.activePath)?.path ?? this.tabList[0].path, cx, { fromRender: true, line: p.line ?? null, column: p.column ?? null });
    } else if (st?.items?.length) this.applyShared(st, cx, { fromRender: true });
    else this.syncFromShared(cx, { fromRender: true });
  }
  close() { for (const s of this.sessions.values()) s.editor?.release(); this.sessions.clear(); this.watchHandle?.cancel?.(); }
  cur() { return this.activePath ? this.sessions.get(this.activePath) ?? null : null; }
  resolveOwnPane() {
    const all = panes(), f = props()?.tabKey, fixed = typeof f === "string" && f && f !== "global" ? f : null;
    if (fixed) this.tabKey = fixed;
    const hit = (this.paneId && all.find((p) => p.pane === this.paneId && p.mod === PREVIEW_MOD && (!fixed || p.tab === fixed)))
      || (this.tabKey && this.tabKey !== "global" && all.find((p) => p.mod === PREVIEW_MOD && p.tab === this.tabKey))
      || (fixed ? null : all.find((p) => p.mod === PREVIEW_MOD && p.tab === spaces().find((s) => s.active)?.tabs?.find((t) => t.active)?.id) || all.find((p) => p.mod === PREVIEW_MOD && p.focused) || null);
    if (hit) { this.paneId = hit.pane; this.tabKey = hit.tab; } else if (!this.tabKey) this.paneId = null;
    return hit;
  }
  persist(seq) {
    const k = this.tabKey || "global", next = { ...(shared(TABS_KEY) ?? {}) };
    if (!this.tabList.length) delete next[k]; else next[k] = { items: this.tabList.map(({ path, line = null, column = null }) => ({ path, line, column })), activePath: this.activePath, seq };
    setShared(TABS_KEY, next);
  }
  applyShared(st, cx, opts = {}) {
    this.lastSeq = st.seq || Date.now();
    const items = (st.items ?? []).filter((i) => i?.path), keep = new Set(items.map((i) => i.path));
    for (const [p, s] of this.sessions) if (!keep.has(p)) { s.editor?.release(); this.sessions.delete(p); }
    this.tabList = items.map(({ path, line = null, column = null }) => ({ path, line, column }));
    const target = (keep.has(st.activePath) && st.activePath) || items.at(-1)?.path, ent = this.tabList.find((i) => i.path === target);
    if (target) this.activateTab(target, cx, { fromRender: opts.fromRender ?? true, line: ent?.line ?? null, column: ent?.column ?? null });
  }
  syncFromShared(cx, opts = {}) {
    if (checking()) return;
    this.resolveOwnPane();
    const st = shared(TABS_KEY)?.[this.tabKey || "global"];
    if (st?.items?.length && st.seq !== this.lastSeq) this.applyShared(st, cx, opts);
  }
  ensureWatch(fp, cx) {
    const dir = dirName(fp);
    if (checking() || (this.watchedDir === dir && this.watchHandle)) return;
    this.watchHandle?.cancel?.(); this.watchedDir = dir;
    cx.spawn(async (cx) => {
      try {
        while (this.watchedDir === dir && this.activePath) {
          const ch = await (this.watchHandle = watchFolder(dir)), s = this.cur();
          if (!s || this.watchedDir !== dir || dirName(s.path) !== dir) break;
          if ((!Array.isArray(ch) || ch.some((p) => p === s.path || baseName(p) === baseName(s.path))) && !s.isDirty) { imageMemo.delete(s.path); this.loadSession(s, s.line, s.column, cx, { silent: true }); }
        }
      } catch { if (this.watchedDir === dir) this.watchHandle = null; }
    });
  }
  activateTab(fp, cx, opts = {}) {
    const changed = this.activePath !== fp; this.activePath = fp;
    let s = this.sessions.get(fp);
    if (!s) { const k = classifyFile(fp); this.sessions.set(fp, (s = { path: fp, line: opts.line ?? null, column: opts.column ?? null, kind: k, mode: k === "markdown" ? "preview" : "source", loading: false, loaded: false, error: null, markdownText: "", savedContent: "", isDirty: false, isSaving: false, isTruncated: false, editor: null, imageAsset: null, imageDims: null, zoomMode: "fit", zoomScale: 1, loadGen: 0 })); }
    if (opts.line) { s.line = opts.line; s.column = opts.column ?? null; }
    if (opts.persist) this.persist((this.lastSeq = Date.now()));
    if (this.paneId && !opts.fromRender && changed) run("pane.rename", { pane: this.paneId, name: baseName(fp) });
    this.ensureWatch(fp, cx);
    if (!s.loaded && !s.loading) return this.loadSession(s, s.line, s.column, cx, opts);
    if (s.editor && opts.line) { const r = computeLineRange(s.editor.value(), opts.line, opts.column); if (r) s.editor.set_selected_range(r); }
    if (!opts.fromRender) cx.notify();
  }
  closeTab(fp, cx) {
    const res = applyTabClose(this.tabList, this.activePath, fp);
    if (res.items.length === this.tabList.length) return;
    this.sessions.get(fp)?.editor?.release(); this.sessions.delete(fp); this.tabList = res.items;
    if (!res.activePath) { this.activePath = null; this.persist((this.lastSeq = Date.now())); const o = this.resolveOwnPane(); if (o?.pane) run("pane.close", { pane: o.pane }); return; }
    this.activateTab(res.activePath, cx, { persist: true });
  }
  loadSession(s, line, col, cx, opts = {}) {
    const gen = ++s.loadGen; s.line = line ?? null; s.column = col ?? null;
    if (!opts.silent) { s.loading = true; s.error = null; if (!opts.fromRender) cx.notify(); }
    if (s.kind === "image") return this.loadImage(s, gen, opts.silent, cx);
    const setErr = (m) => { s.error = m; s.editor?.release(); s.editor = null; };
    cx.spawn(async (cx) => {
      try {
        const raw = await readTextFile(s.path);
        if (gen !== s.loadGen) return;
        if (raw === null) return setErr("File not found or unreadable");
        if (raw.includes("\0")) return setErr("Binary file · click Open with… to view externally");
        const trunc = raw.length > MAX_TEXT_BYTES, val = trunc ? `${raw.slice(0, MAX_TEXT_BYTES)}\n\n… (truncated at 450 KB)` : raw;
        const ext = extOf(s.path), t = theme(), f = settings();
        Object.assign(s, { markdownText: s.kind === "markdown" ? val : "", savedContent: val, isTruncated: trunc, isDirty: false });
        s.editor?.release();
        const ed = EditorState.new({ language: LANG_MAP[ext] ?? (ext || "txt"), value: val, readonly: trunc, soft_wrap: true, line_numbers: true, folding: false, font_family: f.font_family, font_size: f.font_size, syntax: syntaxFor(t, s.kind === "markdown", Boolean(f?.dark ?? true)) });
        ed.on("change", (_e, cx) => { const d = s.editor === ed && !s.isTruncated && ed.value() !== s.savedContent; if (d !== s.isDirty) { s.isDirty = d; cx.notify(); } });
        if (line > 0) { const r = computeLineRange(val, line, col); if (r) ed.set_selected_range(r); }
        s.editor = ed; s.error = null;
      } catch (err) { if (gen === s.loadGen) setErr(String(err?.message || err)); }
      finally { if (gen === s.loadGen) { s.loaded = true; s.loading = false; if (this.activePath === s.path) cx.notify(); } }
    });
  }
  loadImage(s, gen, bypass, cx) {
    const memo = !bypass && imageMemo.get(s.path);
    if (memo) return Object.assign(s, { imageAsset: memo.asset, imageDims: memo.dims, error: null, loaded: true, loading: false });
    cx.spawn(async (cx) => {
      const dir = `${appHome()}/mods/${PREVIEW_MOD}/.cache`, ext = extOf(s.path) || "png";
      try {
        const bytes = await fs.readFile(s.path);
        if (gen !== s.loadGen) return;
        const name = `${fastBytesHash(bytes)}.${ext}`, dest = `${dir}/${name}`;
        if (!(await fs.exists(dest).catch(() => false))) { await fs.mkdir(dir, { recursive: true }); await fs.writeFile(dest, bytes); }
        const entry = { asset: `mods/${PREVIEW_MOD}/.cache/${name}`, dims: parseImageDimensions(bytes) };
        imageMemo.set(s.path, entry); Object.assign(s, { imageAsset: entry.asset, imageDims: entry.dims, error: null });
      } catch {
        const name = `${Date.now().toString(36)}.${ext}`;
        const r = await exec("/bin/sh", ["-c", 'mkdir -p "$1" && cp -f "$2" "$3"', "qp", dir, s.path, `${dir}/${name}`]).catch(() => ({ code: 1, stderr: "" }));
        if (gen !== s.loadGen) return;
        if (r.code !== 0) { s.error = /No such file/i.test(r.stderr || "") ? "File not found" : r.stderr || "Failed to load image"; s.imageAsset = null; }
        else Object.assign(s, { imageAsset: `mods/${PREVIEW_MOD}/.cache/${name}`, imageDims: null, error: null });
      } finally { if (gen === s.loadGen) { s.loaded = true; s.loading = false; if (this.activePath === s.path) cx.notify(); } }
    });
  }
  saveSession(s, cx) {
    if (!s?.editor || s.isTruncated || !s.isDirty || s.isSaving) return;
    const val = s.editor.value(), exp = s.savedContent; s.isSaving = true; cx.notify();
    cx.spawn(async (cx) => {
      try { await writeTextFile(s.path, val, exp); s.savedContent = val; if (s.kind === "markdown") s.markdownText = val; s.isDirty = s.editor?.value() !== val; }
      catch (err) { notify({ title: "Save failed", body: String(err?.message || err), level: "error" }); }
      finally { s.isSaving = false; cx.notify(); }
    });
  }
  handleKeyDown(e, cx) {
    const ks = e.keystroke, s = this.cur(), i = this.tabList.findIndex((x) => x.path === this.activePath);
    if (this.tabList.length > 1 && ["ctrl-tab", "cmd-shift-]", "ctrl-shift-tab", "cmd-shift-["].includes(ks)) {
      cx.stop_propagation(); return this.activateTab(this.tabList[(i + (ks.includes("shift-tab") || ks.endsWith("[") ? -1 : 1) + this.tabList.length) % this.tabList.length].path, cx, { persist: true });
    }
    if (!s) return;
    if (ks === "cmd-s" && (s.kind === "code" || (s.kind === "markdown" && s.mode === "source"))) { cx.stop_propagation(); return this.saveSession(s, cx); }
    if (ks === "cmd-r") { cx.stop_propagation(); imageMemo.delete(s.path); return this.loadSession(s, s.line, s.column, cx); }
    if (s.kind === "image" && ["cmd-=", "cmd-+", "cmd--", "cmd-0"].includes(ks)) { cx.stop_propagation(); Object.assign(s, ks === "cmd-0" ? { zoomMode: "fit", zoomScale: 1 } : stepZoom(s.zoomMode, s.zoomScale, computeFitScale(s.imageDims, this.viewport), ks === "cmd--" ? 1 / ZOOM_STEP : ZOOM_STEP)); cx.notify(); }
  }

  renderMenu() {
    const t = theme(), primary = this.menuApps.find((a) => a.isDefault) ?? this.menuApps[0];
    const others = this.menuApps.filter((a) => !primary || a.path !== primary.path).slice(0, 7);
    const items = [
      { icon: "app-window", label: primary ? `Open in ${primary.name}` : "Open in Default App", fn: () => openWith(this.menuPath, primary?.path) },
      { icon: "folder-open", label: isMac() ? "Reveal in Finder" : "Reveal in File Manager", fn: () => (isMac() ? exec("/usr/bin/open", ["-R", this.menuPath]) : openExternally(dirName(this.menuPath))) },
      { icon: "copy", label: "Copy Path", fn: () => copyPath(this.menuPath) },
      ...others.map((a) => ({ icon: "app-window", label: a.name, group: true, fn: () => openWith(this.menuPath, a.path) })),
    ];
    const first = items.findIndex((i) => i.group);
    const go = (i) => { if (props()?.overlay) closeOverlay(props().overlay); items[i]?.fn().catch((e) => notify({ title: "Open failed", body: String(e?.message || e), level: "error" })); };
    return v_flex().id("qp-open-menu").track_focus(this.focusHandle).w_full().min_h(0).p(5).bg(t.popover).text_size(12.5)
      .on_key_down((e, cx) => {
        if (e.key === "down" || e.key === "up") { this.menuIndex = (this.menuIndex + (e.key === "down" ? 1 : items.length - 1)) % items.length; cx.notify(); }
        else if (e.key === "enter") go(this.menuIndex);
        else if (e.key === "escape" && props()?.overlay) closeOverlay(props().overlay);
      })
      .children(items.map((it, i) => v_flex().when(i === first, (el) => el.child(div().mx(7).my(4).h(1).bg(t.border)).child(div().px(9).pt(2).pb(3).text_size(10.5).font_medium().text_color(t.dim).child("Open With")))
        .child(h_flex().id(`qp-mi-${i}`).h(30).px(8).gap(8).rounded(6).items_center().cursor_pointer().text_color(t.foreground).when(i === this.menuIndex, (e) => e.bg(t.selected)).hover((st) => st.bg(t.hover)).on_hover((h, cx) => { if (h && this.menuIndex !== i) { this.menuIndex = i; cx.notify(); } }).on_click(() => go(i)).child(svg(`mods/${PREVIEW_MOD}/icons/${it.icon}.svg`).size(13.5).flex_none().text_color(t.muted)).child(div().flex_1().min_w(0).truncate().child(it.label)))));
  }

  render(cx) {
    if (this.isMenu) return this.renderMenu();
    this.syncFromShared(cx, { fromRender: true });
    const t = theme(), s = this.cur(), labels = computeTabLabels(this.tabList);
    const btn = (id, ic, lb, dis, fn) => div().id(id).size(22).flex_none().flex().items_center().justify_center().rounded(4).text_color(dis ? t.dim : t.muted).accessibility_label(lb).tooltip(lb).when(dis, (e) => e.opacity(0.42)).when(!dis, (e) => e.cursor_pointer().hover((st) => st.bg(t.hover).text_color(t.foreground)).on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(fn)).child(svg(`mods/${PREVIEW_MOD}/icons/${ic}.svg`).size(13.5));
    const showEdit = Boolean(s && (s.kind === "code" || (s.kind === "markdown" && s.mode === "source")));
    const body = () => {
      if (!s) return div().flex_1().p(16).text_color(t.dim).child("Cmd-click a file path or image in a terminal to preview it here.");
      if (s.loading && !s.editor && !s.imageAsset && !s.markdownText) return div().flex_1().p(16).text_color(t.dim).child("Loading…");
      if (s.error) return v_flex().flex_1().p(18).gap(8).child(div().text_color(t.blocked).font_medium().child(s.error)).child(div().text_size(12).text_color(t.dim).child(s.path));
      if (s.kind === "image") {
        if (!s.imageAsset) return div().flex_1().p(16).text_color(t.dim).child("No image");
        const fit = computeFitScale(s.imageDims, this.viewport), sc = s.zoomMode === "fit" ? fit : s.zoomScale, custom = s.zoomMode === "custom";
        const el = s.imageDims ? image(s.imageAsset).w(Math.max(24, Math.round(s.imageDims.width * sc))).h(Math.max(24, Math.round(s.imageDims.height * sc))) : image(s.imageAsset).max_w(Math.max(120, Math.round((this.viewport.width - 40) * (custom ? sc : 1)))).max_h(Math.max(120, Math.round((this.viewport.height - 40) * (custom ? sc : 1))));
        const badge = custom ? `${Math.round(sc * 100)}%` : s.imageDims ? `${s.imageDims.width} × ${s.imageDims.height}` : "";
        return div().relative().flex_1().min_h(0).overflow_hidden().on_hover((h, cx) => { if (h !== this.imgHovered) { this.imgHovered = h; cx.notify(); } })
          .on_pinch((e, cx) => { if (Number.isFinite(e.delta) && e.delta) { cx.stop_propagation(); Object.assign(s, stepZoom(s.zoomMode, s.zoomScale, fit, 1 + e.delta)); cx.notify(); } })
          .on_scroll_wheel((e, cx) => { if ((e.modifiers?.platform || e.modifiers?.alt) && e.delta?.y) { cx.stop_propagation(); Object.assign(s, stepZoom(s.zoomMode, s.zoomScale, fit, Math.pow(1.0025, -e.delta.y))); cx.notify(); } })
          .on_size_change((sz, cx) => { if (Math.abs(sz.width - this.viewport.width) > 4 || Math.abs(sz.height - this.viewport.height) > 4) { this.viewport = { width: Math.round(sz.width), height: Math.round(sz.height) }; cx.notify(); } })
          .child(v_flex().id("qp-img-scroll").size_full().overflow_y_scrollbar().overflow_x_scroll().p(20).items_center().justify_center().child(div().id("qp-img-canvas").flex_none().cursor_pointer().on_mouse_down("left", (e, cx) => { this.focusHandle.focus(); if (e.click_count === 2) { cx.stop_propagation(); Object.assign(s, toggleDoubleClickZoom(s.zoomMode, fit)); cx.notify(); } }).child(el)))
          .when(Boolean(badge) && (custom || this.imgHovered), (r) => r.child(div().id("qp-img-badge").absolute().right(12).bottom(12).px(7).py(3).rounded(6).bg(custom ? t.raised : t.chrome).border_1().border_color(t.border).text_size(11).text_color(custom ? t.foreground : t.dim).opacity(custom ? 0.92 : 0.72).when(custom, (b) => b.cursor_pointer().tooltip("Reset zoom to Fit (Cmd+0)").hover((st) => st.bg(t.hover)).on_click((_e, cx) => { s.zoomMode = "fit"; s.zoomScale = 1; cx.notify(); })).child(badge)));
      }
      if (s.kind === "markdown" && s.mode === "preview") return v_flex().id("qp-md-scroll").flex_1().min_h(0).overflow_y_scrollbar().px(24).py(18).child(TextView.markdown(`qp-md-${s.path}`, s.markdownText).selectable(true).raw_html(false).on_link_click((url, cx) => {
        if (/^https?:\/\//i.test(url)) return cx.spawn(async () => { if (!(await openInTerminalBrowser(url, { tabId: this.tabKey, paneId: this.paneId }))) await openExternally(url).catch(() => {}); });
        const rel = resolveRelativePath(s.path, url);
        if (rel) { if (!this.tabList.some((i) => i.path === rel)) this.tabList = [...this.tabList, { path: rel, line: null, column: null }]; this.activateTab(rel, cx, { persist: true }); }
      }));
      return s.editor ? Editor.new(s.editor).font_family(settings().font_family).text_size(settings().font_size).flex_1().min_h(0) : div().flex_1();
    };
    const apps = s ? appsByExt.get(extOf(s.path) || "__none__") ?? [] : [];
    const menuH = apps.length ? Math.min(340, 106 + Math.min(7, Math.max(0, apps.length - 1)) * 30 + (apps.length > 1 ? 30 : 0)) : 240;
    return v_flex().id("quick-preview-root").size_full().min_h(0).overflow_hidden().track_focus(this.focusHandle).on_key_down((e, cx) => this.handleKeyDown(e, cx)).bg(t.background).text_color(t.foreground).text_size(13)
      .when(this.tabList.length > 0, (r) => r.child(h_flex().id("qp-tab-strip").h(30).flex_none().w_full().overflow_x_scroll().border_b_1().border_color(t.border).children(this.tabList.map((it, i) => {
        const act = it.path === this.activePath, hov = it.path === this.hoveredTab, dirty = Boolean(this.sessions.get(it.path)?.isDirty);
        return h_flex().id(`qp-ftab-${i}`).h_full().px(10).gap(6).items_center().flex_none().cursor_pointer().border_r_1().border_color(t.border).tooltip(it.path).when(act, (e) => e.bg(t.hover).text_color(t.foreground).font_medium()).when(!act, (e) => e.text_color(t.dim).hover((st) => st.bg(t.hover).text_color(t.muted)))
          .on_hover((h, cx) => { const n = h ? it.path : this.hoveredTab === it.path ? null : this.hoveredTab; if (n !== this.hoveredTab) { this.hoveredTab = n; cx.notify(); } })
          .on_mouse_down("middle", (_e, cx) => { cx.stop_propagation(); this.closeTab(it.path, cx); }).on_click((_e, cx) => { if (!act) this.activateTab(it.path, cx, { persist: true }); })
          .child(svg(fileIconPath(it.path)).size(12.5).flex_none().text_color(act ? t.muted : t.dim)).child(div().max_w(160).truncate().text_size(12).child(labels.get(it.path)))
          .child(div().id(`qp-x-${i}`).size(16).flex_none().flex().items_center().justify_center().rounded(3).when(dirty && !hov, (sl) => sl.child(div().size(6).rounded(3).bg(t.accent))).when((!dirty || hov) && (act || hov), (sl) => sl.text_color(t.dim).hover((st) => st.bg(t.hover).text_color(t.foreground)).on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => { cx.stop_propagation(); this.closeTab(it.path, cx); }).child(svg("mods/pane/close.svg").size(10))));
      }))))
      .child(h_flex().h(30).flex_none().px(12).gap(6).items_center().border_b_1().border_color(t.border)
        .child(svg(fileIconPath(s?.path)).size(13.5).flex_none().text_color(t.dim))
        .child(div().id("qp-file-path").flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).when(Boolean(s), (e) => e.drag_paths([s.path]).tooltip(s.path)).child(s?.path || "Quick Preview"))
        .when(Boolean(s), (r) => r.child(h_flex().flex_none().gap(4).items_center()
          .when(showEdit, (rw) => rw.child(btn("qp-revert", "revert", "Revert", !s.isDirty, (_e, cx) => { s.editor?.set_value(s.savedContent); s.isDirty = false; cx.notify(); })).child(btn("qp-save", "save", s.isTruncated ? "Read-only (>450 KB)" : "Save (Cmd+S)", !(s.isDirty && !s.isSaving && !s.isTruncated), (_e, cx) => this.saveSession(s, cx))))
          .child(btn("qp-refresh", "refresh", "Refresh (Cmd+R)", false, (_e, cx) => { imageMemo.delete(s.path); this.loadSession(s, s.line, s.column, cx); }))
          .when(s.kind === "markdown", (rw) => rw.child(btn("qp-md-toggle", s.mode === "preview" ? "code" : "eye", s.mode === "preview" ? "Edit source" : "Preview Markdown", false, (_e, cx) => { s.mode = s.mode === "preview" ? "source" : "preview"; cx.notify(); })))
          .child(btn("qp-open-ext", "external", "Open with…", false, () => openOverlay({ mod: PREVIEW_MOD, kind: "popup", at: "pointer", width: 236, height: menuH, props: { menu: true, filePath: s.path, apps } }))))))
      .child(body());
  }
}
