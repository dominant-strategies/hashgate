// Zero-dependency WebAssembly binary compiler for upgraded `quai/arxtree-v1`:
// - Index-Only `13.25 MiB` (`212` pages) memory layout (3x smaller than old 38.1 MiB layout!)
// - `128 KiB` (`16,384 x u64`) L1 table with 24-round `mix64` slot initialization
// - Built-in Keccak-256 (`keccak_f1600`), 27-byte proof bit-packer, and 256-bit big-endian target check!
// - Matches `src/lib.rs`, `js/arxtree.mjs`, and `QuaiArxTreeVerifier.sol` bit-for-bit.

import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const I32 = 0x7f;
const I64 = 0x7e;
const VOID = 0x40;

export const MEM_LAYOUT = {
  PAGES: 212, // 212 * 64 KiB = 13,893,632 B (13.25 MiB)
  SEED_PTR: 0x000000, // 40 B: [0..32] headerHash32 + [32..40] attemptNonce (LE u64)
  TARGET_PTR: 0x000030, // 32 B: [48..80] targetBe32 (big-endian uint256)
  PROOF27_PTR: 0x000050, // 27 B: [80..107] canonical packedProof27
  WHASH_PTR: 0x000070, // 32 B: [112..144] Keccak256(headerHash32 || packedProof27)
  LEAVES_PTR: 0x000090, // 32 B: [144..176] 8 x u32 canonical leaf indices
  KSTATE_PTR: 0x0000c0, // 200 B: 25 x u64 Keccak-f[1600] state
  KBC_PTR: 0x000190, // 40 B: 5 x u64 Keccak theta scratch
  KBLK_PTR: 0x0001c0, // 136 B: Keccak rate block
  KRC_PTR: 0x000250, // 192 B: 24 x u64 Keccak round constants (data section)
  KROTC_PTR: 0x000310, // 24 B: Keccak rho offsets (data section)
  KPILN_PTR: 0x000328, // 24 B: Keccak pi lane indices * 8 (data section)
  LOC_PTR: 0x000400, // 64 * 24 B = 1,536 B: Level-1 per-bucket cache (v0:u64, v1:u64, x:u32)
  PLOC_PTR: 0x000a00, // 64 * 32 B = 2,048 B: Level-2 per-bucket cache (p0:u64, p1:u64, pairIdx:u32, x0:u32, x1:u32)
  L1_PTR: 0x002000, // 131,072 B (128 KiB: 16,384 x u64)
  CA_PTR: 0x023000, // 1,048,580 B (262,145 x u32)
  CB_PTR: 0x124000, // 1,048,580 B (262,145 x u32)
  IDX0_PTR: 0x225000, // 2,097,152 B (524,288 x u32)
  PAIRS_PTR: 0x425000, // 4,718,592 B (589,824 x u64)
  QUADS_PTR: 0x8a5000, // 4,718,592 B (589,824 x u64) -> ends at 0xd25000 (13.14 MiB)
};

const N_LEAVES = 524_288;
const N_BUCKETS = 262_144;
const MAX_ITEMS = 589_824;
const L1_WORDS = 16_384;
const LOCAL_CAP = 64;

const C0 = -0x61c8864680b583ebn; // 0x9e3779b97f4a7c15
const C1 = -0x40a7b892e31b1a47n; // 0xbf58476d1ce4e5b9
const C2 = -0x6b2fb644ecceee15n; // 0x94d049bb133111eb
const C3 = -0x2917014799a6026dn; // 0xd6e8feb86659fd93
const DOMAIN_L1 = 0x1111111111111111n;
const DOMAIN_L2 = 0x2222222222222222n;
const ROOT_MASK = 0x0fffffffffn; // 36 bits

const KECCAK_RC = [
  0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an, 0x8000000080008000n,
  0x000000000000808bn, 0x0000000080000001n, 0x8000000080008081n, 0x8000000000008009n,
  0x000000000000008an, 0x0000000000000088n, 0x0000000080008009n, 0x000000008000000an,
  0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n,
  0x8000000000008002n, 0x8000000000000080n, 0x000000000000800an, 0x800000008000000an,
  0x8000000080008081n, 0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n,
];
const KECCAK_ROTC = [1, 3, 6, 10, 15, 21, 28, 36, 45, 55, 2, 14, 27, 41, 56, 8, 25, 43, 62, 18, 39, 61, 20, 44];
const KECCAK_PILN = [10, 7, 11, 17, 18, 3, 5, 16, 8, 21, 24, 4, 15, 23, 19, 13, 12, 2, 20, 14, 22, 9, 6, 1];

function buildKeccakConstBytes() {
  const buf = Buffer.alloc(192 + 24 + 24);
  for (let i = 0; i < 24; i++) buf.writeBigUInt64LE(KECCAK_RC[i], i * 8);
  for (let i = 0; i < 24; i++) buf[192 + i] = KECCAK_ROTC[i];
  for (let i = 0; i < 24; i++) buf[216 + i] = KECCAK_PILN[i] * 8; // pre-scaled by 8 bytes!
  return [...buf];
}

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
    if ((n === 0 && (b & 0x40) === 0) || (n === -1 && (b & 0x40) !== 0)) more = false;
    else b |= 0x80;
    out.push(b);
  }
  return out;
}

function sleb64(vBig) {
  const out = [];
  let n = BigInt.asIntN(64, BigInt(vBig));
  let more = true;
  while (more) {
    let b = Number(n & 0x7fn);
    n >>= 7n;
    if ((n === 0n && (b & 0x40) === 0) || (n === -1n && (b & 0x40) !== 0)) more = false;
    else b |= 0x80;
    out.push(b);
  }
  return out;
}

const strBytes = (s) => {
  const b = Buffer.from(s, "utf8");
  return [...uleb(b.length), ...b];
};
const section = (id, payload) => [id, ...uleb(payload.length), ...payload];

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
  gget: (g) => [0x23, ...uleb(g)],
  gset: (g) => [0x24, ...uleb(g)],
  load32: (off = 0, align = 2) => [0x28, ...uleb(align), ...uleb(off)],
  load64: (off = 0, align = 3) => [0x29, ...uleb(align), ...uleb(off)],
  load8u: (off = 0) => [0x2d, 0x00, ...uleb(off)],
  store32: (off = 0, align = 2) => [0x36, ...uleb(align), ...uleb(off)],
  store64: (off = 0, align = 3) => [0x37, ...uleb(align), ...uleb(off)],
  store8: (off = 0) => [0x3a, 0x00, ...uleb(off)],
  c32: (v) => [0x41, ...sleb(v)],
  c64: (v) => [0x42, ...sleb64(v)],
  eqz32: [0x45],
  eq32: [0x46],
  ne32: [0x47],
  lt_u32: [0x49],
  gt_u32: [0x4b],
  le_u32: [0x4d],
  ge_u32: [0x4f],
  eq64: [0x51],
  add32: [0x6a],
  sub32: [0x6b],
  mul32: [0x6c],
  rem_u32: [0x6f],
  and32: [0x71],
  or32: [0x72],
  xor32: [0x73],
  shl32: [0x74],
  shr_u32: [0x76],
  add64: [0x7c],
  mul64: [0x7e],
  and64: [0x83],
  or64: [0x84],
  xor64: [0x85],
  shl64: [0x86],
  shr_u64: [0x88],
  rotl64: [0x89],
  wrap64: [0xa7],
  ext32u: [0xad],
};

function encodeFunc(localGroups, bodyBytes) {
  const locals = [...uleb(localGroups.length)];
  for (const [cnt, typ] of localGroups) locals.push(...uleb(cnt), typ);
  const full = [...locals, ...bodyBytes, ...OP.end];
  return [...uleb(full.length), ...full];
}

