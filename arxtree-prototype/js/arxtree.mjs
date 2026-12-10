// Zero-dependency Node.js / Edge Worker stateless verifier, Keccak-256 target check & 27-byte codec for `quai/arxtree-v1`.
// Matches `src/lib.rs`, `arxtree.wasm`, and `QuaiArxTreeVerifier.sol` bit-for-bit.

const MASK64 = 0xffffffffffffffffn;
const BUCKET_MASK = 0x3ffffn; // 18 bits
const ROOT_MASK = 0x0fffffffffn; // 36 bits
const L1_MASK = 0x3fffn; // 16,384 entries (128 KiB)
const L1_INIT_ROUNDS = 24n;
const N_LEAVES = 524_288;

const C0 = 0x9e3779b97f4a7c15n;
const C1 = 0xbf58476d1ce4e5b9n;
const C2 = 0x94d049bb133111ebn;
const C3 = 0xd6e8feb86659fd93n;
const DOMAIN_L1 = 0x1111111111111111n;
const DOMAIN_L2 = 0x2222222222222222n;

export const MAX_TARGET_BYTES = new Uint8Array(32).fill(0xff);

const u64 = (x) => x & MASK64;
const add64 = (a, b) => (a + b) & MASK64;
const mul64 = (a, b) => (a * b) & MASK64;
const rotl64 = (x, k) => ((x << k) | (x >> (64n - k))) & MASK64;

const KECCAK_RC = [
  0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an, 0x8000000080008000n,
  0x000000000000808bn, 0x0000000080000001n, 0x8000000080008081n, 0x8000000000008009n,
  0x000000000000008an, 0x0000000000000088n, 0x0000000080008009n, 0x000000008000000an,
  0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n,
  0x8000000000008002n, 0x8000000000000080n, 0x000000000000800an, 0x800000008000000an,
  0x8000000080008081n, 0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n,
];
const KECCAK_ROTC = [1n, 3n, 6n, 10n, 15n, 21n, 28n, 36n, 45n, 55n, 2n, 14n, 27n, 41n, 56n, 8n, 25n, 43n, 62n, 18n, 39n, 61n, 20n, 44n];
const KECCAK_PILN = [10, 7, 11, 17, 18, 3, 5, 16, 8, 21, 24, 4, 15, 23, 19, 13, 12, 2, 20, 14, 22, 9, 6, 1];

function keccakF1600(st) {
  const bc = new Array(5);
  for (let r = 0; r < 24; r++) {
    for (let i = 0; i < 5; i++) bc[i] = st[i] ^ st[i + 5] ^ st[i + 10] ^ st[i + 15] ^ st[i + 20];
    for (let i = 0; i < 5; i++) {
      const t = bc[(i + 4) % 5] ^ rotl64(bc[(i + 1) % 5], 1n);
      for (let j = 0; j < 25; j += 5) st[j + i] ^= t;
    }
    let t = st[1];
    for (let i = 0; i < 24; i++) {
      const j = KECCAK_PILN[i];
      const tmp = st[j];
      st[j] = rotl64(t, KECCAK_ROTC[i]);
      t = tmp;
    }
    for (let j = 0; j < 25; j += 5) {
      const s0 = st[j], s1 = st[j + 1], s2 = st[j + 2], s3 = st[j + 3], s4 = st[j + 4];
      st[j] ^= (~s1 & MASK64) & s2;
      st[j + 1] ^= (~s2 & MASK64) & s3;
      st[j + 2] ^= (~s3 & MASK64) & s4;
      st[j + 3] ^= (~s4 & MASK64) & s0;
      st[j + 4] ^= (~s0 & MASK64) & s1;
    }
    st[0] ^= KECCAK_RC[r];
  }
}

function readU64LE(bytes, off) {
  let v = 0n;
  for (let i = 7; i >= 0; i--) v = (v << 8n) | BigInt(bytes[off + i]);
  return v;
}

export function keccak256(bytes) {
  const st = new Array(25).fill(0n);
  const rate = 136;
  let off = 0;
  while (off + rate <= bytes.length) {
    for (let i = 0; i < 17; i++) st[i] ^= readU64LE(bytes, off + i * 8);
    keccakF1600(st);
    off += rate;
  }
  const block = new Uint8Array(rate);
  block.set(bytes.subarray(off));
  block[bytes.length - off] ^= 0x01;
  block[rate - 1] ^= 0x80;
  for (let i = 0; i < 17; i++) st[i] ^= readU64LE(block, i * 8);
  keccakF1600(st);
  const out = new Uint8Array(32);
  for (let i = 0; i < 4; i++) {
    let w = st[i];
    for (let b = 0; b < 8; b++) {
      out[i * 8 + b] = Number(w & 0xffn);
      w >>= 8n;
    }
  }
  return out;
}

