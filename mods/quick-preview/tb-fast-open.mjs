// Direct Unix-socket opener & 120s idle-expiring loopback bridge for terminal-browser.
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const IDLE_MS = 120_000, ttyCache = new Map();
const toUrl = (a) => (/^(https?|file):\/\//i.test(a) ? a : pathToFileURL(path.resolve(a)).href);
const norm = (u) => { try { return decodeURI(new URL(u).href); } catch { return String(u || ""); } };

function resolveTty(hint) {
  const s = String(hint || "").trim();
  if (!s) return null;
  if (s.startsWith("/dev/")) return s;
  if (!/^\d+$/.test(s)) return null;
  const hit = ttyCache.get(s);
  if (hit && Date.now() - hit.at < 30_000) return hit.tty;
  try {
    const o = execFileSync("ps", ["-o", "tty=", "-p", s], { encoding: "utf8", timeout: 800 }).trim();
    const tty = o && o !== "??" && o !== "?" ? (o.startsWith("/dev/") ? o : `/dev/${o}`) : null;
    return tty ? (ttyCache.set(s, { tty, at: Date.now() }), tty) : null;
  } catch { return null; }
}
function listSockets(root = path.join(os.homedir(), ".local", "state")) {
  const out = [];
  try { for (const d of fs.readdirSync(root)) if (d.startsWith("terminal-browser")) try { for (const f of fs.readdirSync(path.join(root, d, "instances"))) if (f.endsWith(".sock")) out.push(path.join(root, d, "instances", f)); } catch {} } catch {}
  return out;
}

const sendControl = (sock, payload) => new Promise((resolve) => {
  const c = net.connect(sock); let buf = "", done = false;
  const end = (v) => { if (!done) { done = true; c.destroy(); resolve(v); } };
  c.setTimeout(250, () => end(null)).on("error", () => end(null)).on("data", (d) => {
    buf += d; const nl = buf.indexOf("\n");
    if (nl >= 0) try { const r = JSON.parse(buf.slice(0, nl)); end(r?.ok ? r.data : null); } catch { end(null); }
  });
  c.write(`${JSON.stringify(payload)}\n`);
});

export async function openViaSocket(target, hint = "", stateRoot) {
  if (!target) return false;
  const url = toUrl(target), tty = resolveTty(hint);
  if (hint && !tty) return false;
  const states = (await Promise.all(listSockets(stateRoot).map(async (s) => {
    const data = await sendControl(s, { id: "1", cmd: "state" });
    return data ? { s, data } : null;
  }))).filter(Boolean);
  const match = tty ? states.find((x) => x.data?.tty === tty) : states.sort((a, b) => (b.data?.startedAt ?? 0) - (a.data?.startedAt ?? 0))[0];
  if (!match) return false;
  const nt = norm(url), ex = (match.data?.tabs ?? []).find((t) => norm(t?.url) === nt);
  if (ex?.id !== undefined && await sendControl(match.s, { id: "2", cmd: "activate-tab", tab: ex.id })) return true;
  return Boolean(await sendControl(match.s, { id: "2", cmd: "open-tab", url }));
}

function serve(portFile, stateRoot) {
  let timer;
  const bump = () => { clearTimeout(timer); timer = setTimeout(() => { try { fs.unlinkSync(portFile); } catch {} process.exit(0); }, IDLE_MS); };
  const srv = http.createServer((req, res) => {
    bump();
    if (req.method !== "POST" || req.url !== "/open") return res.writeHead(404).end();
    let body = "";
    req.on("data", (c) => { body += c; }).on("end", async () => {
      try {
        const { target, hint } = JSON.parse(body || "{}");
        res.writeHead((await openViaSocket(target, hint, stateRoot)) ? 200 : 404, { "content-type": "application/json" }).end('{"ok":true}');
      } catch { res.writeHead(400).end(); }
    });
  });
  srv.listen(0, "127.0.0.1", () => {
    fs.mkdirSync(path.dirname(portFile), { recursive: true });
    fs.writeFileSync(`${portFile}.tmp`, String(srv.address().port));
    fs.renameSync(`${portFile}.tmp`, portFile);
    bump();
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const [, , a, b, c] = process.argv;
  if (a === "--serve" && b) serve(b, c);
  else {
    if (c && !fs.existsSync(c)) spawn(process.execPath, [process.argv[1], "--serve", c], { detached: true, stdio: "ignore" }).unref();
    openViaSocket(a, b).then((ok) => process.exit(ok ? 0 : 2));
  }
}