export function compileArxTreeWasm() {
  // Functions:
  // 0: seed_ptr() -> i32
  // 1: target_ptr() -> i32
  // 2: proof27_ptr() -> i32
  // 3: work_hash_ptr() -> i32
  // 4: leaves_ptr() -> i32
  // 5: mix64(i64) -> i64
  // 6: arx_mix128(i64, i64, i64, i64, i64) -> i64 (+ G0 = out1)
  // 7: leaf_table(k0:i64, k1:i64, k2:i64, k3:i64, x:i32) -> i64 (+ G0 = out1)
  // 8: prefix_starts(arrPtr:i32) -> void
  // 9: pack_and_check_target() -> i32 (packs LEAVES_PTR + SEED_PTR[32..40] -> PROOF27_PTR, runs Keccak256(59B) -> WHASH_PTR, returns 1 if WHASH <= TARGET)
  // 10: solve_once() -> i32
  const FN_MIX64 = 5;
  const FN_MIX128 = 6;
  const FN_LEAF = 7;
  const FN_STARTS = 8;
  const FN_PACK_CHECK = 9;

  // Types:
  // 0: () -> i32
  // 1: (i64) -> i64
  // 2: (i64, i64, i64, i64, i64) -> i64
  // 3: (i64, i64, i64, i64, i32) -> i64
  // 4: (i32) -> ()
  const typeSec = section(1, [
    ...uleb(5),
    0x60, 0x00, 0x01, I32,
    0x60, 0x01, I64, 0x01, I64,
    0x60, 0x05, I64, I64, I64, I64, I64, 0x01, I64,
    0x60, 0x05, I64, I64, I64, I64, I32, 0x01, I64,
    0x60, 0x01, I32, 0x00,
  ]);

  const funcSec = section(3, [...uleb(11), 0, 0, 0, 0, 0, 1, 2, 3, 4, 0, 0]);
  const memSec = section(5, [0x01, 0x01, ...uleb(MEM_LAYOUT.PAGES), ...uleb(MEM_LAYOUT.PAGES)]);
  const globSec = section(6, [0x01, I64, 0x01, ...OP.c64(0n), ...OP.end]);

  const expSec = section(7, [
    ...uleb(7),
    ...strBytes("memory"), 0x02, 0x00,
    ...strBytes("seed_ptr"), 0x00, 0x00,
    ...strBytes("target_ptr"), 0x00, 0x01,
    ...strBytes("proof27_ptr"), 0x00, 0x02,
    ...strBytes("work_hash_ptr"), 0x00, 0x03,
    ...strBytes("leaves_ptr"), 0x00, 0x04,
    ...strBytes("solve_once"), 0x00, 10,
  ]);

  const f0 = encodeFunc([], [...OP.c32(MEM_LAYOUT.SEED_PTR)]);
  const f1 = encodeFunc([], [...OP.c32(MEM_LAYOUT.TARGET_PTR)]);
  const f2 = encodeFunc([], [...OP.c32(MEM_LAYOUT.PROOF27_PTR)]);
  const f3 = encodeFunc([], [...OP.c32(MEM_LAYOUT.WHASH_PTR)]);
  const f4 = encodeFunc([], [...OP.c32(MEM_LAYOUT.LEAVES_PTR)]);

  // Func 5: mix64(x:0) -> i64
  const f5 = encodeFunc(
    [],
    [
      ...OP.get(0), ...OP.c64(C0), ...OP.add64, ...OP.tee(0),
      ...OP.get(0), ...OP.c64(30n), ...OP.shr_u64, ...OP.xor64, ...OP.c64(C1), ...OP.mul64, ...OP.tee(0),
      ...OP.get(0), ...OP.c64(27n), ...OP.shr_u64, ...OP.xor64, ...OP.c64(C2), ...OP.mul64, ...OP.tee(0),
      ...OP.get(0), ...OP.c64(31n), ...OP.shr_u64, ...OP.xor64,
    ],
  );

  // Func 6: arx_mix128(a0:0, a1:1, b0:2, b1:3, key:4) -> i64 (+ G0 = out1)
  const mix128Round = [
    ...OP.get(5), ...OP.get(6), ...OP.add64, ...OP.c64(C1), ...OP.mul64, ...OP.set(5),
    ...OP.get(6), ...OP.get(5), ...OP.xor64, ...OP.c64(23n), ...OP.rotl64, ...OP.c64(C2), ...OP.mul64, ...OP.set(6),
    ...OP.get(5), ...OP.get(5), ...OP.c64(29n), ...OP.shr_u64, ...OP.xor64, ...OP.set(5),
    ...OP.get(6), ...OP.get(5), ...OP.c64(13n), ...OP.rotl64, ...OP.add64, ...OP.set(6),
  ];
  const f6 = encodeFunc(
    [[2, I64]],
    [
      ...OP.get(0), ...OP.get(4), ...OP.add64, ...OP.get(3), ...OP.c64(17n), ...OP.rotl64, ...OP.xor64, ...OP.set(5),
      ...OP.get(2), ...OP.get(4), ...OP.c64(31n), ...OP.rotl64, ...OP.add64, ...OP.get(1), ...OP.c64(29n), ...OP.rotl64, ...OP.xor64, ...OP.set(6),
      ...mix128Round, ...mix128Round, ...mix128Round,
      ...OP.get(6), ...OP.get(2), ...OP.xor64, ...OP.get(1), ...OP.xor64, ...OP.gset(0),
      ...OP.get(5), ...OP.get(0), ...OP.xor64, ...OP.get(3), ...OP.xor64,
    ],
  );

  // Func 7: leaf_table(k0:0, k1:1, k2:2, k3:3, x:4) -> i64 (+ G0 = out1)
  // Locals: 5:s0(i64), 6:s1(i64), 7:xu(i64)
  const leafRound = [
    ...OP.c32(MEM_LAYOUT.L1_PTR),
    ...OP.get(5), ...OP.get(6), ...OP.xor64, ...OP.wrap64, ...OP.c32(0x3fff), ...OP.and32, ...OP.c32(3), ...OP.shl32,
    ...OP.add32, ...OP.load64(0),
    ...OP.get(2), ...OP.xor64, ...OP.get(5), ...OP.add64, ...OP.c64(C1), ...OP.mul64, ...OP.set(5),
    ...OP.get(6), ...OP.get(5), ...OP.c64(23n), ...OP.rotl64, ...OP.xor64,
    ...OP.get(3), ...OP.add64, ...OP.c64(C2), ...OP.mul64, ...OP.set(6),
    ...OP.get(5), ...OP.get(5), ...OP.c64(29n), ...OP.shr_u64, ...OP.xor64, ...OP.set(5),
  ];
  const f7 = encodeFunc(
    [[3, I64]],
    [
      ...OP.get(4), ...OP.ext32u, ...OP.tee(7), ...OP.c64(C0), ...OP.mul64, ...OP.get(0), ...OP.xor64, ...OP.set(5),
      ...OP.get(7), ...OP.c64(25n), ...OP.rotl64, ...OP.c64(C1), ...OP.mul64, ...OP.get(1), ...OP.xor64, ...OP.set(6),
      ...leafRound, ...leafRound, ...leafRound, ...leafRound, ...leafRound, ...leafRound,
      ...OP.get(6), ...OP.get(3), ...OP.xor64, ...OP.gset(0),
      ...OP.get(5), ...OP.get(2), ...OP.xor64,
    ],
  );

  // Func 8: prefix_starts(arrPtr:0) -> void
  // Locals: 1:i(i32), 2:sum(i32), 3:p(i32)
  const f8 = encodeFunc(
    [[3, I32]],
    [
      ...OP.get(0), ...OP.c32(0), ...OP.store32(0),
      ...OP.c32(0), ...OP.set(2),
      ...OP.c32(1), ...OP.set(1),
      ...OP.block(), ...OP.loop(),
        ...OP.get(1), ...OP.c32(N_BUCKETS + 1), ...OP.ge_u32, ...OP.br_if(1),
        ...OP.get(0), ...OP.get(1), ...OP.c32(2), ...OP.shl32, ...OP.add32, ...OP.tee(3),
        ...OP.load32(0), ...OP.get(2), ...OP.add32, ...OP.tee(2),
        ...OP.get(3), ...OP.get(2), ...OP.store32(0),
        ...OP.drop,
        ...OP.get(1), ...OP.c32(1), ...OP.add32, ...OP.set(1),
        ...OP.br(0),
      ...OP.end, ...OP.end,
    ],
  );

  // Func 9: pack_and_check_target() -> i32
  // 1) Packs SEED_PTR[32..40] (nonce) + LEAVES_PTR[0..32] (8 x 19b) -> PROOF27_PTR[0..27]
  // 2) Builds 59-byte message (SEED_PTR[0..32] || PROOF27_PTR[0..27]) in KBLK_PTR[0..136], pads 0x01 / 0x80, runs 24-round Keccak-f[1600] -> WHASH_PTR[0..32]
  // 3) Compares WHASH_PTR[0..32] <= TARGET_PTR[0..32] big-endian byte-by-byte!
  // Locals: 0:i(i32), 1:pos(i32), 2:bits(i32), 3:r(i32), 4:j(i32), 5:p(i32),
  //         6:acc(i64), 7:t(i64), 8:tmp(i64), 9:s0(i64), 10:s1(i64), 11:s2(i64), 12:s3(i64), 13:s4(i64)
  const f9 = encodeFunc(
    [[6, I32], [8, I64]],
    [
      // Copy 8-byte attemptNonce to PROOF27_PTR[0..8]
      ...OP.c32(MEM_LAYOUT.PROOF27_PTR), ...OP.c32(MEM_LAYOUT.SEED_PTR), ...OP.load64(32), ...OP.store64(0),
      ...OP.c64(0n), ...OP.set(6), // acc
      ...OP.c32(0), ...OP.set(2),  // bits
      ...OP.c32(8), ...OP.set(1),  // pos = 8
      ...OP.c32(0), ...OP.set(0),  // i = 0..8
      ...OP.block(), ...OP.loop(),
        ...OP.get(0), ...OP.c32(8), ...OP.ge_u32, ...OP.br_if(1),
        ...OP.get(6),
        ...OP.c32(MEM_LAYOUT.LEAVES_PTR), ...OP.get(0), ...OP.c32(2), ...OP.shl32, ...OP.add32, ...OP.load32(0),
        ...OP.c32(0x7ffff), ...OP.and32, ...OP.ext32u,
        ...OP.get(2), ...OP.ext32u, ...OP.shl64, ...OP.or64, ...OP.set(6),
        ...OP.get(2), ...OP.c32(19), ...OP.add32, ...OP.set(2),
        ...OP.block(), ...OP.loop(),
          ...OP.get(2), ...OP.c32(8), ...OP.lt_u32, ...OP.br_if(1),
          ...OP.c32(MEM_LAYOUT.PROOF27_PTR), ...OP.get(1), ...OP.add32,
          ...OP.get(6), ...OP.wrap64, ...OP.store8(0),
          ...OP.get(1), ...OP.c32(1), ...OP.add32, ...OP.set(1),
          ...OP.get(6), ...OP.c64(8n), ...OP.shr_u64, ...OP.set(6),
          ...OP.get(2), ...OP.c32(8), ...OP.sub32, ...OP.set(2),
          ...OP.br(0),
        ...OP.end, ...OP.end,
        ...OP.get(0), ...OP.c32(1), ...OP.add32, ...OP.set(0),
        ...OP.br(0),
      ...OP.end, ...OP.end,

      // Zero KBLK_PTR (136 B = 17 x u64) and KSTATE_PTR (200 B = 25 x u64)
      ...OP.c32(0), ...OP.set(0),
      ...OP.block(), ...OP.loop(),
        ...OP.get(0), ...OP.c32(136), ...OP.ge_u32, ...OP.br_if(1),
        ...OP.c32(MEM_LAYOUT.KBLK_PTR), ...OP.get(0), ...OP.add32, ...OP.c64(0n), ...OP.store64(0),
        ...OP.get(0), ...OP.c32(8), ...OP.add32, ...OP.set(0),
        ...OP.br(0),
      ...OP.end, ...OP.end,
      ...OP.c32(0), ...OP.set(0),
      ...OP.block(), ...OP.loop(),
        ...OP.get(0), ...OP.c32(200), ...OP.ge_u32, ...OP.br_if(1),
        ...OP.c32(MEM_LAYOUT.KSTATE_PTR), ...OP.get(0), ...OP.add32, ...OP.c64(0n), ...OP.store64(0),
        ...OP.get(0), ...OP.c32(8), ...OP.add32, ...OP.set(0),
        ...OP.br(0),
      ...OP.end, ...OP.end,

      // Copy 32B headerHash + 27B proof27 into KBLK_PTR[0..59], pad 0x01 at [59] and 0x80 at [135]
      ...OP.c32(MEM_LAYOUT.KBLK_PTR), ...OP.c32(MEM_LAYOUT.SEED_PTR), ...OP.load64(0), ...OP.store64(0),
      ...OP.c32(MEM_LAYOUT.KBLK_PTR), ...OP.c32(MEM_LAYOUT.SEED_PTR), ...OP.load64(8), ...OP.store64(8),
      ...OP.c32(MEM_LAYOUT.KBLK_PTR), ...OP.c32(MEM_LAYOUT.SEED_PTR), ...OP.load64(16), ...OP.store64(16),
      ...OP.c32(MEM_LAYOUT.KBLK_PTR), ...OP.c32(MEM_LAYOUT.SEED_PTR), ...OP.load64(24), ...OP.store64(24),
      ...OP.c32(0), ...OP.set(0),
      ...OP.block(), ...OP.loop(),
        ...OP.get(0), ...OP.c32(27), ...OP.ge_u32, ...OP.br_if(1),
        ...OP.c32(MEM_LAYOUT.KBLK_PTR + 32), ...OP.get(0), ...OP.add32,
        ...OP.c32(MEM_LAYOUT.PROOF27_PTR), ...OP.get(0), ...OP.add32, ...OP.load8u(0),
        ...OP.store8(0),
        ...OP.get(0), ...OP.c32(1), ...OP.add32, ...OP.set(0),
        ...OP.br(0),
      ...OP.end, ...OP.end,
      ...OP.c32(MEM_LAYOUT.KBLK_PTR + 59), ...OP.c32(0x01), ...OP.store8(0),
      ...OP.c32(MEM_LAYOUT.KBLK_PTR + 135), ...OP.c32(0x80), ...OP.store8(0),

      // Absorb 17 u64 words into KSTATE_PTR[0..136]
      ...OP.c32(0), ...OP.set(0),
      ...OP.block(), ...OP.loop(),
        ...OP.get(0), ...OP.c32(136), ...OP.ge_u32, ...OP.br_if(1),
        ...OP.c32(MEM_LAYOUT.KSTATE_PTR), ...OP.get(0), ...OP.add32,
        ...OP.c32(MEM_LAYOUT.KBLK_PTR), ...OP.get(0), ...OP.add32, ...OP.load64(0),
        ...OP.store64(0),
        ...OP.get(0), ...OP.c32(8), ...OP.add32, ...OP.set(0),
        ...OP.br(0),
      ...OP.end, ...OP.end,

      // Keccak-f[1600]: 24 rounds
      ...OP.c32(0), ...OP.set(3),
      ...OP.block(), ...OP.loop(),
        ...OP.get(3), ...OP.c32(24), ...OP.ge_u32, ...OP.br_if(1),
        // Theta step 1: bc[i] = st[i]^st[i+5]^st[i+10]^st[i+15]^st[i+20]
        ...OP.c32(0), ...OP.set(0),
        ...OP.block(), ...OP.loop(),
          ...OP.get(0), ...OP.c32(5), ...OP.ge_u32, ...OP.br_if(1),
          ...OP.c32(MEM_LAYOUT.KSTATE_PTR), ...OP.get(0), ...OP.c32(3), ...OP.shl32, ...OP.add32, ...OP.tee(5),
          ...OP.load64(0),
          ...OP.get(5), ...OP.load64(40), ...OP.xor64,
          ...OP.get(5), ...OP.load64(80), ...OP.xor64,
          ...OP.get(5), ...OP.load64(120), ...OP.xor64,
          ...OP.get(5), ...OP.load64(160), ...OP.xor64,
          ...OP.set(7),
          ...OP.c32(MEM_LAYOUT.KBC_PTR), ...OP.get(0), ...OP.c32(3), ...OP.shl32, ...OP.add32,
          ...OP.get(7), ...OP.store64(0),
          ...OP.get(0), ...OP.c32(1), ...OP.add32, ...OP.set(0),
          ...OP.br(0),
        ...OP.end, ...OP.end,
        // Theta step 2: t = bc[(i+4)%5] ^ rotl(bc[(i+1)%5], 1)
        ...OP.c32(0), ...OP.set(0),
        ...OP.block(), ...OP.loop(),
          ...OP.get(0), ...OP.c32(5), ...OP.ge_u32, ...OP.br_if(1),
          ...OP.c32(MEM_LAYOUT.KBC_PTR), ...OP.get(0), ...OP.c32(4), ...OP.add32, ...OP.c32(5), ...OP.rem_u32, ...OP.c32(3), ...OP.shl32, ...OP.add32, ...OP.load64(0),
          ...OP.c32(MEM_LAYOUT.KBC_PTR), ...OP.get(0), ...OP.c32(1), ...OP.add32, ...OP.c32(5), ...OP.rem_u32, ...OP.c32(3), ...OP.shl32, ...OP.add32, ...OP.load64(0),
          ...OP.c64(1n), ...OP.rotl64, ...OP.xor64, ...OP.set(7),
          ...OP.c32(MEM_LAYOUT.KSTATE_PTR), ...OP.get(0), ...OP.c32(3), ...OP.shl32, ...OP.add32, ...OP.tee(5),
          ...OP.get(5), ...OP.load64(0), ...OP.get(7), ...OP.xor64, ...OP.store64(0),
          ...OP.get(5), ...OP.get(5), ...OP.load64(40), ...OP.get(7), ...OP.xor64, ...OP.store64(40),
          ...OP.get(5), ...OP.get(5), ...OP.load64(80), ...OP.get(7), ...OP.xor64, ...OP.store64(80),
          ...OP.get(5), ...OP.get(5), ...OP.load64(120), ...OP.get(7), ...OP.xor64, ...OP.store64(120),
          ...OP.get(5), ...OP.get(5), ...OP.load64(160), ...OP.get(7), ...OP.xor64, ...OP.store64(160),
          ...OP.get(0), ...OP.c32(1), ...OP.add32, ...OP.set(0),
          ...OP.br(0),
        ...OP.end, ...OP.end,
        // Rho + Pi
        ...OP.c32(MEM_LAYOUT.KSTATE_PTR), ...OP.load64(8), ...OP.set(7), // t = st[1]
        ...OP.c32(0), ...OP.set(0),
        ...OP.block(), ...OP.loop(),
          ...OP.get(0), ...OP.c32(24), ...OP.ge_u32, ...OP.br_if(1),
          ...OP.c32(MEM_LAYOUT.KSTATE_PTR),
          ...OP.c32(MEM_LAYOUT.KPILN_PTR), ...OP.get(0), ...OP.add32, ...OP.load8u(0),
          ...OP.add32, ...OP.tee(5),
          ...OP.load64(0), ...OP.set(8), // tmp = st[j]
          ...OP.get(5),
          ...OP.get(7),
          ...OP.c32(MEM_LAYOUT.KROTC_PTR), ...OP.get(0), ...OP.add32, ...OP.load8u(0), ...OP.ext32u,
          ...OP.rotl64, ...OP.store64(0),
          ...OP.get(8), ...OP.set(7),
          ...OP.get(0), ...OP.c32(1), ...OP.add32, ...OP.set(0),
          ...OP.br(0),
        ...OP.end, ...OP.end,
        // Chi
        ...OP.c32(0), ...OP.set(4),
        ...OP.block(), ...OP.loop(),
          ...OP.get(4), ...OP.c32(200), ...OP.ge_u32, ...OP.br_if(1),
          ...OP.c32(MEM_LAYOUT.KSTATE_PTR), ...OP.get(4), ...OP.add32, ...OP.tee(5),
          ...OP.load64(0), ...OP.set(9),
          ...OP.get(5), ...OP.load64(8), ...OP.set(10),
          ...OP.get(5), ...OP.load64(16), ...OP.set(11),
          ...OP.get(5), ...OP.load64(24), ...OP.set(12),
          ...OP.get(5), ...OP.load64(32), ...OP.set(13),
          ...OP.get(5), ...OP.get(9), ...OP.get(10), ...OP.c64(-1n), ...OP.xor64, ...OP.get(11), ...OP.and64, ...OP.xor64, ...OP.store64(0),
          ...OP.get(5), ...OP.get(10), ...OP.get(11), ...OP.c64(-1n), ...OP.xor64, ...OP.get(12), ...OP.and64, ...OP.xor64, ...OP.store64(8),
          ...OP.get(5), ...OP.get(11), ...OP.get(12), ...OP.c64(-1n), ...OP.xor64, ...OP.get(13), ...OP.and64, ...OP.xor64, ...OP.store64(16),
          ...OP.get(5), ...OP.get(12), ...OP.get(13), ...OP.c64(-1n), ...OP.xor64, ...OP.get(9), ...OP.and64, ...OP.xor64, ...OP.store64(24),
          ...OP.get(5), ...OP.get(13), ...OP.get(9), ...OP.c64(-1n), ...OP.xor64, ...OP.get(10), ...OP.and64, ...OP.xor64, ...OP.store64(32),
          ...OP.get(4), ...OP.c32(40), ...OP.add32, ...OP.set(4),
          ...OP.br(0),
        ...OP.end, ...OP.end,
        // Iota: st[0] ^= RC[r]
        ...OP.c32(MEM_LAYOUT.KSTATE_PTR),
        ...OP.c32(MEM_LAYOUT.KSTATE_PTR), ...OP.load64(0),
        ...OP.c32(MEM_LAYOUT.KRC_PTR), ...OP.get(3), ...OP.c32(3), ...OP.shl32, ...OP.add32, ...OP.load64(0),
        ...OP.xor64, ...OP.store64(0),
        ...OP.get(3), ...OP.c32(1), ...OP.add32, ...OP.set(3),
        ...OP.br(0),
      ...OP.end, ...OP.end,

      // Squeeze 32 bytes to WHASH_PTR
      ...OP.c32(MEM_LAYOUT.WHASH_PTR), ...OP.c32(MEM_LAYOUT.KSTATE_PTR), ...OP.load64(0), ...OP.store64(0),
      ...OP.c32(MEM_LAYOUT.WHASH_PTR), ...OP.c32(MEM_LAYOUT.KSTATE_PTR), ...OP.load64(8), ...OP.store64(8),
      ...OP.c32(MEM_LAYOUT.WHASH_PTR), ...OP.c32(MEM_LAYOUT.KSTATE_PTR), ...OP.load64(16), ...OP.store64(16),
      ...OP.c32(MEM_LAYOUT.WHASH_PTR), ...OP.c32(MEM_LAYOUT.KSTATE_PTR), ...OP.load64(24), ...OP.store64(24),

      // Compare WHASH_PTR[0..32] <= TARGET_PTR[0..32] big-endian
      ...OP.c32(0), ...OP.set(0),
      ...OP.block(), ...OP.loop(),
        ...OP.get(0), ...OP.c32(32), ...OP.ge_u32, ...OP.br_if(1),
        ...OP.c32(MEM_LAYOUT.WHASH_PTR), ...OP.get(0), ...OP.add32, ...OP.load8u(0), ...OP.set(1),
        ...OP.c32(MEM_LAYOUT.TARGET_PTR), ...OP.get(0), ...OP.add32, ...OP.load8u(0), ...OP.set(2),
        ...OP.get(1), ...OP.get(2), ...OP.lt_u32, ...OP.if_(), ...OP.c32(1), ...OP.ret, ...OP.end,
        ...OP.get(1), ...OP.get(2), ...OP.gt_u32, ...OP.if_(), ...OP.c32(0), ...OP.ret, ...OP.end,
        ...OP.get(0), ...OP.c32(1), ...OP.add32, ...OP.set(0),
        ...OP.br(0),
      ...OP.end, ...OP.end,
      ...OP.c32(1),
    ],
  );

  // Func 10: solve_once() -> i32 (Index-Only 13.25 MiB solver + target check!)
  // i64 locals (0..13):
  //   0:k0, 1:k1, 2:k2, 3:k3, 4:kl1, 5:kl2, 6:nonce, 7:acc, 8:r64, 9:w, 10:v0, 11:v1, 12:pb64, 13:qi
  // i32 locals (14..37):
  //   14:idx, 15:b, 16:s, 17:e, 18:m, 19:k, 20:i, 21:j, 22:n1, 23:n2, 24:pass,
  //   25:x0, 26:x1, 27:y0, 28:y1, 29:ptrA, 30:ptrB, 31:dst, 32:rb, 33:ov, 34:u, 35:v, 36:pairA, 37:pairB
  const K0 = 0, K1 = 1, K2 = 2, K3 = 3, KL1 = 4, KL2 = 5, NONCE = 6, ACC = 7, R64 = 8, W = 9, V0 = 10, V1 = 11, PB64 = 12, QI = 13;
  const IDX = 14, B = 15, S = 16, E = 17, M = 18, K = 19, I = 20, J = 21, N1 = 22, N2 = 23, PASS = 24;
  const X0 = 25, X1 = 26, Y0 = 27, Y1 = 28, PTRA = 29, PTRB = 30, DST = 31, RB = 32, OV = 33, U = 34, V = 35, PA = 36, PB = 37;

  const zeroCounterArray = (basePtr) => [
    ...OP.c32(0), ...OP.set(IDX),
    ...OP.block(), ...OP.loop(),
      ...OP.get(IDX), ...OP.c32((N_BUCKETS + 2) * 4), ...OP.ge_u32, ...OP.br_if(1),
      ...OP.c32(basePtr), ...OP.get(IDX), ...OP.add32, ...OP.c64(0n), ...OP.store64(0),
      ...OP.get(IDX), ...OP.c32(8), ...OP.add32, ...OP.set(IDX),
      ...OP.br(0),
    ...OP.end, ...OP.end,
  ];

  const loadBucketRange = (basePtr) => [
    ...OP.get(B), ...OP.eqz32,
    ...OP.if_(I32),
      ...OP.c32(0),
    ...OP.else_,
      ...OP.c32(basePtr), ...OP.get(B), ...OP.c32(1), ...OP.sub32, ...OP.c32(2), ...OP.shl32, ...OP.add32, ...OP.load32(0),
    ...OP.end,
    ...OP.set(S),
    ...OP.c32(basePtr), ...OP.get(B), ...OP.c32(2), ...OP.shl32, ...OP.add32, ...OP.load32(0), ...OP.set(E),
  ];

  const f10 = encodeFunc(
    [[14, I64], [24, I32]],
    [
      // Expand keys
      ...OP.c32(MEM_LAYOUT.SEED_PTR), ...OP.load64(32), ...OP.set(NONCE),
      ...OP.c32(MEM_LAYOUT.SEED_PTR), ...OP.load64(0), ...OP.get(NONCE), ...OP.xor64, ...OP.call(FN_MIX64), ...OP.set(K0),
      ...OP.c32(MEM_LAYOUT.SEED_PTR), ...OP.load64(8), ...OP.get(NONCE), ...OP.c64(17n), ...OP.rotl64, ...OP.xor64, ...OP.get(K0), ...OP.xor64, ...OP.call(FN_MIX64), ...OP.set(K1),
      ...OP.c32(MEM_LAYOUT.SEED_PTR), ...OP.load64(16), ...OP.get(NONCE), ...OP.c64(33n), ...OP.rotl64, ...OP.xor64, ...OP.get(K1), ...OP.xor64, ...OP.call(FN_MIX64), ...OP.set(K2),
      ...OP.c32(MEM_LAYOUT.SEED_PTR), ...OP.load64(24), ...OP.get(NONCE), ...OP.c64(49n), ...OP.rotl64, ...OP.xor64, ...OP.get(K2), ...OP.xor64, ...OP.call(FN_MIX64), ...OP.set(K3),
      ...OP.get(K1), ...OP.c64(DOMAIN_L1), ...OP.xor64, ...OP.set(KL1),
      ...OP.get(K2), ...OP.c64(DOMAIN_L2), ...OP.xor64, ...OP.set(KL2),

      // Precompute 128 KiB L1 table (16,384 slots x 24 mix64 rounds)
      ...OP.c32(0), ...OP.set(IDX),
      ...OP.block(), ...OP.loop(),
        ...OP.get(IDX), ...OP.c32(L1_WORDS), ...OP.ge_u32, ...OP.br_if(1),
        ...OP.get(K0),
        ...OP.get(IDX), ...OP.ext32u, ...OP.c64(C3), ...OP.mul64, ...OP.xor64,
        ...OP.get(K1), ...OP.c64(21n), ...OP.rotl64, ...OP.xor64, ...OP.set(ACC),
        ...OP.c64(0n), ...OP.set(R64),
        ...OP.block(), ...OP.loop(),
          ...OP.get(R64), ...OP.c64(24n), ...OP.eq64, ...OP.br_if(1),
          ...OP.get(ACC), ...OP.get(R64), ...OP.c64(C0), ...OP.mul64, ...OP.xor64, ...OP.call(FN_MIX64), ...OP.set(ACC),
          ...OP.get(R64), ...OP.c64(1n), ...OP.add64, ...OP.set(R64),
          ...OP.br(0),
        ...OP.end, ...OP.end,
        ...OP.c32(MEM_LAYOUT.L1_PTR), ...OP.get(IDX), ...OP.c32(3), ...OP.shl32, ...OP.add32,
        ...OP.get(ACC), ...OP.store64(0),
        ...OP.get(IDX), ...OP.c32(1), ...OP.add32, ...OP.set(IDX),
        ...OP.br(0),
      ...OP.end, ...OP.end,

      // Level 0: bucket each leaf -> park bucket in QUADS_PTR[x], counting-sort indices into IDX0_PTR
      ...zeroCounterArray(MEM_LAYOUT.CA_PTR),
      ...OP.c32(0), ...OP.set(IDX),
      ...OP.block(), ...OP.loop(),
        ...OP.get(IDX), ...OP.c32(N_LEAVES), ...OP.ge_u32, ...OP.br_if(1),
        ...OP.get(K0), ...OP.get(K1), ...OP.get(K2), ...OP.get(K3), ...OP.get(IDX),
        ...OP.call(FN_LEAF), ...OP.c64(0x3ffffn), ...OP.and64, ...OP.tee(PB64),
        ...OP.wrap64, ...OP.set(B),
        ...OP.c32(MEM_LAYOUT.QUADS_PTR), ...OP.get(IDX), ...OP.c32(3), ...OP.shl32, ...OP.add32,
        ...OP.get(PB64), ...OP.store64(0),
        ...OP.c32(MEM_LAYOUT.CA_PTR + 4), ...OP.get(B), ...OP.c32(2), ...OP.shl32, ...OP.add32, ...OP.tee(DST),
        ...OP.get(DST), ...OP.load32(0), ...OP.c32(1), ...OP.add32, ...OP.store32(0),
        ...OP.get(IDX), ...OP.c32(1), ...OP.add32, ...OP.set(IDX),
        ...OP.br(0),
      ...OP.end, ...OP.end,
      ...OP.c32(MEM_LAYOUT.CA_PTR), ...OP.call(FN_STARTS),
      ...OP.c32(0), ...OP.set(IDX),
      ...OP.block(), ...OP.loop(),
        ...OP.get(IDX), ...OP.c32(N_LEAVES), ...OP.ge_u32, ...OP.br_if(1),
        ...OP.c32(MEM_LAYOUT.QUADS_PTR), ...OP.get(IDX), ...OP.c32(3), ...OP.shl32, ...OP.add32,
        ...OP.load64(0), ...OP.wrap64, ...OP.set(B),
        ...OP.c32(MEM_LAYOUT.CA_PTR), ...OP.get(B), ...OP.c32(2), ...OP.shl32, ...OP.add32, ...OP.tee(DST),
        ...OP.load32(0), ...OP.set(K),
        ...OP.get(DST), ...OP.get(K), ...OP.c32(1), ...OP.add32, ...OP.store32(0),
        ...OP.c32(MEM_LAYOUT.IDX0_PTR), ...OP.get(K), ...OP.c32(2), ...OP.shl32, ...OP.add32,
        ...OP.get(IDX), ...OP.store32(0),
        ...OP.get(IDX), ...OP.c32(1), ...OP.add32, ...OP.set(IDX),
        ...OP.br(0),
      ...OP.end, ...OP.end,

      // Level 1: recompute leaves per bucket -> park (x0 | x1<<19 | pb<<38) in QUADS_PTR, scatter to PAIRS_PTR
      ...zeroCounterArray(MEM_LAYOUT.CB_PTR),
      ...OP.c32(0), ...OP.set(N1),
      ...OP.c32(0), ...OP.set(B),
      ...OP.block(), ...OP.loop(),
        ...OP.get(B), ...OP.c32(N_BUCKETS), ...OP.ge_u32, ...OP.br_if(1),
        ...loadBucketRange(MEM_LAYOUT.CA_PTR),
        ...OP.get(E), ...OP.get(S), ...OP.sub32, ...OP.tee(M),
        ...OP.c32(2), ...OP.ge_u32,
        ...OP.if_(),
          ...OP.get(M), ...OP.c32(LOCAL_CAP), ...OP.gt_u32, ...OP.if_(), ...OP.c32(LOCAL_CAP), ...OP.set(M), ...OP.end,
          ...OP.c32(0), ...OP.set(K),
          ...OP.block(), ...OP.loop(),
            ...OP.get(K), ...OP.get(M), ...OP.ge_u32, ...OP.br_if(1),
            ...OP.c32(MEM_LAYOUT.IDX0_PTR), ...OP.get(S), ...OP.get(K), ...OP.add32, ...OP.c32(2), ...OP.shl32, ...OP.add32,
            ...OP.load32(0), ...OP.set(X0),
            ...OP.get(K0), ...OP.get(K1), ...OP.get(K2), ...OP.get(K3), ...OP.get(X0),
            ...OP.call(FN_LEAF), ...OP.set(V0),
            ...OP.c32(MEM_LAYOUT.LOC_PTR), ...OP.get(K), ...OP.c32(24), ...OP.mul32, ...OP.add32, ...OP.tee(DST),
            ...OP.get(V0), ...OP.store64(0),
            ...OP.get(DST), ...OP.gget(0), ...OP.store64(8),
            ...OP.get(DST), ...OP.get(X0), ...OP.store32(16),
            ...OP.get(K), ...OP.c32(1), ...OP.add32, ...OP.set(K),
            ...OP.br(0),
          ...OP.end, ...OP.end,

          ...OP.c32(0), ...OP.set(I),
          ...OP.block(), ...OP.loop(),
            ...OP.get(I), ...OP.c32(1), ...OP.add32, ...OP.get(M), ...OP.ge_u32, ...OP.br_if(1),
            ...OP.c32(MEM_LAYOUT.LOC_PTR), ...OP.get(I), ...OP.c32(24), ...OP.mul32, ...OP.add32, ...OP.tee(PTRA),
            ...OP.load32(16), ...OP.set(X0),
            ...OP.get(I), ...OP.c32(1), ...OP.add32, ...OP.set(J),
            ...OP.block(), ...OP.loop(),
              ...OP.get(J), ...OP.get(M), ...OP.ge_u32, ...OP.br_if(1),
              ...OP.c32(MEM_LAYOUT.LOC_PTR), ...OP.get(J), ...OP.c32(24), ...OP.mul32, ...OP.add32, ...OP.tee(PTRB),
              ...OP.load32(16), ...OP.set(Y0),
              ...OP.get(X0), ...OP.get(Y0), ...OP.lt_u32,
              ...OP.if_(),
                ...OP.get(PTRA), ...OP.load64(0), ...OP.get(PTRA), ...OP.load64(8),
                ...OP.get(PTRB), ...OP.load64(0), ...OP.get(PTRB), ...OP.load64(8),
                ...OP.get(KL1), ...OP.call(FN_MIX128), ...OP.c64(0x3ffffn), ...OP.and64, ...OP.set(PB64),
                ...OP.get(X0), ...OP.ext32u, ...OP.get(Y0), ...OP.ext32u, ...OP.c64(19n), ...OP.shl64, ...OP.or64,
                ...OP.get(PB64), ...OP.c64(38n), ...OP.shl64, ...OP.or64, ...OP.set(W),
              ...OP.else_,
                ...OP.get(PTRB), ...OP.load64(0), ...OP.get(PTRB), ...OP.load64(8),
                ...OP.get(PTRA), ...OP.load64(0), ...OP.get(PTRA), ...OP.load64(8),
                ...OP.get(KL1), ...OP.call(FN_MIX128), ...OP.c64(0x3ffffn), ...OP.and64, ...OP.set(PB64),
                ...OP.get(Y0), ...OP.ext32u, ...OP.get(X0), ...OP.ext32u, ...OP.c64(19n), ...OP.shl64, ...OP.or64,
                ...OP.get(PB64), ...OP.c64(38n), ...OP.shl64, ...OP.or64, ...OP.set(W),
              ...OP.end,
              ...OP.c32(MEM_LAYOUT.QUADS_PTR), ...OP.get(N1), ...OP.c32(3), ...OP.shl32, ...OP.add32,
              ...OP.get(W), ...OP.store64(0),
              ...OP.c32(MEM_LAYOUT.CB_PTR + 4), ...OP.get(PB64), ...OP.wrap64, ...OP.c32(2), ...OP.shl32, ...OP.add32, ...OP.tee(DST),
              ...OP.get(DST), ...OP.load32(0), ...OP.c32(1), ...OP.add32, ...OP.store32(0),
              ...OP.get(N1), ...OP.c32(1), ...OP.add32, ...OP.tee(N1),
              ...OP.c32(MAX_ITEMS), ...OP.ge_u32, ...OP.br_if(6),
              ...OP.get(J), ...OP.c32(1), ...OP.add32, ...OP.set(J),
              ...OP.br(0),
            ...OP.end, ...OP.end,
            ...OP.get(I), ...OP.c32(1), ...OP.add32, ...OP.set(I),
            ...OP.br(0),
          ...OP.end, ...OP.end,
        ...OP.end,
        ...OP.get(B), ...OP.c32(1), ...OP.add32, ...OP.set(B),
        ...OP.br(0),
      ...OP.end, ...OP.end,
      ...OP.get(N1), ...OP.c32(2), ...OP.lt_u32, ...OP.if_(), ...OP.c32(0), ...OP.ret, ...OP.end,
      ...OP.c32(MEM_LAYOUT.CB_PTR), ...OP.call(FN_STARTS),
      ...OP.c32(0), ...OP.set(IDX),
      ...OP.block(), ...OP.loop(),
        ...OP.get(IDX), ...OP.get(N1), ...OP.ge_u32, ...OP.br_if(1),
        ...OP.c32(MEM_LAYOUT.QUADS_PTR), ...OP.get(IDX), ...OP.c32(3), ...OP.shl32, ...OP.add32,
        ...OP.load64(0), ...OP.tee(W),
        ...OP.c64(38n), ...OP.shr_u64, ...OP.wrap64, ...OP.set(RB),
        ...OP.c32(MEM_LAYOUT.CB_PTR), ...OP.get(RB), ...OP.c32(2), ...OP.shl32, ...OP.add32, ...OP.tee(DST),
        ...OP.load32(0), ...OP.set(K),
        ...OP.get(DST), ...OP.get(K), ...OP.c32(1), ...OP.add32, ...OP.store32(0),
        ...OP.c32(MEM_LAYOUT.PAIRS_PTR), ...OP.get(K), ...OP.c32(3), ...OP.shl32, ...OP.add32,
        ...OP.get(W), ...OP.c64(0x7ffffn), ...OP.and64,
        ...OP.get(W), ...OP.c64(19n), ...OP.shr_u64, ...OP.c64(0x7ffffn), ...OP.and64, ...OP.c64(32n), ...OP.shl64,
        ...OP.or64, ...OP.store64(0),
        ...OP.get(IDX), ...OP.c32(1), ...OP.add32, ...OP.set(IDX),
        ...OP.br(0),
      ...OP.end, ...OP.end,

      // Level 2: 2-pass count + scatter recomputing pair values per bucket -> packed quads in QUADS_PTR
      ...OP.c32(0), ...OP.set(PASS),
      ...OP.block(), ...OP.loop(),
        ...OP.get(PASS), ...OP.c32(2), ...OP.ge_u32, ...OP.br_if(1),
        ...OP.get(PASS), ...OP.eqz32,
        ...OP.if_(),
          ...zeroCounterArray(MEM_LAYOUT.CA_PTR),
        ...OP.else_,
          ...OP.c32(MEM_LAYOUT.CA_PTR), ...OP.call(FN_STARTS),
        ...OP.end,
        ...OP.c32(0), ...OP.set(N2),
        ...OP.c32(0), ...OP.set(B),
        ...OP.block(), ...OP.loop(),
          ...OP.get(B), ...OP.c32(N_BUCKETS), ...OP.ge_u32, ...OP.br_if(1),
          ...loadBucketRange(MEM_LAYOUT.CB_PTR),
          ...OP.get(E), ...OP.get(S), ...OP.sub32, ...OP.tee(M),
          ...OP.c32(2), ...OP.ge_u32,
          ...OP.if_(),
            ...OP.get(M), ...OP.c32(LOCAL_CAP), ...OP.gt_u32, ...OP.if_(), ...OP.c32(LOCAL_CAP), ...OP.set(M), ...OP.end,
            ...OP.c32(0), ...OP.set(K),
            ...OP.block(), ...OP.loop(),
              ...OP.get(K), ...OP.get(M), ...OP.ge_u32, ...OP.br_if(1),
              ...OP.c32(MEM_LAYOUT.PAIRS_PTR), ...OP.get(S), ...OP.get(K), ...OP.add32, ...OP.c32(3), ...OP.shl32, ...OP.add32,
              ...OP.load64(0), ...OP.tee(W), ...OP.wrap64, ...OP.set(X0),
              ...OP.get(W), ...OP.c64(32n), ...OP.shr_u64, ...OP.wrap64, ...OP.set(X1),
              ...OP.get(K0), ...OP.get(K1), ...OP.get(K2), ...OP.get(K3), ...OP.get(X0),
              ...OP.call(FN_LEAF), ...OP.set(V0), ...OP.gget(0), ...OP.set(V1),
              ...OP.get(K0), ...OP.get(K1), ...OP.get(K2), ...OP.get(K3), ...OP.get(X1),
              ...OP.call(FN_LEAF), ...OP.set(ACC),
              ...OP.get(V0), ...OP.get(V1), ...OP.get(ACC), ...OP.gget(0), ...OP.get(KL1),
              ...OP.call(FN_MIX128), ...OP.set(V0),
              ...OP.c32(MEM_LAYOUT.PLOC_PTR), ...OP.get(K), ...OP.c32(5), ...OP.shl32, ...OP.add32, ...OP.tee(DST),
              ...OP.get(V0), ...OP.store64(0),
              ...OP.get(DST), ...OP.gget(0), ...OP.store64(8),
              ...OP.get(DST), ...OP.get(S), ...OP.get(K), ...OP.add32, ...OP.store32(16),
              ...OP.get(DST), ...OP.get(X0), ...OP.store32(20),
              ...OP.get(DST), ...OP.get(X1), ...OP.store32(24),
              ...OP.get(K), ...OP.c32(1), ...OP.add32, ...OP.set(K),
              ...OP.br(0),
            ...OP.end, ...OP.end,

            ...OP.c32(0), ...OP.set(I),
            ...OP.block(), ...OP.loop(),
              ...OP.get(I), ...OP.c32(1), ...OP.add32, ...OP.get(M), ...OP.ge_u32, ...OP.br_if(1),
              ...OP.c32(MEM_LAYOUT.PLOC_PTR), ...OP.get(I), ...OP.c32(5), ...OP.shl32, ...OP.add32, ...OP.tee(PTRA),
              ...OP.load32(20), ...OP.set(X0),
              ...OP.get(PTRA), ...OP.load32(24), ...OP.set(X1),
              ...OP.get(I), ...OP.c32(1), ...OP.add32, ...OP.set(J),
              ...OP.block(), ...OP.loop(),
                ...OP.get(J), ...OP.get(M), ...OP.ge_u32, ...OP.br_if(1),
                ...OP.c32(MEM_LAYOUT.PLOC_PTR), ...OP.get(J), ...OP.c32(5), ...OP.shl32, ...OP.add32, ...OP.tee(PTRB),
                ...OP.load32(20), ...OP.set(Y0),
                ...OP.get(PTRB), ...OP.load32(24), ...OP.set(Y1),
                ...OP.get(X0), ...OP.get(Y0), ...OP.ne32,
                ...OP.get(X0), ...OP.get(Y1), ...OP.ne32, ...OP.and32,
                ...OP.get(X1), ...OP.get(Y0), ...OP.ne32, ...OP.and32,
                ...OP.get(X1), ...OP.get(Y1), ...OP.ne32, ...OP.and32,
                ...OP.if_(),
                  ...OP.get(X0), ...OP.get(Y0), ...OP.lt_u32,
                  ...OP.if_(),
                    ...OP.get(PTRA), ...OP.load64(0), ...OP.get(PTRA), ...OP.load64(8),
                    ...OP.get(PTRB), ...OP.load64(0), ...OP.get(PTRB), ...OP.load64(8),
                    ...OP.get(KL2), ...OP.call(FN_MIX128), ...OP.set(W),
                    ...OP.get(PTRA), ...OP.load32(16), ...OP.set(PA),
                    ...OP.get(PTRB), ...OP.load32(16), ...OP.set(PB),
                  ...OP.else_,
                    ...OP.get(PTRB), ...OP.load64(0), ...OP.get(PTRB), ...OP.load64(8),
                    ...OP.get(PTRA), ...OP.load64(0), ...OP.get(PTRA), ...OP.load64(8),
                    ...OP.get(KL2), ...OP.call(FN_MIX128), ...OP.set(W),
                    ...OP.get(PTRB), ...OP.load32(16), ...OP.set(PA),
                    ...OP.get(PTRA), ...OP.load32(16), ...OP.set(PB),
                  ...OP.end,
                  ...OP.get(W), ...OP.wrap64, ...OP.c32(0x3ffff), ...OP.and32, ...OP.set(RB),
                  ...OP.get(PASS), ...OP.eqz32,
                  ...OP.if_(),
                    ...OP.c32(MEM_LAYOUT.CA_PTR + 4), ...OP.get(RB), ...OP.c32(2), ...OP.shl32, ...OP.add32, ...OP.tee(DST),
                    ...OP.get(DST), ...OP.load32(0), ...OP.c32(1), ...OP.add32, ...OP.store32(0),
                  ...OP.else_,
                    ...OP.c32(MEM_LAYOUT.CA_PTR), ...OP.get(RB), ...OP.c32(2), ...OP.shl32, ...OP.add32, ...OP.tee(DST),
                    ...OP.load32(0), ...OP.set(K),
                    ...OP.get(DST), ...OP.get(K), ...OP.c32(1), ...OP.add32, ...OP.store32(0),
                    ...OP.c32(MEM_LAYOUT.QUADS_PTR), ...OP.get(K), ...OP.c32(3), ...OP.shl32, ...OP.add32,
                    ...OP.get(W), ...OP.c64(ROOT_MASK), ...OP.and64, ...OP.c64(18n), ...OP.shr_u64,
                    ...OP.get(PA), ...OP.ext32u, ...OP.c64(18n), ...OP.shl64, ...OP.or64,
                    ...OP.get(PB), ...OP.ext32u, ...OP.c64(38n), ...OP.shl64, ...OP.or64,
                    ...OP.store64(0),
                  ...OP.end,
                  ...OP.get(N2), ...OP.c32(1), ...OP.add32, ...OP.tee(N2),
                  ...OP.c32(MAX_ITEMS), ...OP.ge_u32, ...OP.br_if(7),
                ...OP.end,
                ...OP.get(J), ...OP.c32(1), ...OP.add32, ...OP.set(J),
                ...OP.br(0),
              ...OP.end, ...OP.end,
              ...OP.get(I), ...OP.c32(1), ...OP.add32, ...OP.set(I),
              ...OP.br(0),
            ...OP.end, ...OP.end,
          ...OP.end,
          ...OP.get(B), ...OP.c32(1), ...OP.add32, ...OP.set(B),
          ...OP.br(0),
        ...OP.end, ...OP.end,
        ...OP.get(PASS), ...OP.c32(1), ...OP.add32, ...OP.set(PASS),
        ...OP.br(0),
      ...OP.end, ...OP.end,
      ...OP.get(N2), ...OP.c32(2), ...OP.lt_u32, ...OP.if_(), ...OP.c32(0), ...OP.ret, ...OP.end,

      // Level 3: scan buckets for 36-bit root match + 8 disjoint leaves + Keccak256 target check!
      ...OP.c32(0), ...OP.set(B),
      ...OP.block(), ...OP.loop(),
        ...OP.get(B), ...OP.c32(N_BUCKETS), ...OP.ge_u32, ...OP.br_if(1),
        ...loadBucketRange(MEM_LAYOUT.CA_PTR),
        ...OP.get(E), ...OP.get(S), ...OP.sub32, ...OP.c32(2), ...OP.ge_u32,
        ...OP.if_(),
          ...OP.get(S), ...OP.set(I),
          ...OP.block(), ...OP.loop(),
            ...OP.get(I), ...OP.c32(1), ...OP.add32, ...OP.get(E), ...OP.ge_u32, ...OP.br_if(1),
            ...OP.c32(MEM_LAYOUT.QUADS_PTR), ...OP.get(I), ...OP.c32(3), ...OP.shl32, ...OP.add32,
            ...OP.load64(0), ...OP.set(QI),
            ...OP.get(I), ...OP.c32(1), ...OP.add32, ...OP.set(J),
            ...OP.block(), ...OP.loop(),
              ...OP.get(J), ...OP.get(E), ...OP.ge_u32, ...OP.br_if(1),
              ...OP.c32(MEM_LAYOUT.QUADS_PTR), ...OP.get(J), ...OP.c32(3), ...OP.shl32, ...OP.add32,
              ...OP.load64(0), ...OP.tee(W),
              ...OP.c64(0x3ffffn), ...OP.and64,
              ...OP.get(QI), ...OP.c64(0x3ffffn), ...OP.and64, ...OP.eq64,
              ...OP.if_(),
                // Unpack 4 leaves of QI into LOC_PTR[0..16] and 4 leaves of W into LOC_PTR[16..32]
                ...OP.c32(MEM_LAYOUT.PAIRS_PTR), ...OP.get(QI), ...OP.c64(18n), ...OP.shr_u64, ...OP.wrap64, ...OP.c32(0xfffff), ...OP.and32, ...OP.c32(3), ...OP.shl32, ...OP.add32, ...OP.load64(0), ...OP.set(V0),
                ...OP.c32(MEM_LAYOUT.PAIRS_PTR), ...OP.get(QI), ...OP.c64(38n), ...OP.shr_u64, ...OP.wrap64, ...OP.c32(0xfffff), ...OP.and32, ...OP.c32(3), ...OP.shl32, ...OP.add32, ...OP.load64(0), ...OP.set(V1),
                ...OP.c32(MEM_LAYOUT.LOC_PTR), ...OP.get(V0), ...OP.wrap64, ...OP.store32(0),
                ...OP.c32(MEM_LAYOUT.LOC_PTR), ...OP.get(V0), ...OP.c64(32n), ...OP.shr_u64, ...OP.wrap64, ...OP.store32(4),
                ...OP.c32(MEM_LAYOUT.LOC_PTR), ...OP.get(V1), ...OP.wrap64, ...OP.store32(8),
                ...OP.c32(MEM_LAYOUT.LOC_PTR), ...OP.get(V1), ...OP.c64(32n), ...OP.shr_u64, ...OP.wrap64, ...OP.store32(12),

                ...OP.c32(MEM_LAYOUT.PAIRS_PTR), ...OP.get(W), ...OP.c64(18n), ...OP.shr_u64, ...OP.wrap64, ...OP.c32(0xfffff), ...OP.and32, ...OP.c32(3), ...OP.shl32, ...OP.add32, ...OP.load64(0), ...OP.set(V0),
                ...OP.c32(MEM_LAYOUT.PAIRS_PTR), ...OP.get(W), ...OP.c64(38n), ...OP.shr_u64, ...OP.wrap64, ...OP.c32(0xfffff), ...OP.and32, ...OP.c32(3), ...OP.shl32, ...OP.add32, ...OP.load64(0), ...OP.set(V1),
                ...OP.c32(MEM_LAYOUT.LOC_PTR), ...OP.get(V0), ...OP.wrap64, ...OP.store32(16),
                ...OP.c32(MEM_LAYOUT.LOC_PTR), ...OP.get(V0), ...OP.c64(32n), ...OP.shr_u64, ...OP.wrap64, ...OP.store32(20),
                ...OP.c32(MEM_LAYOUT.LOC_PTR), ...OP.get(V1), ...OP.wrap64, ...OP.store32(24),
                ...OP.c32(MEM_LAYOUT.LOC_PTR), ...OP.get(V1), ...OP.c64(32n), ...OP.shr_u64, ...OP.wrap64, ...OP.store32(28),

                ...OP.c32(0), ...OP.set(OV),
                ...OP.c32(0), ...OP.set(U),
                ...OP.block(), ...OP.loop(),
                  ...OP.get(U), ...OP.c32(16), ...OP.ge_u32, ...OP.br_if(1),
                  ...OP.c32(MEM_LAYOUT.LOC_PTR), ...OP.get(U), ...OP.add32, ...OP.load32(0), ...OP.set(X0),
                  ...OP.c32(16), ...OP.set(V),
                  ...OP.block(), ...OP.loop(),
                    ...OP.get(V), ...OP.c32(32), ...OP.ge_u32, ...OP.br_if(1),
                    ...OP.get(X0), ...OP.c32(MEM_LAYOUT.LOC_PTR), ...OP.get(V), ...OP.add32, ...OP.load32(0), ...OP.eq32,
                    ...OP.if_(), ...OP.c32(1), ...OP.set(OV), ...OP.end,
                    ...OP.get(V), ...OP.c32(4), ...OP.add32, ...OP.set(V),
                    ...OP.br(0),
                  ...OP.end, ...OP.end,
                  ...OP.get(U), ...OP.c32(4), ...OP.add32, ...OP.set(U),
                  ...OP.br(0),
                ...OP.end, ...OP.end,

                ...OP.get(OV), ...OP.eqz32,
                ...OP.if_(),
                  ...OP.c32(MEM_LAYOUT.LOC_PTR), ...OP.load32(0),
                  ...OP.c32(MEM_LAYOUT.LOC_PTR), ...OP.load32(16), ...OP.lt_u32,
                  ...OP.if_(),
                    ...OP.c32(MEM_LAYOUT.LEAVES_PTR), ...OP.c32(MEM_LAYOUT.LOC_PTR), ...OP.load64(0), ...OP.store64(0),
                    ...OP.c32(MEM_LAYOUT.LEAVES_PTR), ...OP.c32(MEM_LAYOUT.LOC_PTR), ...OP.load64(8), ...OP.store64(8),
                    ...OP.c32(MEM_LAYOUT.LEAVES_PTR), ...OP.c32(MEM_LAYOUT.LOC_PTR), ...OP.load64(16), ...OP.store64(16),
                    ...OP.c32(MEM_LAYOUT.LEAVES_PTR), ...OP.c32(MEM_LAYOUT.LOC_PTR), ...OP.load64(24), ...OP.store64(24),
                  ...OP.else_,
                    ...OP.c32(MEM_LAYOUT.LEAVES_PTR), ...OP.c32(MEM_LAYOUT.LOC_PTR), ...OP.load64(16), ...OP.store64(0),
                    ...OP.c32(MEM_LAYOUT.LEAVES_PTR), ...OP.c32(MEM_LAYOUT.LOC_PTR), ...OP.load64(24), ...OP.store64(8),
                    ...OP.c32(MEM_LAYOUT.LEAVES_PTR), ...OP.c32(MEM_LAYOUT.LOC_PTR), ...OP.load64(0), ...OP.store64(16),
                    ...OP.c32(MEM_LAYOUT.LEAVES_PTR), ...OP.c32(MEM_LAYOUT.LOC_PTR), ...OP.load64(8), ...OP.store64(24),
                  ...OP.end,
                  // Pack 27-byte proof, compute Keccak256(headerHash32 || proof27), and return 1 if <= targetBe32!
                  ...OP.call(FN_PACK_CHECK),
                  ...OP.if_(), ...OP.c32(1), ...OP.ret, ...OP.end,
                ...OP.end,
              ...OP.end,
              ...OP.get(J), ...OP.c32(1), ...OP.add32, ...OP.set(J),
              ...OP.br(0),
            ...OP.end, ...OP.end,
            ...OP.get(I), ...OP.c32(1), ...OP.add32, ...OP.set(I),
            ...OP.br(0),
          ...OP.end, ...OP.end,
        ...OP.end,
        ...OP.get(B), ...OP.c32(1), ...OP.add32, ...OP.set(B),
        ...OP.br(0),
      ...OP.end, ...OP.end,
      ...OP.c32(0),
    ],
  );

  const codeSec = section(10, [...uleb(11), ...f0, ...f1, ...f2, ...f3, ...f4, ...f5, ...f6, ...f7, ...f8, ...f9, ...f10]);
  const constData = buildKeccakConstBytes();
  const dataSec = section(11, [
    0x01,
    0x00,
    ...OP.c32(MEM_LAYOUT.KRC_PTR),
    ...OP.end,
    ...uleb(constData.length),
    ...constData,
  ]);

  return new Uint8Array([
    0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
    ...typeSec, ...funcSec, ...memSec, ...globSec, ...expSec, ...codeSec, ...dataSec,
  ]);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const outDir = path.join(here, "..", "dist");
  mkdirSync(outDir, { recursive: true });
  const bytes = compileArxTreeWasm();
  const outPath = path.join(outDir, "arxtree.wasm");
  writeFileSync(outPath, bytes);
  console.log(`Compiled upgraded arxtree.wasm: ${bytes.byteLength} bytes`);
}