export function computeWorkHash(headerHash32, packedProof27) {
  if (headerHash32.length !== 32 || packedProof27.length !== 27) {
    throw new Error("computeWorkHash expects 32-byte headerHash and 27-byte proof");
  }
  const msg = new Uint8Array(59);
  msg.set(headerHash32, 0);
  msg.set(packedProof27, 32);
  return keccak256(msg);
}

export function hashMeetsTarget(workHashBe32, targetBe32) {
  for (let i = 0; i < 32; i++) {
    if (workHashBe32[i] < targetBe32[i]) return true;
    if (workHashBe32[i] > targetBe32[i]) return false;
  }
  return true;
}

export function targetForDifficulty(difficulty) {
  const d = BigInt(difficulty);
  if (d < 1n) throw new Error("difficulty must be >= 1");
  if (d === 1n) return new Uint8Array(MAX_TARGET_BYTES);
  const val = ((1n << 256n) - 1n) / d;
  const out = new Uint8Array(32);
  let cur = val;
  for (let i = 31; i >= 0; i--) {
    out[i] = Number(cur & 0xffn);
    cur >>= 8n;
  }
  return out;
}

export function mix64(x) {
  let z = add64(x, C0);
  z = mul64(z ^ (z >> 30n), C1);
  z = mul64(z ^ (z >> 27n), C2);
  return u64(z ^ (z >> 31n));
}

export function expandKeys(headerHash32, attemptNonceBig) {
  const nonce = u64(BigInt(attemptNonceBig));
  const h0 = readU64LE(headerHash32, 0);
  const h1 = readU64LE(headerHash32, 8);
  const h2 = readU64LE(headerHash32, 16);
  const h3 = readU64LE(headerHash32, 24);
  const k0 = mix64(h0 ^ nonce);
  const k1 = mix64(h1 ^ rotl64(nonce, 17n) ^ k0);
  const k2 = mix64(h2 ^ rotl64(nonce, 33n) ^ k1);
  const k3 = mix64(h3 ^ rotl64(nonce, 49n) ^ k2);
  return [k0, k1, k2, k3];
}

export function l1Entry(k0, k1, idxBig) {
  let acc = k0 ^ mul64(idxBig, C3) ^ rotl64(k1, 21n);
  for (let r = 0n; r < L1_INIT_ROUNDS; r++) {
    acc = mix64(acc ^ mul64(r, C0));
  }
  return acc;
}

export function leafStateless(k0, k1, k2, k3, xNum) {
  const xu = BigInt(xNum >>> 0);
  let s0 = k0 ^ mul64(xu, C0);
  let s1 = k1 ^ mul64(rotl64(xu, 25n), C1);
  for (let r = 0; r < 6; r++) {
    const idx = (s0 ^ s1) & L1_MASK;
    const t = l1Entry(k0, k1, idx);
    s0 = mul64(add64(s0, t ^ k2), C1);
    s1 = mul64(add64(s1 ^ rotl64(s0, 23n), k3), C2);
    s0 ^= s0 >> 29n;
  }
  return [s0 ^ k2, s1 ^ k3];
}

export function arxMix128(a0, a1, b0, b1, key) {
  let s0 = add64(a0, key) ^ rotl64(b1, 17n);
  let s1 = add64(b0, rotl64(key, 31n)) ^ rotl64(a1, 29n);
  for (let r = 0; r < 3; r++) {
    s0 = mul64(add64(s0, s1), C1);
    s1 = mul64(rotl64(s1 ^ s0, 23n), C2);
    s0 ^= s0 >> 29n;
    s1 = add64(s1, rotl64(s0, 13n));
  }
  return [s0 ^ a0 ^ b1, s1 ^ b0 ^ a1];
}

export function packProof27(attemptNonceBig, leaves) {
  const out = new Uint8Array(27);
  let n = u64(BigInt(attemptNonceBig));
  for (let i = 0; i < 8; i++) {
    out[i] = Number(n & 0xffn);
    n >>= 8n;
  }
  let acc = 0n;
  let bits = 0n;
  let pos = 8;
  for (let i = 0; i < 8; i++) {
    acc |= BigInt(leaves[i] & 0x7ffff) << bits;
    bits += 19n;
    while (bits >= 8n) {
      out[pos++] = Number(acc & 0xffn);
      acc >>= 8n;
      bits -= 8n;
    }
  }
  return out;
}

export function unpackProof27(raw27) {
  if (raw27.length !== 27) throw new Error("Expected 27-byte ARXTree proof");
  const attemptNonce = readU64LE(raw27, 0);
  const leaves = new Array(8);
  let acc = 0n;
  let bits = 0n;
  let pos = 8;
  for (let i = 0; i < 8; i++) {
    while (bits < 19n) {
      acc |= BigInt(raw27[pos++]) << bits;
      bits += 8n;
    }
    leaves[i] = Number(acc & 0x7ffffn);
    acc >>= 19n;
    bits -= 19n;
  }
  return { attemptNonce, leaves };
}

