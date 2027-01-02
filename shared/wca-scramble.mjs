import {
  Cube,
  invert,
  scrambleAt,
  stickerGeometry,
  validateSize,
} from '../packages/engine/dist/index.js';

export const WCA_SCRAMBLE_GEN_VERSION = 2;

export function defaultGenVersionForSize(size) {
  validateSize(size);
  return size <= 3 ? WCA_SCRAMBLE_GEN_VERSION : 1;
}

const OUTER_18 = Object.freeze([
  'U', "U'", 'U2',
  'R', "R'", 'R2',
  'F', "F'", 'F2',
  'D', "D'", 'D2',
  'L', "L'", 'L2',
  'B', "B'", 'B2',
]);
const G1_10_IDX = Object.freeze([0, 1, 2, 5, 8, 9, 10, 11, 14, 17]); // U,U',U2, R2, F2, D,D',D2, L2, B2
const G1_10_FACE = Object.freeze([0, 0, 0, 1, 2, 3, 3, 3, 4, 5]);
const IS_G1_MOVE = Object.freeze([
  true, true, true,    // U, U', U2
  false, false, true,  // R2
  false, false, true,  // F2
  true, true, true,    // D, D', D2
  false, false, true,  // L2
  false, false, true,  // B2
]);
const URF_9 = Object.freeze(['U', "U'", 'U2', 'R', "R'", 'R2', 'F', "F'", 'F2']);

function validateIndex(value) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError('Scramble index must be a nonnegative safe integer');
  }
}

// ---------------------------------------------------------------------------
// Pure-JS synchronous SHA-256 CTR PRNG (full 256-bit seed entropy, zero deps,
// bit-for-bit identical across Browser and Node.js — never compresses seed to 32-bit!)
// ---------------------------------------------------------------------------
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);
const shaW = new Uint32Array(64);
const textEncoder = new TextEncoder();

