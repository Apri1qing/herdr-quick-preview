// Deterministic seedable PRNG and lightweight property-based testing harness (zero npm deps).
export function createRng(seed = Number(process.env.SEED || 0x51a7c3d1)) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const gen = {
  int: (min, max) => (r) => min + Math.floor(r() * (max - min + 1)),
  float: (min, max) => (r) => min + r() * (max - min),
  bool: (r) => r() < 0.5,
  pick: (arr) => (r) => arr[Math.floor(r() * arr.length)],
  array: (item, min = 0, max = 12) => (r) => {
    const n = min + Math.floor(r() * (max - min + 1));
    return Array.from({ length: n }, () => item(r));
  },
  bytes: (min = 0, max = 128) => (r) => {
    const n = min + Math.floor(r() * (max - min + 1));
    const buf = new Uint8Array(n);
    for (let i = 0; i < n; i++) buf[i] = Math.floor(r() * 256);
    return buf;
  },
  pathSegment: (r) => {
    const pool = Array.from("abcxyz019_- 中文文档测试 #hash?query%20🚀.");
    const n = 1 + Math.floor(r() * 10);
    let out = "";
    for (let i = 0; i < n; i++) {
      const ch = pool[Math.floor(r() * pool.length)];
      out += ch === "/" ? "_" : ch;
    }
    return out === "." || out === ".." ? "seg" : out;
  },
  multiLineText: (r) => {
    const lines = Math.floor(r() * 18);
    const chars = Array.from("abcXYZ0123_-中文🚀 \t");
    return Array.from({ length: lines }, () => {
      const w = Math.floor(r() * 24);
      let line = "";
      for (let i = 0; i < w; i++) line += chars[Math.floor(r() * chars.length)];
      return line;
    }).join("\n");
  },
};

export function forall(label, generator, predicate, runs = 300) {
  const seed = Number(process.env.SEED || 0x51a7c3d1);
  const rng = createRng(seed);
  for (let i = 0; i < runs; i++) {
    const sample = generator(rng);
    let ok = false;
    try {
      ok = predicate(sample, i) !== false;
    } catch (err) {
      throw new Error(`Property failed: ${label}\nseed=${seed} run=${i}\nsample=${JSON.stringify(sample)}\nerror=${err?.stack || err}`);
    }
    if (!ok) {
      throw new Error(`Property falsified: ${label}\nseed=${seed} run=${i}\nsample=${JSON.stringify(sample)}`);
    }
  }
}