export function verifyArxTreeOnly(headerHash32, attemptNonceBig, leaves) {
  if (!Array.isArray(leaves) || leaves.length !== 8) return null;
  for (let i = 0; i < 8; i++) {
    const v = leaves[i];
    if (!Number.isInteger(v) || v < 0 || v >= N_LEAVES) return null;
  }
  if (
    !(
      leaves[0] < leaves[1] &&
      leaves[2] < leaves[3] &&
      leaves[4] < leaves[5] &&
      leaves[6] < leaves[7] &&
      leaves[0] < leaves[2] &&
      leaves[4] < leaves[6] &&
      leaves[0] < leaves[4]
    )
  ) {
    return null;
  }
  for (let i = 0; i < 8; i++) {
    for (let j = i + 1; j < 8; j++) {
      if (leaves[i] === leaves[j]) return null;
    }
  }

  const [k0, k1, k2, k3] = expandKeys(headerHash32, attemptNonceBig);
  const keyL1 = k1 ^ DOMAIN_L1;
  const keyL2 = k2 ^ DOMAIN_L2;

  const [f00, f01] = leafStateless(k0, k1, k2, k3, leaves[0]);
  const [f10, f11] = leafStateless(k0, k1, k2, k3, leaves[1]);
  if ((f00 & BUCKET_MASK) !== (f10 & BUCKET_MASK)) return null;
  const [p00, p01] = arxMix128(f00, f01, f10, f11, keyL1);

  const [f20, f21] = leafStateless(k0, k1, k2, k3, leaves[2]);
  const [f30, f31] = leafStateless(k0, k1, k2, k3, leaves[3]);
  if ((f20 & BUCKET_MASK) !== (f30 & BUCKET_MASK)) return null;
  const [p10, p11] = arxMix128(f20, f21, f30, f31, keyL1);

  if ((p00 & BUCKET_MASK) !== (p10 & BUCKET_MASK)) return null;
  const [q00, q01] = arxMix128(p00, p01, p10, p11, keyL2);

  const [f40, f41] = leafStateless(k0, k1, k2, k3, leaves[4]);
  const [f50, f51] = leafStateless(k0, k1, k2, k3, leaves[5]);
  if ((f40 & BUCKET_MASK) !== (f50 & BUCKET_MASK)) return null;
  const [p20, p21] = arxMix128(f40, f41, f50, f51, keyL1);

  const [f60, f61] = leafStateless(k0, k1, k2, k3, leaves[6]);
  const [f70, f71] = leafStateless(k0, k1, k2, k3, leaves[7]);
  if ((f60 & BUCKET_MASK) !== (f70 & BUCKET_MASK)) return null;
  const [p30, p31] = arxMix128(f60, f61, f70, f71, keyL1);

  if ((p20 & BUCKET_MASK) !== (p30 & BUCKET_MASK)) return null;
  const [q10, q11] = arxMix128(p20, p21, p30, p31, keyL2);

  if ((q00 & ROOT_MASK) !== (q10 & ROOT_MASK)) return null;
  return [q00 ^ q10, q01 ^ q11];
}

/// Canonical single-input verifier (`0 B` RAM): decodes `packedProof27`, checks `Keccak256(headerHash32 || packedProof27) <= targetBe32`,
/// and verifies the full 3-level collision tree. Returns `workHash` (32-byte Uint8Array) or `null`.
export function verifyPackedArxTreeProof(headerHash32, packedProof27, targetBe32 = MAX_TARGET_BYTES) {
  if (!(headerHash32 instanceof Uint8Array) || headerHash32.length !== 32) return null;
  if (!(packedProof27 instanceof Uint8Array) || packedProof27.length !== 27) return null;
  if (!(targetBe32 instanceof Uint8Array) || targetBe32.length !== 32) return null;

  const { attemptNonce, leaves } = unpackProof27(packedProof27);
  for (let i = 0; i < 8; i++) {
    const v = leaves[i];
    if (!Number.isInteger(v) || v < 0 || v >= N_LEAVES) return null;
  }
  if (
    !(
      leaves[0] < leaves[1] &&
      leaves[2] < leaves[3] &&
      leaves[4] < leaves[5] &&
      leaves[6] < leaves[7] &&
      leaves[0] < leaves[2] &&
      leaves[4] < leaves[6] &&
      leaves[0] < leaves[4]
    )
  ) {
    return null;
  }
  for (let i = 0; i < 8; i++) {
    for (let j = i + 1; j < 8; j++) {
      if (leaves[i] === leaves[j]) return null;
    }
  }

  const workHash = computeWorkHash(headerHash32, packedProof27);
  if (!hashMeetsTarget(workHash, targetBe32)) return null;
  if (!verifyArxTreeOnly(headerHash32, attemptNonce, leaves)) return null;
  return workHash;
}
