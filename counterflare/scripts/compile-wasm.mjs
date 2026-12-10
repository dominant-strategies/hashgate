// Deterministic WebAssembly binary compiler for x402-solver (`quai/sha256d-v1` & `quai/scrypt-v1`).
// Produces a compact (<3.5 KB), zero-allocation spec-compliant `.wasm` binary matching `crates/solver-wasm` C ABI:
//   memory (3 pages = 192 KiB), header_ptr(), target_ptr(), digest_ptr(), hash_header(algo), solve_work_batch(algo, start, count) -> i64

const I32 = 0x7f;
const I64 = 0x7e;
const VOID = 0x40;

function uleb(v) {
  const out = [];
  let n = v >>> 0;
  do {
    let b = n & 0x7f;
    n >>>= 7;
    if (n !== 0) b |= 0x80;
    out.push(b);
  } while (n !== 0);
  return out;
}

function sleb(v) {
  const out = [];
  let n = v | 0;
  let more = true;
  while (more) {
    let b = n & 0x7f;
    n >>= 7;
    if ((n === 0 && (b & 0x40) === 0) || (n === -1 && (b & 0x40) !== 0)) {
      more = false;
    } else {
      b |= 0x80;
    }
    out.push(b);
  }
  return out;
}

function sleb64(vBig) {
  const out = [];
  let n = BigInt(vBig);
  let more = true;
  while (more) {
    let b = Number(n & 0x7fn);
    n >>= 7n;
    if ((n === 0n && (b & 0x40) === 0) || (n === -1n && (b & 0x40) !== 0)) {
      more = false;
    } else {
      b |= 0x80;
    }
    out.push(b);
  }
  return out;
}

const strBytes = (s) => {
  const b = Buffer.from(s, "utf8");
  return [...uleb(b.length), ...b];
};

const section = (id, payload) => [id, ...uleb(payload.length), ...payload];

// Opcode helpers
const OP = {
  end: [0x0b],
  ret: [0x0f],
  drop: [0x1a],
  block: (t = VOID) => [0x02, t],
  loop: (t = VOID) => [0x03, t],
  if_: (t = VOID) => [0x04, t],
  else_: [0x05],
  br: (d) => [0x0c, ...uleb(d)],
  br_if: (d) => [0x0d, ...uleb(d)],
  call: (f) => [0x10, ...uleb(f)],
  get: (l) => [0x20, ...uleb(l)],
  set: (l) => [0x21, ...uleb(l)],
  tee: (l) => [0x22, ...uleb(l)],
  load32: (off = 0, align = 2) => [0x28, ...uleb(align), ...uleb(off)],
  load8u: (off = 0) => [0x2d, 0x00, ...uleb(off)],
  store32: (off = 0, align = 2) => [0x36, ...uleb(align), ...uleb(off)],
  store8: (off = 0) => [0x3a, 0x00, ...uleb(off)],
  const32: (v) => [0x41, ...sleb(v)],
  const64: (v) => [0x42, ...sleb64(v)],
  eqz: [0x45],
  eq: [0x46],
  ne: [0x47],
  lt_u: [0x49],
  gt_u: [0x4b],
  le_u: [0x4d],
  ge_u: [0x4f],
  add: [0x6a],
  sub: [0x6b],
  mul: [0x6c],
  and: [0x71],
  or: [0x72],
  xor: [0x73],
  shl: [0x74],
  shr_u: [0x76],
  rotl: [0x77],
  rotr: [0x78],
  i64_extend_i32_u: [0xad],
  i64_or: [0x84],
  mem_fill: [0xfc, ...uleb(11), 0x00],
  mem_copy: [0xfc, ...uleb(10), 0x00, 0x00],
};

// Memory map constants
const PTR_HEADER = 0x0000;   // 80 bytes
const PTR_TARGET = 0x0060;   // 32 bytes (little-endian 256-bit target)
const PTR_DIGEST = 0x0080;   // 32 bytes
const PTR_K = 0x0100;        // 256 bytes (64 x u32 SHA-256 K)
const PTR_IV = 0x0200;       // 32 bytes (8 x u32 SHA-256 IV)
const PTR_STATE = 0x0240;    // 32 bytes (8 x u32 active SHA-256 state)
const PTR_W = 0x0280;        // 256 bytes (64 x u32 message schedule)
const PTR_MSGBUF = 0x0380;   // 320 bytes (padded SHA-256 input blocks)
const PTR_KEYHASH = 0x0500;  // 32 bytes
const PTR_HMACBUF = 0x0520;  // 256 bytes
const PTR_X = 0x0620;        // 128 bytes (32 x u32 ROMix X / PBKDF2 B)
const PTR_Y0 = 0x06a0;       // 64 bytes (16 x u32 BlockMix Y0)
const PTR_SALSA_B = 0x06e0;  // 64 bytes (16 x u32 Salsa20 input/output)
const PTR_SALSA_X = 0x0720;  // 64 bytes (16 x u32 Salsa20 working x)
const PTR_V = 0x1000;        // 131072 bytes (128 KiB ROMix V)

