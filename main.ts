// Last-Line Deduper: keep each line's last occurrence, byte-exactly.
// One backward pass over the raw buffer (no decoding, so BOM, CR and
// U+2028 inside a line are just bytes), hashing each line as it is
// scanned. Kept lines live in an open-addressing table and every hash
// hit is byte-verified, so correctness never depends on hash strength
// and planted collisions cost a compare, never a wrong answer.
// Kept segments are copied out in ascending order, contiguous runs
// coalesced into one native copy.
import fs from "node:fs";
import path from "node:path";

function dedup(buf) {
  const n = buf.length;
  if (n === 0) return buf;

  // Table entries: line start (+1, 0 = empty), line length, line hash.
  let cap = 1024;
  while (cap < n / 6) cap <<= 1;
  let mask = cap - 1;
  let tStart = new Int32Array(cap);
  let tLen = new Int32Array(cap);
  let tHash = new Uint32Array(cap);
  let used = 0;

  const keptStart = [];
  const keptEnd = []; // segment end, including the trailing newline
  let total = 0;

  let end = buf[n - 1] === 10 ? n - 1 : n; // end of current line
  let h = 2166136261;
  for (let i = end - 1; ; i--) {
    if (i >= 0 && buf[i] !== 10) {
      h = Math.imul(h ^ buf[i], 16777619);
      continue;
    }
    const start = i + 1;
    const len = end - start;
    const hh = Math.imul(h ^ len, 16777619) >>> 0;
    let idx = hh & mask;
    let dup = false;
    for (;;) {
      const s = tStart[idx];
      if (s === 0) break;
      if (tHash[idx] === hh && tLen[idx] === len &&
          buf.compare(buf, s - 1, s - 1 + len, start, end) === 0) {
        dup = true;
        break;
      }
      idx = (idx + 1) & mask;
    }
    if (!dup) {
      tStart[idx] = start + 1;
      tLen[idx] = len;
      tHash[idx] = hh;
      if (++used * 10 > cap * 7) {
        const oStart = tStart, oLen = tLen, oHash = tHash, oCap = cap;
        cap <<= 1;
        mask = cap - 1;
        tStart = new Int32Array(cap);
        tLen = new Int32Array(cap);
        tHash = new Uint32Array(cap);
        for (let j = 0; j < oCap; j++) {
          const s = oStart[j];
          if (s === 0) continue;
          let k = oHash[j] & mask;
          while (tStart[k] !== 0) k = (k + 1) & mask;
          tStart[k] = s;
          tLen[k] = oLen[j];
          tHash[k] = oHash[j];
        }
      }
      const segEnd = end < n ? end + 1 : end;
      keptStart.push(start);
      keptEnd.push(segEnd);
      total += segEnd - start;
    }
    if (i < 0) break;
    end = i;
    h = 2166136261;
  }

  const out = Buffer.allocUnsafe(total + 1);
  let w = 0;
  let i = keptStart.length - 1;
  while (i >= 0) {
    const runStart = keptStart[i];
    let runEnd = keptEnd[i];
    while (i > 0 && keptStart[i - 1] === runEnd) {
      i--;
      runEnd = keptEnd[i];
    }
    buf.copy(out, w, runStart, runEnd);
    w += runEnd - runStart;
    i--;
  }
  if (w === 0 || out[w - 1] !== 10) out[w++] = 10;
  return out.subarray(0, w);
}

const inDir = process.env.MAKEFUN_INPUT_DIR || "/input";
const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
for (const name of fs.readdirSync(inDir)) {
  if (!name.endsWith(".in")) continue;
  const data = fs.readFileSync(path.join(inDir, name));
  fs.writeFileSync(path.join(outDir, name.slice(0, -3) + ".out"), dedup(data));
}