function sha256Words(bytes) {
  const bitLen = bytes.length * 8;
  const padLen = ((bytes.length + 9 + 63) & ~63);
  const msg = new Uint8Array(padLen);
  msg.set(bytes);
  msg[bytes.length] = 0x80;
  const dv = new DataView(msg.buffer);
  dv.setUint32(padLen - 8, Math.floor(bitLen / 4294967296), false);
  dv.setUint32(padLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;

  for (let off = 0; off < padLen; off += 64) {
    for (let i = 0; i < 16; i++) shaW[i] = dv.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i++) {
      const s0 = ((shaW[i - 15] >>> 7) | (shaW[i - 15] << 25)) ^ ((shaW[i - 15] >>> 18) | (shaW[i - 15] << 14)) ^ (shaW[i - 15] >>> 3);
      const s1 = ((shaW[i - 2] >>> 17) | (shaW[i - 2] << 15)) ^ ((shaW[i - 2] >>> 19) | (shaW[i - 2] << 13)) ^ (shaW[i - 2] >>> 10);
      shaW[i] = (shaW[i - 16] + s0 + shaW[i - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + SHA256_K[i] + shaW[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }
  return new Uint32Array([h0, h1, h2, h3, h4, h5, h6, h7]);
}

function createSha256Stream(label) {
  const key = sha256Words(textEncoder.encode(label));
  const blockIn = new Uint8Array(36);
  const dv = new DataView(blockIn.buffer);
  for (let i = 0; i < 8; i++) dv.setUint32(i * 4, key[i], false);
  let counter = 0;
  let words = null;
  let wordIdx = 8;

  const nextU32 = () => {
    if (wordIdx >= 8) {
      dv.setUint32(32, counter >>> 0, false);
      counter++;
      words = sha256Words(blockIn);
      wordIdx = 0;
    }
    return words[wordIdx++];
  };

  // Rejection-sampled unbiased integer in [0, n)
  return (n) => {
    const limit = Math.floor(4294967296 / n) * n;
    while (true) {
      const r = nextU32();
      if (r < limit) return r % n;
    }
  };
}

function shuffle(randInt, arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = randInt(i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function permParity(perm) {
  let inv = 0;
  for (let i = 0; i < perm.length; i++) {
    for (let j = i + 1; j < perm.length; j++) {
      if (perm[i] > perm[j]) inv++;
    }
  }
  return inv & 1;
}

function encodePerm(perm, n) {
  let idx = 0;
  for (let i = 0; i < n - 1; i++) {
    let smaller = 0;
    for (let j = i + 1; j < n; j++) if (perm[j] < perm[i]) smaller++;
    idx = idx * (n - i) + smaller;
  }
  return idx;
}

function decodePerm(idx, n, out) {
  const used = new Uint8Array(n);
  let rem = idx;
  let fact = 1;
  for (let i = 2; i < n; i++) fact *= i;
  for (let i = 0; i < n; i++) {
    const q = Math.floor(rem / fact);
    rem %= fact;
    if (i < n - 1) fact = Math.floor(fact / (n - 1 - i));
    let count = 0;
    for (let v = 0; v < n; v++) {
      if (!used[v]) {
        if (count === q) {
          out[i] = v;
          used[v] = 1;
          break;
        }
        count++;
      }
    }
  }
}

const COMB = Array.from({ length: 13 }, () => new Int32Array(13));
for (let n = 0; n < 13; n++) {
  COMB[n][0] = 1;
  COMB[n][n] = 1;
  for (let k = 1; k < n; k++) COMB[n][k] = COMB[n - 1][k - 1] + COMB[n - 1][k];
}

function encodeComb(bits, n, k) {
  let idx = 0;
  let r = k;
  for (let i = n - 1; i >= 0 && r > 0; i--) {
    if (bits[i]) {
      idx += COMB[i][r];
      r--;
    }
  }
  return idx;
}

function decodeComb(idx, n, k, out) {
  out.fill(0);
  let rem = idx;
  let r = k;
  for (let i = n - 1; i >= 0 && r > 0; i--) {
    const c = COMB[i][r];
    if (rem >= c) {
      out[i] = 1;
      rem -= c;
      r--;
    }
  }
}

// ---------------------------------------------------------------------------
// Geometry helper: extract canonical corner & edge slots from @rubik/engine
// Corner order: 0:UFR, 1:UFL, 2:UBL, 3:UBR, 4:DFR, 5:DFL, 6:DBL, 7:DBR
// Edge order:   0..7 U/D (UR,UF,UL,UB,DR,DF,DL,DB), 8..11 UD-slice (FR,FL,BL,BR)
// ---------------------------------------------------------------------------
const CORNER_COORDS = [
  [1, 1, 1], [-1, 1, 1], [-1, 1, -1], [1, 1, -1],
  [1, -1, 1], [-1, -1, 1], [-1, -1, -1], [1, -1, -1],
];
const EDGE_COORDS = [
  [1, 1, 0], [0, 1, 1], [-1, 1, 0], [0, 1, -1],
  [1, -1, 0], [0, -1, 1], [-1, -1, 0], [0, -1, -1],
  [1, 0, 1], [-1, 0, 1], [-1, 0, -1], [1, 0, -1],
];

function cross3(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}
function dot3(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function buildCornerSlots(size) {
  const maxC = size - 1;
  const total = 6 * size * size;
  const byCoord = new Map();
  for (let i = 0; i < total; i++) {
    const g = stickerGeometry(i, size);
    if (Math.abs(g.cubie[0]) === maxC && Math.abs(g.cubie[1]) === maxC && Math.abs(g.cubie[2]) === maxC) {
      const k = g.cubie.join(',');
      if (!byCoord.has(k)) byCoord.set(k, []);
      byCoord.get(k).push({ i, normal: g.normal, cubie: g.cubie });
    }
  }
  return CORNER_COORDS.map(([sx, sy, sz]) => {
    const list = byCoord.get(`${sx * maxC},${sy * maxC},${sz * maxC}`);
    const primary = list.find(s => s.normal[1] !== 0);
    const others = list.filter(s => s !== primary);
    const c = cross3(primary.normal, others[0].normal);
    return dot3(c, primary.cubie) < 0 ? [primary.i, others[0].i, others[1].i] : [primary.i, others[1].i, others[0].i];
  });
}

function buildEdgeSlots3() {
  const byCoord = new Map();
  for (let i = 0; i < 54; i++) {
    const g = stickerGeometry(i, 3);
    if (g.cubie.filter(v => v === 0).length === 1) {
      const k = g.cubie.join(',');
      if (!byCoord.has(k)) byCoord.set(k, []);
      byCoord.get(k).push({ i, normal: g.normal });
    }
  }
  return EDGE_COORDS.map(([sx, sy, sz], idx) => {
    const list = byCoord.get(`${sx * 2},${sy * 2},${sz * 2}`);
    const primary = idx < 8 ? list.find(s => s.normal[1] !== 0) : list.find(s => s.normal[2] !== 0);
    const secondary = list.find(s => s !== primary);
    return [primary.i, secondary.i];
  });
}

// ===========================================================================
// 1. WCA 2x2x2 RANDOM-STATE SOLVER (4b3b: optimal <U, R, F>, min >= 4 moves)
// ===========================================================================
let cache2 = null;

function get2x2Tables() {
  if (cache2) return cache2;
  const slots = buildCornerSlots(2);
  // Fix corner DBL (index 6) which is invariant under <U, R, F>
  const activeSlots = [0, 1, 2, 3, 4, 5, 7].map(idx => slots[idx]);
  const solved = new Cube(2).state;
  const stickerToPiece = new Map();
  for (let p = 0; p < 7; p++) {
    const s = activeSlots[p];
    const cols = [solved[s[0]], solved[s[1]], solved[s[2]]];
    for (let o = 0; o < 3; o++) {
      stickerToPiece.set(`${cols[o]},${cols[(o + 1) % 3]},${cols[(o + 2) % 3]}`, { p, o });
    }
  }

  const movePerm = [];
  const moveOri = [];
  for (let m = 0; m < 9; m++) {
    const c = new Cube(2).applyMove(URF_9[m]);
    const mp = new Uint8Array(7);
    const mo = new Uint8Array(7);
    for (let i = 0; i < 7; i++) {
      const s = activeSlots[i];
      const hit = stickerToPiece.get(`${c.state[s[0]]},${c.state[s[1]]},${c.state[s[2]]}`);
      mp[i] = hit.p;
      mo[i] = hit.o;
    }
    movePerm.push(mp);
    moveOri.push(mo);
  }

  const cpMove = new Uint16Array(5040 * 9);
  const cpDist = new Int8Array(5040).fill(-1);
  const tmpP = new Uint8Array(7);
  const nxtP = new Uint8Array(7);
  for (let idx = 0; idx < 5040; idx++) {
    decodePerm(idx, 7, tmpP);
    for (let m = 0; m < 9; m++) {
      const mp = movePerm[m];
      for (let i = 0; i < 7; i++) nxtP[i] = tmpP[mp[i]];
      cpMove[idx * 9 + m] = encodePerm(nxtP, 7);
    }
  }
  cpDist[0] = 0;
  const q1 = new Uint16Array(5040);
  let qh = 0, qt = 1;
  while (qh < qt) {
    const u = q1[qh++];
    const d = cpDist[u] + 1;
    const base = u * 9;
    for (let m = 0; m < 9; m++) {
      const v = cpMove[base + m];
      if (cpDist[v] === -1) { cpDist[v] = d; q1[qt++] = v; }
    }
  }

  const coMove = new Uint16Array(729 * 9);
  const coDist = new Int8Array(729).fill(-1);
  const tmpO = new Uint8Array(7);
  for (let idx = 0; idx < 729; idx++) {
    let rem = idx, sum = 0;
    for (let i = 5; i >= 0; i--) { tmpO[i] = rem % 3; sum += tmpO[i]; rem = Math.floor(rem / 3); }
    tmpO[6] = (3 - (sum % 3)) % 3;
    for (let m = 0; m < 9; m++) {
      const mp = movePerm[m], mo = moveOri[m];
      let nIdx = 0;
      for (let i = 0; i < 6; i++) nIdx = nIdx * 3 + ((tmpO[mp[i]] + mo[i]) % 3);
      coMove[idx * 9 + m] = nIdx;
    }
  }
  coDist[0] = 0;
  const q2 = new Uint16Array(729);
  qh = 0; qt = 1;
  while (qh < qt) {
    const u = q2[qh++];
    const d = coDist[u] + 1;
    const base = u * 9;
    for (let m = 0; m < 9; m++) {
      const v = coMove[base + m];
      if (coDist[v] === -1) { coDist[v] = d; q2[qt++] = v; }
    }
  }

  cache2 = { cpMove, cpDist, coMove, coDist };
  return cache2;
}

export function solve2x2OptimalLength(cube) {
  // Helper for tests to verify WCA 4b3b optimal distance >= 4
  const slots = buildCornerSlots(2);
  const solved = new Cube(2).state;
  // Normalize DBL corner (index 6) to its solved position via whole-cube rotations so we can read (cp, co)
  const dblSolved = [solved[slots[6][0]], solved[slots[6][1]], solved[slots[6][2]]];
  const rotations = [
    [], ['x'], ['x2'], ["x'"], ['z'], ["z'"],
  ];
  const yRots = [[], ['y'], ['y2'], ["y'"]];
  let aligned = null;
  for (const r1 of rotations) {
    for (const r2 of yRots) {
      const probe = cube.clone().applyMoves([...r1, ...r2]);
      const s = slots[6];
      if (probe.state[s[0]] === dblSolved[0] && probe.state[s[1]] === dblSolved[1] && probe.state[s[2]] === dblSolved[2]) {
        aligned = probe;
        break;
      }
    }
    if (aligned) break;
  }
  if (!aligned) throw new Error('Invalid 2x2 cube state');
  const activeSlots = [0, 1, 2, 3, 4, 5, 7].map(idx => slots[idx]);
  const stickerToPiece = new Map();
  for (let p = 0; p < 7; p++) {
    const s = activeSlots[p];
    const cols = [solved[s[0]], solved[s[1]], solved[s[2]]];
    for (let o = 0; o < 3; o++) {
      stickerToPiece.set(`${cols[o]},${cols[(o + 1) % 3]},${cols[(o + 2) % 3]}`, { p, o });
    }
  }
  const cp = new Uint8Array(7);
  let coIdx = 0;
  for (let i = 0; i < 7; i++) {
    const s = activeSlots[i];
    const hit = stickerToPiece.get(`${aligned.state[s[0]]},${aligned.state[s[1]]},${aligned.state[s[2]]}`);
    cp[i] = hit.p;
    if (i < 6) coIdx = coIdx * 3 + hit.o;
  }
  return solve2x2Optimal(encodePerm(cp, 7), coIdx).length;
}

function solve2x2Optimal(cpStart, coStart) {
  const { cpMove, cpDist, coMove, coDist } = get2x2Tables();
  const path = [];
  const dfs = (cp, co, depth, lastFace) => {
    const h = Math.max(cpDist[cp], coDist[co]);
    if (h > depth) return false;
    if (depth === 0) return cp === 0 && co === 0;
    const cpBase = cp * 9;
    const coBase = co * 9;
    for (let m = 0; m < 9; m++) {
      const f = (m / 3) | 0;
      if (f === lastFace) continue;
      path.push(URF_9[m]);
      if (dfs(cpMove[cpBase + m], coMove[coBase + m], depth - 1, f)) return true;
      path.pop();
    }
    return false;
  };
  for (let d = Math.max(cpDist[cpStart], coDist[coStart]); d <= 11; d++) {
    path.length = 0;
    if (dfs(cpStart, coStart, d, -1)) return path.slice();
  }
  throw new Error('2x2 optimal solver failed to solve legal state');
}

function generateWca2x2(randInt) {
  // WCA 4b3b: sample from 3,674,160 states and reject those solvable in fewer than 4 moves.
  // Probability of rejection (< 4 moves) is 333 / 3,674,160 < 0.01%; never uses hardcoded fallback.
  while (true) {
    const cp = randInt(5040);
    const co = randInt(729);
    const sol = solve2x2Optimal(cp, co);
    if (sol.length >= 4) return invert(sol, 2);
  }
}

// ===========================================================================
// 2. 3x3x3 RANDOM-STATE SOLVER (Kociemba Two-Phase, WCA 4b3 minimum of 2 moves)
// ===========================================================================
let cache3 = null;

function get3x3Tables() {
  if (cache3) return cache3;
  const cSlots = buildCornerSlots(3);
  const eSlots = buildEdgeSlots3();
  const solved = new Cube(3).state;

  const cLookup = new Map();
  for (let p = 0; p < 8; p++) {
    const s = cSlots[p];
    const cols = [solved[s[0]], solved[s[1]], solved[s[2]]];
    for (let o = 0; o < 3; o++) {
      cLookup.set(`${cols[o]},${cols[(o + 1) % 3]},${cols[(o + 2) % 3]}`, { p, o });
    }
  }
  const eLookup = new Map();
  for (let p = 0; p < 12; p++) {
    const s = eSlots[p];
    const cols = [solved[s[0]], solved[s[1]]];
    eLookup.set(`${cols[0]},${cols[1]}`, { p, o: 0 });
    eLookup.set(`${cols[1]},${cols[0]}`, { p, o: 1 });
  }

  const cPermM = [];
  const cOriM = [];
  const ePermM = [];
  const eOriM = [];
  for (let m = 0; m < 18; m++) {
    const c = new Cube(3).applyMove(OUTER_18[m]);
    const cp = new Uint8Array(8);
    const co = new Uint8Array(8);
    for (let i = 0; i < 8; i++) {
      const s = cSlots[i];
      const hit = cLookup.get(`${c.state[s[0]]},${c.state[s[1]]},${c.state[s[2]]}`);
      cp[i] = hit.p;
      co[i] = hit.o;
    }
    const ep = new Uint8Array(12);
    const eo = new Uint8Array(12);
    for (let i = 0; i < 12; i++) {
      const s = eSlots[i];
      const hit = eLookup.get(`${c.state[s[0]]},${c.state[s[1]]}`);
      ep[i] = hit.p;
      eo[i] = hit.o;
    }
    cPermM.push(cp);
    cOriM.push(co);
    ePermM.push(ep);
    eOriM.push(eo);
  }

  // Phase 1 move tables
  const twistMove = new Uint16Array(2187 * 18);
  const coBuf = new Uint8Array(8);
  for (let idx = 0; idx < 2187; idx++) {
    let rem = idx, sum = 0;
    for (let i = 6; i >= 0; i--) { coBuf[i] = rem % 3; sum += coBuf[i]; rem = Math.floor(rem / 3); }
    coBuf[7] = (3 - (sum % 3)) % 3;
    for (let m = 0; m < 18; m++) {
      const mp = cPermM[m], mo = cOriM[m];
      let nIdx = 0;
      for (let i = 0; i < 7; i++) nIdx = nIdx * 3 + ((coBuf[mp[i]] + mo[i]) % 3);
      twistMove[idx * 18 + m] = nIdx;
    }
  }

  const flipMove = new Uint16Array(2048 * 18);
  const eoBuf = new Uint8Array(12);
  for (let idx = 0; idx < 2048; idx++) {
    let sum = 0;
    for (let i = 10; i >= 0; i--) { eoBuf[i] = (idx >> (10 - i)) & 1; sum ^= eoBuf[i]; }
    eoBuf[11] = sum;
    for (let m = 0; m < 18; m++) {
      const mp = ePermM[m], mo = eOriM[m];
      let nIdx = 0;
      for (let i = 0; i < 11; i++) nIdx = (nIdx << 1) | (eoBuf[mp[i]] ^ mo[i]);
      flipMove[idx * 18 + m] = nIdx;
    }
  }

  const sliceMove = new Uint16Array(495 * 18);
  const slBits = new Uint8Array(12);
  const nxtBits = new Uint8Array(12);
  for (let idx = 0; idx < 495; idx++) {
    decodeComb(494 - idx, 12, 4, slBits);
    for (let m = 0; m < 18; m++) {
      const mp = ePermM[m];
      for (let i = 0; i < 12; i++) nxtBits[i] = slBits[mp[i]];
      sliceMove[idx * 18 + m] = 494 - encodeComb(nxtBits, 12, 4);
    }
  }

  // Phase 1 exact BFS pruning tables (bit-packed queues avoid millions of divisions!)
  const twistSlicePrun = new Uint8Array(2187 * 495).fill(255);
  twistSlicePrun[0] = 0;
  const q = new Int32Array(2187 * 495);
  let qh = 0, qt = 1;
  q[0] = 0;
  while (qh < qt) {
    const packed = q[qh++];
    const tw = packed >>> 9;
    const sl = packed & 511;
    const d = twistSlicePrun[tw * 495 + sl] + 1;
    const twB = tw * 18, slB = sl * 18;
    for (let m = 0; m < 18; m++) {
      const ntw = twistMove[twB + m];
      const nsl = sliceMove[slB + m];
      const v = ntw * 495 + nsl;
      if (twistSlicePrun[v] === 255) { twistSlicePrun[v] = d; q[qt++] = (ntw << 9) | nsl; }
    }
  }

  const flipSlicePrun = new Uint8Array(2048 * 495).fill(255);
  flipSlicePrun[0] = 0;
  qh = 0; qt = 1;
  q[0] = 0;
  while (qh < qt) {
    const packed = q[qh++];
    const fl = packed >>> 9;
    const sl = packed & 511;
    const d = flipSlicePrun[fl * 495 + sl] + 1;
    const flB = fl * 18, slB = sl * 18;
    for (let m = 0; m < 18; m++) {
      const nfl = flipMove[flB + m];
      const nsl = sliceMove[slB + m];
      const v = nfl * 495 + nsl;
      if (flipSlicePrun[v] === 255) { flipSlicePrun[v] = d; q[qt++] = (nfl << 9) | nsl; }
    }
  }

  // Phase 2 move tables (10 G1 moves)
  const cpMove = new Uint16Array(40320 * 10);
  const udEpMove = new Uint16Array(40320 * 10);
  const slEpMove = new Uint8Array(24 * 10);
  const p8 = new Uint8Array(8);
  const n8 = new Uint8Array(8);
  for (let idx = 0; idx < 40320; idx++) {
    decodePerm(idx, 8, p8);
    for (let gi = 0; gi < 10; gi++) {
      const m = G1_10_IDX[gi];
      const mcp = cPermM[m];
      for (let i = 0; i < 8; i++) n8[i] = p8[mcp[i]];
      cpMove[idx * 10 + gi] = encodePerm(n8, 8);
      const mep = ePermM[m];
      for (let i = 0; i < 8; i++) n8[i] = p8[mep[i]];
      udEpMove[idx * 10 + gi] = encodePerm(n8, 8);
    }
  }
  const p4 = new Uint8Array(4);
  const n4 = new Uint8Array(4);
  for (let idx = 0; idx < 24; idx++) {
    decodePerm(idx, 4, p4);
    for (let gi = 0; gi < 10; gi++) {
      const mep = ePermM[G1_10_IDX[gi]];
      for (let i = 0; i < 4; i++) n4[i] = p4[mep[8 + i] - 8];
      slEpMove[idx * 10 + gi] = encodePerm(n4, 4);
    }
  }

  // Phase 2 exact BFS pruning tables (bit-packed queues!)
  const cpSlPrun = new Uint8Array(40320 * 24).fill(255);
  cpSlPrun[0] = 0;
  qh = 0; qt = 1;
  q[0] = 0;
  while (qh < qt) {
    const packed = q[qh++];
    const cp = packed >>> 5;
    const sl = packed & 31;
    const d = cpSlPrun[cp * 24 + sl] + 1;
    const cpB = cp * 10, slB = sl * 10;
    for (let gi = 0; gi < 10; gi++) {
      const ncp = cpMove[cpB + gi];
      const nsl = slEpMove[slB + gi];
      const v = ncp * 24 + nsl;
      if (cpSlPrun[v] === 255) { cpSlPrun[v] = d; q[qt++] = (ncp << 5) | nsl; }
    }
  }

  const udSlPrun = new Uint8Array(40320 * 24).fill(255);
  udSlPrun[0] = 0;
  qh = 0; qt = 1;
  q[0] = 0;
  while (qh < qt) {
    const packed = q[qh++];
    const ud = packed >>> 5;
    const sl = packed & 31;
    const d = udSlPrun[ud * 24 + sl] + 1;
    const udB = ud * 10, slB = sl * 10;
    for (let gi = 0; gi < 10; gi++) {
      const nud = udEpMove[udB + gi];
      const nsl = slEpMove[slB + gi];
      const v = nud * 24 + nsl;
      if (udSlPrun[v] === 255) { udSlPrun[v] = d; q[qt++] = (nud << 5) | nsl; }
    }
  }

  cache3 = {
    cPermM, cOriM, ePermM, eOriM,
    twistMove, flipMove, sliceMove,
    twistSlicePrun, flipSlicePrun,
    cpMove, udEpMove, slEpMove,
    cpSlPrun, udSlPrun,
  };
  return cache3;
}

function cubieToCoords1(co, ep, eo) {
  let twist = 0;
  for (let i = 0; i < 7; i++) twist = twist * 3 + co[i];
  let flip = 0;
  for (let i = 0; i < 11; i++) flip = (flip << 1) | eo[i];
  const bits = new Uint8Array(12);
  for (let i = 0; i < 12; i++) bits[i] = ep[i] >= 8 ? 1 : 0;
  const slice = 494 - encodeComb(bits, 12, 4);
  return { twist, flip, slice };
}

function is3x3SolvedOrOneMove(cp, co, ep, eo, tbl) {
  const isId = (a, b, c, d) => {
    for (let i = 0; i < 8; i++) if (a[i] !== i || b[i] !== 0) return false;
    for (let i = 0; i < 12; i++) if (c[i] !== i || d[i] !== 0) return false;
    return true;
  };
  if (isId(cp, co, ep, eo)) return true;
  const ncp = new Uint8Array(8), nco = new Uint8Array(8);
  const nep = new Uint8Array(12), neo = new Uint8Array(12);
  for (let m = 0; m < 18; m++) {
    const mcp = tbl.cPermM[m], mco = tbl.cOriM[m], mep = tbl.ePermM[m], meo = tbl.eOriM[m];
    for (let i = 0; i < 8; i++) { ncp[i] = cp[mcp[i]]; nco[i] = (co[mcp[i]] + mco[i]) % 3; }
    for (let i = 0; i < 12; i++) { nep[i] = ep[mep[i]]; neo[i] = eo[mep[i]] ^ meo[i]; }
    if (isId(ncp, nco, nep, neo)) return true;
  }
  return false;
}

function solve3x3Cubie(cp0, co0, ep0, eo0, targetMax = 21) {
  const tbl = get3x3Tables();
  const { twist, flip, slice } = cubieToCoords1(co0, ep0, eo0);
  const {
    cPermM, ePermM,
    twistMove, flipMove, sliceMove, twistSlicePrun, flipSlicePrun,
    cpMove, udEpMove, slEpMove, cpSlPrun, udSlPrun,
  } = tbl;

  let bestSolution = null;
  let maxLen = 29;
  const p1Moves = [];
  const p2Moves = [];
  const tmpCp = new Uint8Array(8);
  const tmpEp = new Uint8Array(12);
  const curCp = new Uint8Array(8);
  const curEp = new Uint8Array(12);
  const sl4 = new Uint8Array(4);
  let p2Tries = 0;
  const MAX_P2_TRIES = 25;

  const searchP2 = (cp, ud, sl, depth, lastFace) => {
    const h = Math.max(cpSlPrun[cp * 24 + sl], udSlPrun[ud * 24 + sl]);
    if (h > depth) return false;
    if (depth === 0) return cp === 0 && ud === 0 && sl === 0;
    const cpB = cp * 10, udB = ud * 10, slB = sl * 10;
    for (let gi = 0; gi < 10; gi++) {
      const f = G1_10_FACE[gi];
      if (f === lastFace || (lastFace >= 3 && f === lastFace - 3)) continue;
      p2Moves.push(G1_10_IDX[gi]);
      if (searchP2(cpMove[cpB + gi], udEpMove[udB + gi], slEpMove[slB + gi], depth - 1, f)) return true;
      p2Moves.pop();
    }
    return false;
  };

  const tryPhase2 = (d1, lastFace) => {
    curCp.set(cp0);
    curEp.set(ep0);
    for (let k = 0; k < d1; k++) {
      const m = p1Moves[k];
      const mcp = cPermM[m], mep = ePermM[m];
      for (let i = 0; i < 8; i++) tmpCp[i] = curCp[mcp[i]];
      curCp.set(tmpCp);
      for (let i = 0; i < 12; i++) tmpEp[i] = curEp[mep[i]];
      curEp.set(tmpEp);
    }
    const cpIdx = encodePerm(curCp, 8);
    const udIdx = encodePerm(curEp, 8);
    for (let i = 0; i < 4; i++) sl4[i] = curEp[8 + i] - 8;
    const slIdx = encodePerm(sl4, 4);

    const h2 = Math.max(cpSlPrun[cpIdx * 24 + slIdx], udSlPrun[udIdx * 24 + slIdx]);
    const limit2 = Math.min(18, maxLen - 1 - d1);
    if (h2 > limit2) return false;

    for (let d2 = h2; d2 <= limit2; d2++) {
      p2Moves.length = 0;
      if (searchP2(cpIdx, udIdx, slIdx, d2, lastFace)) {
        const sol = [];
        for (let i = 0; i < d1; i++) sol.push(OUTER_18[p1Moves[i]]);
        for (let i = 0; i < d2; i++) sol.push(OUTER_18[p2Moves[i]]);
        bestSolution = sol;
        maxLen = sol.length;
        return maxLen <= targetMax;
      }
    }
    return false;
  };

  const searchP1 = (tw, fl, sl, depth, lastFace) => {
    const h = Math.max(twistSlicePrun[tw * 495 + sl], flipSlicePrun[fl * 495 + sl]);
    if (h > depth) return false;
    if (depth === 0) {
      if (tw !== 0 || fl !== 0 || sl !== 0) return false;
      p2Tries++;
      if (tryPhase2(p1Moves.length, lastFace)) return true;
      return bestSolution !== null && p2Tries >= MAX_P2_TRIES;
    }
    const twB = tw * 18, flB = fl * 18, slB = sl * 18;
    for (let m = 0; m < 18; m++) {
      const f = (m / 3) | 0;
      if (f === lastFace || (lastFace >= 3 && f === lastFace - 3)) continue;
      // Do not end a non-empty Phase 1 with a G1 move (would already be in G1 at depth - 1)
      if (depth === 1 && IS_G1_MOVE[m]) continue;
      p1Moves.push(m);
      if (searchP1(twistMove[twB + m], flipMove[flB + m], sliceMove[slB + m], depth - 1, f)) return true;
      p1Moves.pop();
    }
    return false;
  };

  const minD1 = Math.max(twistSlicePrun[twist * 495 + slice], flipSlicePrun[flip * 495 + slice]);
  for (let d1 = minD1; d1 <= 12; d1++) {
    if (bestSolution && d1 >= maxLen) break;
    p1Moves.length = 0;
    if (searchP1(twist, flip, slice, d1, -1)) break;
    if (bestSolution && maxLen <= targetMax) break;
  }
  if (!bestSolution) throw new Error('3x3 Kociemba solver failed to solve legal cubie state');
  return bestSolution;
}

function generateWca3x3(randInt) {
  const tbl = get3x3Tables();
  const cp = new Uint8Array(8);
  const co = new Uint8Array(8);
  const ep = new Uint8Array(12);
  const eo = new Uint8Array(12);
  // WCA 4b3: sample legal states uniformly, rejecting the solved and one-move states.
  // Never uses hardcoded fallback.
  while (true) {
    for (let i = 0; i < 8; i++) cp[i] = i;
    for (let i = 0; i < 12; i++) ep[i] = i;
    shuffle(randInt, cp);
    shuffle(randInt, ep);
    if (permParity(cp) !== permParity(ep)) {
      const t = ep[0]; ep[0] = ep[1]; ep[1] = t;
    }
    let cSum = 0;
    for (let i = 0; i < 7; i++) { co[i] = randInt(3); cSum += co[i]; }
    co[7] = (3 - (cSum % 3)) % 3;
    let eSum = 0;
    for (let i = 0; i < 11; i++) { eo[i] = randInt(2); eSum ^= eo[i]; }
    eo[11] = eSum;
    if (is3x3SolvedOrOneMove(cp, co, ep, eo, tbl)) continue;
    const sol = solve3x3Cubie(cp, co, ep, eo, 22);
    if (sol.length < 2) throw new Error('WCA 3x3 scramble violated >= 2 move minimum');
    return invert(sol, 3);
  }
}

// ===========================================================================
// Public API
// - size 2 & 3 with genVersion 2: WCA 4b3 random-state (SHA-256 CTR 256-bit)
// - size 4..10 or genVersion 1: immutable legacy v1 (`scrambleAt(..., 1)`)
// ===========================================================================
export function wcaScrambleCandidate(seed, size, k, genVersion = defaultGenVersionForSize(size), j = 0) {
  validateSize(size);
  validateIndex(k);
  validateIndex(j);
  if (typeof seed !== 'string') throw new TypeError('Seed must be a string');
  if (genVersion === 1) {
    return scrambleAt(seed, size, k, 1);
  }
  if (genVersion === WCA_SCRAMBLE_GEN_VERSION && (size === 2 || size === 3)) {
    const randInt = createSha256Stream(`${seed}|${size}|${k}|${j}|wca2`);
    return size === 2 ? generateWca2x2(randInt) : generateWca3x3(randInt);
  }
  throw new RangeError(`Unsupported generator version ${genVersion} for size ${size}`);
}

export function wcaScrambleAt(seed, size, k = 0) {
  return wcaScrambleCandidate(seed, size, k, defaultGenVersionForSize(size), 0);
}

export function scrambleForVersion(seed, size, k = 0, genVersion = defaultGenVersionForSize(size)) {
  return wcaScrambleCandidate(seed, size, k, genVersion, 0);
}