function encodeFunc(locals, bodyBytes) {
  const localGroups = locals.map(([count, type]) => [...uleb(count), type]);
  const raw = [...uleb(localGroups.length), ...localGroups.flat(), ...bodyBytes, ...OP.end];
  return [...uleb(raw.length), ...raw];
}

// Swap big-endian <-> little-endian 32-bit word on stack using scratch local `tmp`
function bswap32(tmp) {
  // v -> ((v & 0xff) << 24) | ((v & 0xff00) << 8) | ((v >>> 8) & 0xff00) | (v >>> 24)
  return [
    ...OP.set(tmp),
    ...OP.get(tmp), ...OP.const32(0xff), ...OP.and, ...OP.const32(24), ...OP.shl,
    ...OP.get(tmp), ...OP.const32(0xff00), ...OP.and, ...OP.const32(8), ...OP.shl, ...OP.or,
    ...OP.get(tmp), ...OP.const32(8), ...OP.shr_u, ...OP.const32(0xff00), ...OP.and, ...OP.or,
    ...OP.get(tmp), ...OP.const32(24), ...OP.shr_u, ...OP.or,
  ];
}

export function compileSolverWasm() {
  // Function indices:
  // 0: header_ptr() -> i32
  // 1: target_ptr() -> i32
  // 2: digest_ptr() -> i32
  // 3: sha256_compress(block_ptr: i32) -> void
  // 4: sha256_mem(src: i32, len: i32, dst: i32) -> void
  // 5: hmac_prehashed(salt_ptr: i32, salt_len: i32, block_idx: i32, dst_ptr: i32) -> void
  // 6: salsa20_8() -> void (operates on PTR_SALSA_B in place)
  // 7: block_mix_r1() -> void (operates on PTR_X in place)
  // 8: hash_header(algo: i32) -> void
  // 9: solve_work_batch(algo: i32, start_nonce: i32, count: i32) -> i64

  // Type indices:
  // T0: () -> i32
  // T1: (i32) -> void
  // T2: (i32, i32, i32) -> void
  // T3: (i32, i32, i32, i32) -> void
  // T4: () -> void
  // T5: (i32, i32, i32) -> i64
  const types = [
    [0x60, 0, 1, I32],
    [0x60, 1, I32, 0],
    [0x60, 3, I32, I32, I32, 0],
    [0x60, 4, I32, I32, I32, I32, 0],
    [0x60, 0, 0],
    [0x60, 3, I32, I32, I32, 1, I64],
  ];

  // f0, f1, f2: pointer getters
  const f0 = encodeFunc([], OP.const32(PTR_HEADER));
  const f1 = encodeFunc([], OP.const32(PTR_TARGET));
  const f2 = encodeFunc([], OP.const32(PTR_DIGEST));

  // f3: sha256_compress(block_ptr: local 0)
  // locals: 1..15 = i, a, b, c, d, e, f, g, h, s0, s1, t1, t2, w_val, tmp
  const f3 = (() => {
    const [blk, i, a, b, c, d, e, f, g, h, s0, s1, t1, t2, tmp] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];
    const body = [
      // Load W[0..16] big-endian from blk
      ...OP.const32(0), ...OP.set(i),
      ...OP.block(), ...OP.loop(),
        ...OP.get(i), ...OP.const32(16), ...OP.ge_u, ...OP.br_if(1),
        ...OP.const32(PTR_W), ...OP.get(i), ...OP.const32(2), ...OP.shl, ...OP.add,
        ...OP.get(blk), ...OP.get(i), ...OP.const32(2), ...OP.shl, ...OP.add, ...OP.load32(0, 0),
        ...bswap32(tmp),
        ...OP.store32(0, 2),
        ...OP.get(i), ...OP.const32(1), ...OP.add, ...OP.set(i),
        ...OP.br(0),
      ...OP.end, ...OP.end,

      // Extend W[16..64]
      ...OP.const32(16), ...OP.set(i),
      ...OP.block(), ...OP.loop(),
        ...OP.get(i), ...OP.const32(64), ...OP.ge_u, ...OP.br_if(1),
        // tmp = W[i-15]
        ...OP.const32(PTR_W), ...OP.get(i), ...OP.const32(15), ...OP.sub, ...OP.const32(2), ...OP.shl, ...OP.add, ...OP.load32(), ...OP.set(tmp),
        ...OP.get(tmp), ...OP.const32(7), ...OP.rotr,
        ...OP.get(tmp), ...OP.const32(18), ...OP.rotr, ...OP.xor,
        ...OP.get(tmp), ...OP.const32(3), ...OP.shr_u, ...OP.xor, ...OP.set(s0),
        // tmp = W[i-2]
        ...OP.const32(PTR_W), ...OP.get(i), ...OP.const32(2), ...OP.sub, ...OP.const32(2), ...OP.shl, ...OP.add, ...OP.load32(), ...OP.set(tmp),
        ...OP.get(tmp), ...OP.const32(17), ...OP.rotr,
        ...OP.get(tmp), ...OP.const32(19), ...OP.rotr, ...OP.xor,
        ...OP.get(tmp), ...OP.const32(10), ...OP.shr_u, ...OP.xor, ...OP.set(s1),
        // W[i] = W[i-16] + s0 + W[i-7] + s1
        ...OP.const32(PTR_W), ...OP.get(i), ...OP.const32(2), ...OP.shl, ...OP.add,
        ...OP.const32(PTR_W), ...OP.get(i), ...OP.const32(16), ...OP.sub, ...OP.const32(2), ...OP.shl, ...OP.add, ...OP.load32(),
        ...OP.get(s0), ...OP.add,
        ...OP.const32(PTR_W), ...OP.get(i), ...OP.const32(7), ...OP.sub, ...OP.const32(2), ...OP.shl, ...OP.add, ...OP.load32(), ...OP.add,
        ...OP.get(s1), ...OP.add,
        ...OP.store32(),
        ...OP.get(i), ...OP.const32(1), ...OP.add, ...OP.set(i),
        ...OP.br(0),
      ...OP.end, ...OP.end,

      // Init a..h from PTR_STATE
      ...OP.const32(PTR_STATE), ...OP.load32(0), ...OP.set(a),
      ...OP.const32(PTR_STATE), ...OP.load32(4), ...OP.set(b),
      ...OP.const32(PTR_STATE), ...OP.load32(8), ...OP.set(c),
      ...OP.const32(PTR_STATE), ...OP.load32(12), ...OP.set(d),
      ...OP.const32(PTR_STATE), ...OP.load32(16), ...OP.set(e),
      ...OP.const32(PTR_STATE), ...OP.load32(20), ...OP.set(f),
      ...OP.const32(PTR_STATE), ...OP.load32(24), ...OP.set(g),
      ...OP.const32(PTR_STATE), ...OP.load32(28), ...OP.set(h),

      // 64 rounds
      ...OP.const32(0), ...OP.set(i),
      ...OP.block(), ...OP.loop(),
        ...OP.get(i), ...OP.const32(64), ...OP.ge_u, ...OP.br_if(1),
        // s1 = rotr(e,6) ^ rotr(e,11) ^ rotr(e,25)
        ...OP.get(e), ...OP.const32(6), ...OP.rotr,
        ...OP.get(e), ...OP.const32(11), ...OP.rotr, ...OP.xor,
        ...OP.get(e), ...OP.const32(25), ...OP.rotr, ...OP.xor,
        // ch = (e & f) ^ ((~e) & g)
        ...OP.get(e), ...OP.get(f), ...OP.and,
        ...OP.get(e), ...OP.const32(-1), ...OP.xor, ...OP.get(g), ...OP.and, ...OP.xor,
        ...OP.add,
        ...OP.get(h), ...OP.add,
        ...OP.const32(PTR_K), ...OP.get(i), ...OP.const32(2), ...OP.shl, ...OP.add, ...OP.load32(), ...OP.add,
        ...OP.const32(PTR_W), ...OP.get(i), ...OP.const32(2), ...OP.shl, ...OP.add, ...OP.load32(), ...OP.add,
        ...OP.set(t1),

        // s0 = rotr(a,2) ^ rotr(a,13) ^ rotr(a,22)
        ...OP.get(a), ...OP.const32(2), ...OP.rotr,
        ...OP.get(a), ...OP.const32(13), ...OP.rotr, ...OP.xor,
        ...OP.get(a), ...OP.const32(22), ...OP.rotr, ...OP.xor,
        // maj = (a & b) ^ (a & c) ^ (b & c)
        ...OP.get(a), ...OP.get(b), ...OP.and,
        ...OP.get(a), ...OP.get(c), ...OP.and, ...OP.xor,
        ...OP.get(b), ...OP.get(c), ...OP.and, ...OP.xor,
        ...OP.add,
        ...OP.set(t2),

        ...OP.get(g), ...OP.set(h),
        ...OP.get(f), ...OP.set(g),
        ...OP.get(e), ...OP.set(f),
        ...OP.get(d), ...OP.get(t1), ...OP.add, ...OP.set(e),
        ...OP.get(c), ...OP.set(d),
        ...OP.get(b), ...OP.set(c),
        ...OP.get(a), ...OP.set(b),
        ...OP.get(t1), ...OP.get(t2), ...OP.add, ...OP.set(a),

        ...OP.get(i), ...OP.const32(1), ...OP.add, ...OP.set(i),
        ...OP.br(0),
      ...OP.end, ...OP.end,

      // Add into PTR_STATE
      ...[a, b, c, d, e, f, g, h].flatMap((reg, idx) => [
        ...OP.const32(PTR_STATE),
        ...OP.const32(PTR_STATE), ...OP.load32(idx * 4),
        ...OP.get(reg), ...OP.add,
        ...OP.store32(idx * 4),
      ]),
    ];
    return encodeFunc([[14, I32]], body);
  })();

  // f4: sha256_mem(src: 0, len: 1, dst: 2)
  // locals: padded_len(3), offset(4), tmp(5)
  const f4 = (() => {
    const [src, len, dst, padded, off, tmp] = [0, 1, 2, 3, 4, 5];
    const body = [
      // Reset PTR_STATE from PTR_IV (32 bytes)
      ...OP.const32(PTR_STATE), ...OP.const32(PTR_IV), ...OP.const32(32), ...OP.mem_copy,
      // padded = (len + 9 + 63) & ~63
      ...OP.get(len), ...OP.const32(72), ...OP.add, ...OP.const32(-64), ...OP.and, ...OP.set(padded),
      // Zero PTR_MSGBUF[0..padded]
      ...OP.const32(PTR_MSGBUF), ...OP.const32(0), ...OP.get(padded), ...OP.mem_fill,
      // Copy src -> PTR_MSGBUF
      ...OP.const32(PTR_MSGBUF), ...OP.get(src), ...OP.get(len), ...OP.mem_copy,
      // Write 0x80 at PTR_MSGBUF + len
      ...OP.const32(PTR_MSGBUF), ...OP.get(len), ...OP.add, ...OP.const32(0x80), ...OP.store8(),
      // Write big-endian bit length (len * 8) at PTR_MSGBUF + padded - 4
      ...OP.const32(PTR_MSGBUF), ...OP.get(padded), ...OP.add, ...OP.const32(4), ...OP.sub,
      ...OP.get(len), ...OP.const32(3), ...OP.shl, ...bswap32(tmp),
      ...OP.store32(0, 2),

      // Compress each 64-byte block
      ...OP.const32(0), ...OP.set(off),
      ...OP.block(), ...OP.loop(),
        ...OP.get(off), ...OP.get(padded), ...OP.ge_u, ...OP.br_if(1),
        ...OP.const32(PTR_MSGBUF), ...OP.get(off), ...OP.add, ...OP.call(3),
        ...OP.get(off), ...OP.const32(64), ...OP.add, ...OP.set(off),
        ...OP.br(0),
      ...OP.end, ...OP.end,

      // Store big-endian digest to dst
      ...OP.const32(0), ...OP.set(off),
      ...OP.block(), ...OP.loop(),
        ...OP.get(off), ...OP.const32(32), ...OP.ge_u, ...OP.br_if(1),
        ...OP.get(dst), ...OP.get(off), ...OP.add,
        ...OP.const32(PTR_STATE), ...OP.get(off), ...OP.add, ...OP.load32(),
        ...bswap32(tmp),
        ...OP.store32(0, 0),
        ...OP.get(off), ...OP.const32(4), ...OP.add, ...OP.set(off),
        ...OP.br(0),
      ...OP.end, ...OP.end,
    ];
    return encodeFunc([[3, I32]], body);
  })();

  // f5: hmac_prehashed(salt_ptr: 0, salt_len: 1, block_idx: 2, dst_ptr: 3)
  // Uses precomputed PTR_KEYHASH (32 bytes)
  const f5 = (() => {
    const [salt, slen, bidx, dst, i, tmp] = [0, 1, 2, 3, 4, 5];
    const body = [
      // Fill HMACBUF[0..64] with 0x36, XOR first 32 bytes with KEYHASH
      ...OP.const32(PTR_HMACBUF), ...OP.const32(0x36), ...OP.const32(64), ...OP.mem_fill,
      ...OP.const32(0), ...OP.set(i),
      ...OP.block(), ...OP.loop(),
        ...OP.get(i), ...OP.const32(32), ...OP.ge_u, ...OP.br_if(1),
        ...OP.const32(PTR_HMACBUF), ...OP.get(i), ...OP.add,
        ...OP.const32(PTR_HMACBUF), ...OP.get(i), ...OP.add, ...OP.load32(),
        ...OP.const32(PTR_KEYHASH), ...OP.get(i), ...OP.add, ...OP.load32(), ...OP.xor,
        ...OP.store32(),
        ...OP.get(i), ...OP.const32(4), ...OP.add, ...OP.set(i),
        ...OP.br(0),
      ...OP.end, ...OP.end,

      // Append salt and big-endian block_idx
      ...OP.const32(PTR_HMACBUF + 64), ...OP.get(salt), ...OP.get(slen), ...OP.mem_copy,
      ...OP.const32(PTR_HMACBUF + 64), ...OP.get(slen), ...OP.add,
      ...OP.get(bidx), ...bswap32(tmp), ...OP.store32(0, 0),

      // Inner hash -> dst (temporarily)
      ...OP.const32(PTR_HMACBUF),
      ...OP.get(slen), ...OP.const32(68), ...OP.add,
      ...OP.get(dst),
      ...OP.call(4),

      // Outer hash: HMACBUF[0..64] = 0x5c XOR KEYHASH, HMACBUF[64..96] = dst[0..32]
      ...OP.const32(PTR_HMACBUF), ...OP.const32(0x5c), ...OP.const32(64), ...OP.mem_fill,
      ...OP.const32(0), ...OP.set(i),
      ...OP.block(), ...OP.loop(),
        ...OP.get(i), ...OP.const32(32), ...OP.ge_u, ...OP.br_if(1),
        ...OP.const32(PTR_HMACBUF), ...OP.get(i), ...OP.add,
        ...OP.const32(PTR_HMACBUF), ...OP.get(i), ...OP.add, ...OP.load32(),
        ...OP.const32(PTR_KEYHASH), ...OP.get(i), ...OP.add, ...OP.load32(), ...OP.xor,
        ...OP.store32(),
        ...OP.get(i), ...OP.const32(4), ...OP.add, ...OP.set(i),
        ...OP.br(0),
      ...OP.end, ...OP.end,
      ...OP.const32(PTR_HMACBUF + 64), ...OP.get(dst), ...OP.const32(32), ...OP.mem_copy,

      ...OP.const32(PTR_HMACBUF), ...OP.const32(96), ...OP.get(dst), ...OP.call(4),
    ];
    return encodeFunc([[2, I32]], body);
  })();

  // f6: salsa20_8() in-place on PTR_SALSA_B
  const f6 = (() => {
    const r = 0; // loop counter
    const xLoad = (idx) => [...OP.const32(PTR_SALSA_X), ...OP.load32(idx * 4)];
    const qrStep = (dstIdx, aIdx, bIdx, rot) => [
      ...OP.const32(PTR_SALSA_X),
      ...xLoad(dstIdx),
      ...xLoad(aIdx), ...xLoad(bIdx), ...OP.add, ...OP.const32(rot), ...OP.rotl,
      ...OP.xor,
      ...OP.store32(dstIdx * 4),
    ];
    const body = [
      ...OP.const32(PTR_SALSA_X), ...OP.const32(PTR_SALSA_B), ...OP.const32(64), ...OP.mem_copy,
      ...OP.const32(0), ...OP.set(r),
      ...OP.block(), ...OP.loop(),
        ...OP.get(r), ...OP.const32(4), ...OP.ge_u, ...OP.br_if(1),
        ...qrStep(4, 0, 12, 7), ...qrStep(8, 4, 0, 9), ...qrStep(12, 8, 4, 13), ...qrStep(0, 12, 8, 18),
        ...qrStep(9, 5, 1, 7), ...qrStep(13, 9, 5, 9), ...qrStep(1, 13, 9, 13), ...qrStep(5, 1, 13, 18),
        ...qrStep(14, 10, 6, 7), ...qrStep(2, 14, 10, 9), ...qrStep(6, 2, 14, 13), ...qrStep(10, 6, 2, 18),
        ...qrStep(3, 15, 11, 7), ...qrStep(7, 3, 15, 9), ...qrStep(11, 7, 3, 13), ...qrStep(15, 11, 7, 18),

        ...qrStep(1, 0, 3, 7), ...qrStep(2, 1, 0, 9), ...qrStep(3, 2, 1, 13), ...qrStep(0, 3, 2, 18),
        ...qrStep(6, 5, 4, 7), ...qrStep(7, 6, 5, 9), ...qrStep(4, 7, 6, 13), ...qrStep(5, 4, 7, 18),
        ...qrStep(11, 10, 9, 7), ...qrStep(8, 11, 10, 9), ...qrStep(9, 8, 11, 13), ...qrStep(10, 9, 8, 18),
        ...qrStep(12, 15, 14, 7), ...qrStep(13, 12, 15, 9), ...qrStep(14, 13, 12, 13), ...qrStep(15, 14, 13, 18),

        ...OP.get(r), ...OP.const32(1), ...OP.add, ...OP.set(r),
        ...OP.br(0),
      ...OP.end, ...OP.end,

      // B[i] += X[i]
      ...OP.const32(0), ...OP.set(r),
      ...OP.block(), ...OP.loop(),
        ...OP.get(r), ...OP.const32(64), ...OP.ge_u, ...OP.br_if(1),
        ...OP.const32(PTR_SALSA_B), ...OP.get(r), ...OP.add,
        ...OP.const32(PTR_SALSA_B), ...OP.get(r), ...OP.add, ...OP.load32(),
        ...OP.const32(PTR_SALSA_X), ...OP.get(r), ...OP.add, ...OP.load32(),
        ...OP.add,
        ...OP.store32(),
        ...OP.get(r), ...OP.const32(4), ...OP.add, ...OP.set(r),
        ...OP.br(0),
      ...OP.end, ...OP.end,
    ];
    return encodeFunc([[1, I32]], body);
  })();

  // f7: block_mix_r1() on PTR_X (128 bytes)
  const f7 = (() => {
    const i = 0;
    const body = [
      // SALSA_B[0..64] = X[64..128] ^ X[0..64]
      ...OP.const32(0), ...OP.set(i),
      ...OP.block(), ...OP.loop(),
        ...OP.get(i), ...OP.const32(64), ...OP.ge_u, ...OP.br_if(1),
        ...OP.const32(PTR_SALSA_B), ...OP.get(i), ...OP.add,
        ...OP.const32(PTR_X + 64), ...OP.get(i), ...OP.add, ...OP.load32(),
        ...OP.const32(PTR_X), ...OP.get(i), ...OP.add, ...OP.load32(), ...OP.xor,
        ...OP.store32(),
        ...OP.get(i), ...OP.const32(4), ...OP.add, ...OP.set(i),
        ...OP.br(0),
      ...OP.end, ...OP.end,
      ...OP.call(6),
      // Y0 = SALSA_B
      ...OP.const32(PTR_Y0), ...OP.const32(PTR_SALSA_B), ...OP.const32(64), ...OP.mem_copy,
      // SALSA_B = Y0 ^ X[64..128]
      ...OP.const32(0), ...OP.set(i),
      ...OP.block(), ...OP.loop(),
        ...OP.get(i), ...OP.const32(64), ...OP.ge_u, ...OP.br_if(1),
        ...OP.const32(PTR_SALSA_B), ...OP.get(i), ...OP.add,
        ...OP.const32(PTR_Y0), ...OP.get(i), ...OP.add, ...OP.load32(),
        ...OP.const32(PTR_X + 64), ...OP.get(i), ...OP.add, ...OP.load32(), ...OP.xor,
        ...OP.store32(),
        ...OP.get(i), ...OP.const32(4), ...OP.add, ...OP.set(i),
        ...OP.br(0),
      ...OP.end, ...OP.end,
      ...OP.call(6),
      // X[0..64] = Y0, X[64..128] = SALSA_B
      ...OP.const32(PTR_X), ...OP.const32(PTR_Y0), ...OP.const32(64), ...OP.mem_copy,
      ...OP.const32(PTR_X + 64), ...OP.const32(PTR_SALSA_B), ...OP.const32(64), ...OP.mem_copy,
    ];
    return encodeFunc([[1, I32]], body);
  })();

  // f8: hash_header(algo: 0) -> writes 32-byte digest into PTR_DIGEST
  const f8 = (() => {
    const [algo, i, k, vptr] = [0, 1, 2, 3];
    const body = [
      ...OP.get(algo), ...OP.eqz,
      ...OP.if_(),
        // sha256d(HEADER[80]) -> PTR_DIGEST
        ...OP.const32(PTR_HEADER), ...OP.const32(80), ...OP.const32(PTR_DIGEST), ...OP.call(4),
        ...OP.const32(PTR_DIGEST), ...OP.const32(32), ...OP.const32(PTR_DIGEST), ...OP.call(4),
      ...OP.else_,
        // scrypt(HEADER[80], HEADER[80], 1024, 1, 1, 32)
        // 1. KEYHASH = sha256(HEADER[80])
        ...OP.const32(PTR_HEADER), ...OP.const32(80), ...OP.const32(PTR_KEYHASH), ...OP.call(4),
        // 2. PBKDF2 4 blocks -> PTR_X[0..128]
        ...OP.const32(PTR_HEADER), ...OP.const32(80), ...OP.const32(1), ...OP.const32(PTR_X), ...OP.call(5),
        ...OP.const32(PTR_HEADER), ...OP.const32(80), ...OP.const32(2), ...OP.const32(PTR_X + 32), ...OP.call(5),
        ...OP.const32(PTR_HEADER), ...OP.const32(80), ...OP.const32(3), ...OP.const32(PTR_X + 64), ...OP.call(5),
        ...OP.const32(PTR_HEADER), ...OP.const32(80), ...OP.const32(4), ...OP.const32(PTR_X + 96), ...OP.call(5),

        // 3. ROMix Loop 1: for i = 0..1023: V[i] = X; block_mix_r1(X)
        ...OP.const32(0), ...OP.set(i),
        ...OP.block(), ...OP.loop(),
          ...OP.get(i), ...OP.const32(1024), ...OP.ge_u, ...OP.br_if(1),
          ...OP.const32(PTR_V), ...OP.get(i), ...OP.const32(7), ...OP.shl, ...OP.add,
          ...OP.const32(PTR_X), ...OP.const32(128), ...OP.mem_copy,
          ...OP.call(7),
          ...OP.get(i), ...OP.const32(1), ...OP.add, ...OP.set(i),
          ...OP.br(0),
        ...OP.end, ...OP.end,

        // 4. ROMix Loop 2: for i = 0..1023: j = X[16] & 1023; X ^= V[j]; block_mix_r1(X)
        ...OP.const32(0), ...OP.set(i),
        ...OP.block(), ...OP.loop(),
          ...OP.get(i), ...OP.const32(1024), ...OP.ge_u, ...OP.br_if(1),
          ...OP.const32(PTR_V),
          ...OP.const32(PTR_X + 64), ...OP.load32(), ...OP.const32(1023), ...OP.and,
          ...OP.const32(7), ...OP.shl, ...OP.add, ...OP.set(vptr),

          ...OP.const32(0), ...OP.set(k),
          ...OP.block(), ...OP.loop(),
            ...OP.get(k), ...OP.const32(128), ...OP.ge_u, ...OP.br_if(1),
            ...OP.const32(PTR_X), ...OP.get(k), ...OP.add,
            ...OP.const32(PTR_X), ...OP.get(k), ...OP.add, ...OP.load32(),
            ...OP.get(vptr), ...OP.get(k), ...OP.add, ...OP.load32(), ...OP.xor,
            ...OP.store32(),
            ...OP.get(k), ...OP.const32(4), ...OP.add, ...OP.set(k),
            ...OP.br(0),
          ...OP.end, ...OP.end,

          ...OP.call(7),
          ...OP.get(i), ...OP.const32(1), ...OP.add, ...OP.set(i),
          ...OP.br(0),
        ...OP.end, ...OP.end,

        // 5. Final PBKDF2 1 block -> PTR_DIGEST
        ...OP.const32(PTR_X), ...OP.const32(128), ...OP.const32(1), ...OP.const32(PTR_DIGEST), ...OP.call(5),
      ...OP.end,
    ];
    return encodeFunc([[3, I32]], body);
  })();

  // f9: solve_work_batch(algo: 0, start_nonce: 1, count: 2) -> i64
  const f9 = (() => {
    const [algo, start, count, idx, nonce, bIdx, dByte, tByte, hit] = [0, 1, 2, 3, 4, 5, 6, 7, 8];
    const body = [
      ...OP.const32(0), ...OP.set(idx),
      ...OP.block(), ...OP.loop(),
        ...OP.get(idx), ...OP.get(count), ...OP.ge_u, ...OP.br_if(1),
        ...OP.get(start), ...OP.get(idx), ...OP.add, ...OP.set(nonce),
        ...OP.const32(PTR_HEADER + 76), ...OP.get(nonce), ...OP.store32(),
        ...OP.get(algo), ...OP.call(8),

        // Compare little-endian 256-bit PTR_DIGEST <= PTR_TARGET from byte 31 down to 0
        ...OP.const32(1), ...OP.set(hit),
        ...OP.const32(31), ...OP.set(bIdx),
        ...OP.block(), ...OP.loop(),
          ...OP.const32(PTR_DIGEST), ...OP.get(bIdx), ...OP.add, ...OP.load8u(), ...OP.set(dByte),
          ...OP.const32(PTR_TARGET), ...OP.get(bIdx), ...OP.add, ...OP.load8u(), ...OP.set(tByte),
          ...OP.get(dByte), ...OP.get(tByte), ...OP.lt_u, ...OP.br_if(1), // strictly less -> hit=1!
          ...OP.get(dByte), ...OP.get(tByte), ...OP.gt_u,
          ...OP.if_(),
            ...OP.const32(0), ...OP.set(hit),
            ...OP.br(2), // strictly greater -> miss!
          ...OP.end,
          ...OP.get(bIdx), ...OP.eqz, ...OP.br_if(1), // all 32 bytes equal -> hit=1!
          ...OP.get(bIdx), ...OP.const32(1), ...OP.sub, ...OP.set(bIdx),
          ...OP.br(0),
        ...OP.end, ...OP.end,

        ...OP.get(hit),
        ...OP.if_(),
          ...OP.const64(0x100000000n),
          ...OP.get(nonce), ...OP.i64_extend_i32_u,
          ...OP.i64_or,
          ...OP.ret,
        ...OP.end,

        ...OP.get(idx), ...OP.const32(1), ...OP.add, ...OP.set(idx),
        ...OP.br(0),
      ...OP.end, ...OP.end,
      ...OP.const64(0n),
    ];
    return encodeFunc([[6, I32]], body);
  })();

  // SHA-256 constants data segment (K[64] at 0x0100 + IV[8] at 0x0200 = 288 contiguous bytes)
  const K_WORDS = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
    // IV[0..8] immediately at 0x0200:
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ];
  const constBuf = Buffer.alloc(K_WORDS.length * 4);
  K_WORDS.forEach((w, idx) => constBuf.writeUInt32LE(w >>> 0, idx * 4));

  const typeSec = section(1, [...uleb(types.length), ...types.flat()]);
  const funcTypes = [0, 0, 0, 1, 2, 3, 4, 4, 1, 5];
  const funcSec = section(3, [...uleb(funcTypes.length), ...funcTypes]);
  const memSec = section(5, [0x01, 0x01, ...uleb(3), ...uleb(3)]); // 3 pages (192 KiB)
  const exports = [
    [...strBytes("memory"), 0x02, 0x00],
    [...strBytes("header_ptr"), 0x00, 0x00],
    [...strBytes("target_ptr"), 0x00, 0x01],
    [...strBytes("digest_ptr"), 0x00, 0x02],
    [...strBytes("hash_header"), 0x00, 0x08],
    [...strBytes("solve_work_batch"), 0x00, 0x09],
  ];
  const exportSec = section(7, [...uleb(exports.length), ...exports.flat()]);
  const bodies = [f0, f1, f2, f3, f4, f5, f6, f7, f8, f9];
  const codeSec = section(10, [...uleb(bodies.length), ...bodies.flat()]);
  const dataSeg = [0x00, ...OP.const32(PTR_K), ...OP.end, ...uleb(constBuf.length), ...constBuf];
  const dataSec = section(11, [0x01, ...dataSeg]);

  return new Uint8Array([
    0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
    ...typeSec,
    ...funcSec,
    ...memSec,
    ...exportSec,
    ...codeSec,
    ...dataSec,
  ]);
}
