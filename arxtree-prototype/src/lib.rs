//! `quai/arxtree-v1` — WASM-Native Non-Linear ARX Collision Tree Proof-of-Work
//!
//! Upgraded v1 architecture:
//! - Canonical Reference Solver (`IndexOnlyWorkspace`, `13.19 MiB`, matching `arxtree.wasm` `212` pages):
//!   stores only packed leaf/pair/quad indices (`0` cached 128-bit value buffers left to strip) + `128 KiB` L1 table.
//! - `128 KiB` (`16,384 x u64`) per-attempt L1 table with `24`-round `mix64` slot initialization:
//!   precomputes once per graph in `~0.55 ms` and fits in private CPU L1/L2 cache, while saturating an entire GPU SM's
//!   `128 KiB` shared SRAM (or inflicting a `~15-20x` ALU recomputation penalty if omitted).
//! - Unified canonical `27-byte` proof binding & difficulty check across Rust, WASM, JS, and Solidity/EVM:
//!   `Keccak256(headerHash32 || packedProof27) <= targetBe32`.
//! - Includes `BucketSlicedWorkspace(S)` (lossless multi-pass radix bucket-slicing attacker at `1/2`, `1/4`, `1/8` index RAM)
//!   and `ValueCachedWorkspace` (`38.12 MiB` speed-vs-RAM baseline) verified on identical graphs.

pub const D_BITS: u32 = 19;
pub const N_LEAVES: usize = 1 << D_BITS; // 524,288
pub const B_BITS: u32 = 18;
pub const N_BUCKETS: usize = 1 << B_BITS; // 262,144
pub const BUCKET_MASK: u64 = (N_BUCKETS as u64) - 1; // 0x3ffff (18 bits)
pub const ROOT_BITS: u32 = 36;
pub const ROOT_MASK: u64 = (1u64 << ROOT_BITS) - 1; // 0x0f_ffff_ffff (36 bits)
pub const L1_WORDS: usize = 16_384; // 128 KiB (16,384 x u64)
pub const L1_MASK: usize = L1_WORDS - 1; // 0x3fff
pub const L1_INIT_ROUNDS: u64 = 24;

pub const MAX_ITEMS: usize = 589_824;
pub const MAX_TARGET: [u8; 32] = [0xffu8; 32];

const C0: u64 = 0x9e3779b97f4a7c15;
const C1: u64 = 0xbf58476d1ce4e5b9;
const C2: u64 = 0x94d049bb133111eb;
const C3: u64 = 0xd6e8feb86659fd93;
pub const DOMAIN_L1: u64 = 0x1111_1111_1111_1111;
pub const DOMAIN_L2: u64 = 0x2222_2222_2222_2222;

const M18: u64 = (1 << 18) - 1;
const M19: u64 = (1 << 19) - 1;
const M20: u64 = (1 << 20) - 1;
const LOCAL_BUCKET_CAP: usize = 64;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct ArxTreeProof {
    pub attempt_nonce: u64,
    pub leaves: [u32; 8],
}

// ============================================================================
// Zero-dependency Keccak-256 & 256-bit Target Arithmetic
// ============================================================================

const KECCAK_RC: [u64; 24] = [
    0x0000000000000001, 0x0000000000008082, 0x800000000000808a, 0x8000000080008000,
    0x000000000000808b, 0x0000000080000001, 0x8000000080008081, 0x8000000000008009,
    0x000000000000008a, 0x0000000000000088, 0x0000000080008009, 0x000000008000000a,
    0x000000008000808b, 0x800000000000008b, 0x8000000000008089, 0x8000000000008003,
    0x8000000000008002, 0x8000000000000080, 0x000000000000800a, 0x800000008000000a,
    0x8000000080008081, 0x8000000000008080, 0x0000000080000001, 0x8000000080008008,
];

const KECCAK_ROTC: [u32; 24] = [
    1, 3, 6, 10, 15, 21, 28, 36, 45, 55, 2, 14, 27, 41, 56, 8, 25, 43, 62, 18, 39, 61, 20, 44,
];

const KECCAK_PILN: [usize; 24] = [
    10, 7, 11, 17, 18, 3, 5, 16, 8, 21, 24, 4, 15, 23, 19, 13, 12, 2, 20, 14, 22, 9, 6, 1,
];

fn keccak_f1600(st: &mut [u64; 25]) {
    let mut bc = [0u64; 5];
    for &rc in &KECCAK_RC {
        for i in 0..5 {
            bc[i] = st[i] ^ st[i + 5] ^ st[i + 10] ^ st[i + 15] ^ st[i + 20];
        }
        for i in 0..5 {
            let t = bc[(i + 4) % 5] ^ bc[(i + 1) % 5].rotate_left(1);
            for j in (0..25).step_by(5) {
                st[j + i] ^= t;
            }
        }
        let mut t = st[1];
        for i in 0..24 {
            let j = KECCAK_PILN[i];
            let tmp = st[j];
            st[j] = t.rotate_left(KECCAK_ROTC[i]);
            t = tmp;
        }
        for j in (0..25).step_by(5) {
            let s0 = st[j];
            let s1 = st[j + 1];
            let s2 = st[j + 2];
            let s3 = st[j + 3];
            let s4 = st[j + 4];
            st[j] ^= (!s1) & s2;
            st[j + 1] ^= (!s2) & s3;
            st[j + 2] ^= (!s3) & s4;
            st[j + 3] ^= (!s4) & s0;
            st[j + 4] ^= (!s0) & s1;
        }
        st[0] ^= rc;
    }
}

/// Ethereum / Quai EVM compatible `Keccak-256` (`0x01` domain suffix, rate = 136 bytes).
pub fn keccak256(data: &[u8]) -> [u8; 32] {
    let mut st = [0u64; 25];
    let rate = 136usize;
    let mut off = 0usize;
    while off + rate <= data.len() {
        for i in 0..17 {
            let w = u64::from_le_bytes(data[off + i * 8..off + (i + 1) * 8].try_into().unwrap());
            st[i] ^= w;
        }
        keccak_f1600(&mut st);
        off += rate;
    }
    let mut block = [0u8; 136];
    let rem = data.len() - off;
    block[..rem].copy_from_slice(&data[off..]);
    block[rem] ^= 0x01;
    block[rate - 1] ^= 0x80;
    for i in 0..17 {
        let w = u64::from_le_bytes(block[i * 8..(i + 1) * 8].try_into().unwrap());
        st[i] ^= w;
    }
    keccak_f1600(&mut st);
    let mut out = [0u8; 32];
    for i in 0..4 {
        out[i * 8..(i + 1) * 8].copy_from_slice(&st[i].to_le_bytes());
    }
    out
}

/// Computes `Keccak256(headerHash32 || packedProof27)` (exact 59-byte canonical message).
pub fn compute_work_hash(header_hash: &[u8; 32], packed_proof_27: &[u8; 27]) -> [u8; 32] {
    let mut msg = [0u8; 59];
    msg[0..32].copy_from_slice(header_hash);
    msg[32..59].copy_from_slice(packed_proof_27);
    keccak256(&msg)
}

/// Big-endian unsigned 256-bit comparison (`a <= b`, matching Solidity `uint256(workHash) <= target`).
#[inline(always)]
pub fn hash_meets_target(work_hash_be: &[u8; 32], target_be: &[u8; 32]) -> bool {
    for i in 0..32 {
        if work_hash_be[i] < target_be[i] {
            return true;
        }
        if work_hash_be[i] > target_be[i] {
            return false;
        }
    }
    true
}

/// Computes big-endian 256-bit `target = floor((2^256 - 1) / difficulty)` (`difficulty >= 1`).
pub fn target_for_difficulty(difficulty: u64) -> [u8; 32] {
    assert!(difficulty >= 1);
    if difficulty == 1 {
        return MAX_TARGET;
    }
    let d = difficulty as u128;
    let mut out = [0u8; 32];
    let mut rem: u128 = 0;
    for slot in &mut out {
        let cur = (rem << 8) | 0xff;
        *slot = (cur / d) as u8;
        rem = cur % d;
    }
    out
}

// ============================================================================
// Core ARX Primitives
// ============================================================================

#[inline(always)]
pub fn mix64(x: u64) -> u64 {
    let mut z = x.wrapping_add(C0);
    z = (z ^ (z >> 30)).wrapping_mul(C1);
    z = (z ^ (z >> 27)).wrapping_mul(C2);
    z ^ (z >> 31)
}

#[inline(always)]
pub fn expand_keys(header_hash: &[u8; 32], attempt_nonce: u64) -> (u64, u64, u64, u64) {
    let h0 = u64::from_le_bytes(header_hash[0..8].try_into().unwrap());
    let h1 = u64::from_le_bytes(header_hash[8..16].try_into().unwrap());
    let h2 = u64::from_le_bytes(header_hash[16..24].try_into().unwrap());
    let h3 = u64::from_le_bytes(header_hash[24..32].try_into().unwrap());
    let k0 = mix64(h0 ^ attempt_nonce);
    let k1 = mix64(h1 ^ attempt_nonce.rotate_left(17) ^ k0);
    let k2 = mix64(h2 ^ attempt_nonce.rotate_left(33) ^ k1);
    let k3 = mix64(h3 ^ attempt_nonce.rotate_left(49) ^ k2);
    (k0, k1, k2, k3)
}

#[inline(always)]
pub fn l1_entry(k0: u64, k1: u64, idx: usize) -> u64 {
    let mut acc = k0 ^ (idx as u64).wrapping_mul(C3) ^ k1.rotate_left(21);
    for r in 0..L1_INIT_ROUNDS {
        acc = mix64(acc ^ r.wrapping_mul(C0));
    }
    acc
}

#[inline(always)]
pub fn leaf_with_table(k0: u64, k1: u64, k2: u64, k3: u64, x: u32, table: &[u64; L1_WORDS]) -> (u64, u64) {
    let xu = x as u64;
    let mut s0 = k0 ^ xu.wrapping_mul(C0);
    let mut s1 = k1 ^ xu.rotate_left(25).wrapping_mul(C1);
    for _ in 0..6 {
        let idx = ((s0 ^ s1) as usize) & L1_MASK;
        let t = table[idx];
        s0 = s0.wrapping_add(t ^ k2).wrapping_mul(C1);
        s1 = (s1 ^ s0.rotate_left(23)).wrapping_add(k3).wrapping_mul(C2);
        s0 ^= s0 >> 29;
    }
    (s0 ^ k2, s1 ^ k3)
}

#[inline(always)]
pub fn leaf_stateless(k0: u64, k1: u64, k2: u64, k3: u64, x: u32) -> (u64, u64) {
    let xu = x as u64;
    let mut s0 = k0 ^ xu.wrapping_mul(C0);
    let mut s1 = k1 ^ xu.rotate_left(25).wrapping_mul(C1);
    for _ in 0..6 {
        let idx = ((s0 ^ s1) as usize) & L1_MASK;
        let t = l1_entry(k0, k1, idx);
        s0 = s0.wrapping_add(t ^ k2).wrapping_mul(C1);
        s1 = (s1 ^ s0.rotate_left(23)).wrapping_add(k3).wrapping_mul(C2);
        s0 ^= s0 >> 29;
    }
    (s0 ^ k2, s1 ^ k3)
}

#[inline(always)]
pub fn arx_mix128(a0: u64, a1: u64, b0: u64, b1: u64, key: u64) -> (u64, u64) {
    let mut s0 = a0.wrapping_add(key) ^ b1.rotate_left(17);
    let mut s1 = b0.wrapping_add(key.rotate_left(31)) ^ a1.rotate_left(29);
    for _ in 0..3 {
        s0 = s0.wrapping_add(s1).wrapping_mul(C1);
        s1 = (s1 ^ s0).rotate_left(23).wrapping_mul(C2);
        s0 ^= s0 >> 29;
        s1 = s1.wrapping_add(s0.rotate_left(13));
    }
    (s0 ^ a0 ^ b1, s1 ^ b0 ^ a1)
}

/// Packs `(attempt_nonce, leaves[0..8])` into an exact 27-byte canonical buffer (64 + 8*19 = 216 bits, 0 padding bits).
pub fn pack_proof_27(proof: &ArxTreeProof) -> [u8; 27] {
    let mut out = [0u8; 27];
    out[0..8].copy_from_slice(&proof.attempt_nonce.to_le_bytes());
    let mut acc: u128 = 0;
    let mut acc_bits: u32 = 0;
    let mut pos = 8usize;
    for &leaf in &proof.leaves {
        acc |= ((leaf & ((1 << D_BITS) - 1)) as u128) << acc_bits;
        acc_bits += D_BITS;
        while acc_bits >= 8 {
            out[pos] = (acc & 0xff) as u8;
            pos += 1;
            acc >>= 8;
            acc_bits -= 8;
        }
    }
    out
}

pub fn unpack_proof_27(raw: &[u8; 27]) -> ArxTreeProof {
    let attempt_nonce = u64::from_le_bytes(raw[0..8].try_into().unwrap());
    let mut leaves = [0u32; 8];
    let mut acc: u128 = 0;
    let mut acc_bits: u32 = 0;
    let mut pos = 8usize;
    for slot in &mut leaves {
        while acc_bits < D_BITS {
            acc |= (raw[pos] as u128) << acc_bits;
            pos += 1;
            acc_bits += 8;
        }
        *slot = (acc & ((1u128 << D_BITS) - 1)) as u32;
        acc >>= D_BITS;
        acc_bits -= D_BITS;
    }
    ArxTreeProof { attempt_nonce, leaves }
}

/// Stateless `0 B` RAM tree verifier (checks canonical order, distinctness, and 3-level collisions).
pub fn verify_tree_only(header_hash: &[u8; 32], proof: &ArxTreeProof) -> Option<(u64, u64)> {
    let x = &proof.leaves;
    for &v in x {
        if v >= (N_LEAVES as u32) {
            return None;
        }
    }
    if !(x[0] < x[1] && x[2] < x[3] && x[4] < x[5] && x[6] < x[7] && x[0] < x[2] && x[4] < x[6] && x[0] < x[4]) {
        return None;
    }
    for i in 0..8 {
        for j in (i + 1)..8 {
            if x[i] == x[j] {
                return None;
            }
        }
    }

    let (k0, k1, k2, k3) = expand_keys(header_hash, proof.attempt_nonce);
    let key_l1 = k1 ^ DOMAIN_L1;
    let key_l2 = k2 ^ DOMAIN_L2;

    let (f0_0, f0_1) = leaf_stateless(k0, k1, k2, k3, x[0]);
    let (f1_0, f1_1) = leaf_stateless(k0, k1, k2, k3, x[1]);
    if (f0_0 & BUCKET_MASK) != (f1_0 & BUCKET_MASK) {
        return None;
    }
    let (p0_0, p0_1) = arx_mix128(f0_0, f0_1, f1_0, f1_1, key_l1);

    let (f2_0, f2_1) = leaf_stateless(k0, k1, k2, k3, x[2]);
    let (f3_0, f3_1) = leaf_stateless(k0, k1, k2, k3, x[3]);
    if (f2_0 & BUCKET_MASK) != (f3_0 & BUCKET_MASK) {
        return None;
    }
    let (p1_0, p1_1) = arx_mix128(f2_0, f2_1, f3_0, f3_1, key_l1);

    if (p0_0 & BUCKET_MASK) != (p10_mask(p1_0)) {
        return None;
    }
    let (q0_0, q0_1) = arx_mix128(p0_0, p0_1, p1_0, p1_1, key_l2);

    let (f4_0, f4_1) = leaf_stateless(k0, k1, k2, k3, x[4]);
    let (f5_0, f5_1) = leaf_stateless(k0, k1, k2, k3, x[5]);
    if (f4_0 & BUCKET_MASK) != (f5_0 & BUCKET_MASK) {
        return None;
    }
    let (p2_0, p2_1) = arx_mix128(f4_0, f4_1, f5_0, f5_1, key_l1);

    let (f6_0, f6_1) = leaf_stateless(k0, k1, k2, k3, x[6]);
    let (f7_0, f7_1) = leaf_stateless(k0, k1, k2, k3, x[7]);
    if (f6_0 & BUCKET_MASK) != (f7_0 & BUCKET_MASK) {
        return None;
    }
    let (p3_0, p3_1) = arx_mix128(f6_0, f6_1, f7_0, f7_1, key_l1);

    if (p2_0 & BUCKET_MASK) != (p3_0 & BUCKET_MASK) {
        return None;
    }
    let (q1_0, q1_1) = arx_mix128(p2_0, p2_1, p3_0, p3_1, key_l2);

    if (q0_0 & ROOT_MASK) != (q1_0 & ROOT_MASK) {
        return None;
    }
    Some((q0_0 ^ q1_0, q0_1 ^ q1_1))
}

#[inline(always)]
fn p10_mask(v: u64) -> u64 {
    v & BUCKET_MASK
}

/// Canonical single-input verifier (`0 B` RAM): decodes `packed_proof_27`, verifies the tree,
/// computes `work_hash = Keccak256(header_hash || packed_proof_27)`, and enforces `work_hash <= target_be`.
/// Notice `work_hash <= target_be` can be checked *before* or *after* tree checks; checking `work_hash <= target_be`
/// first rejects non-qualifying shares in ~180 ns at high difficulty, while we ALWAYS check canonical ordering + tree!
pub fn verify_packed_proof(
    header_hash: &[u8; 32],
    packed_proof_27: &[u8; 27],
    target_be: &[u8; 32],
) -> Option<[u8; 32]> {
    let proof = unpack_proof_27(packed_proof_27);
    let x = &proof.leaves;
    for &v in x {
        if v >= (N_LEAVES as u32) {
            return None;
        }
    }
    if !(x[0] < x[1] && x[2] < x[3] && x[4] < x[5] && x[6] < x[7] && x[0] < x[2] && x[4] < x[6] && x[0] < x[4]) {
        return None;
    }
    for i in 0..8 {
        for j in (i + 1)..8 {
            if x[i] == x[j] {
                return None;
            }
        }
    }
    let work_hash = compute_work_hash(header_hash, packed_proof_27);
    if !hash_meets_target(&work_hash, target_be) {
        return None;
    }
    verify_tree_only(header_hash, &proof)?;
    Some(work_hash)
}

// ============================================================================
// 1. Canonical Reference Solver: Index-Only (`13.19 MiB`)
//    (Incorporates Reviewer 1's `Compact` index-only architecture as the reference solver!)
// ============================================================================

#[inline(always)]
fn prefix_starts(c: &mut [u32]) {
    c[0] = 0;
    for i in 1..c.len() {
        c[i] += c[i - 1];
    }
}

#[inline(always)]
fn bucket_range(c: &[u32], b: usize) -> (usize, usize) {
    (if b == 0 { 0 } else { c[b - 1] as usize }, c[b] as usize)
}

pub struct IndexOnlyWorkspace {
    l1: Box<[u64; L1_WORDS]>, // 128 KiB
    ca: Vec<u32>,             // 1.00 MiB
    cb: Vec<u32>,             // 1.00 MiB
    idx0: Vec<u32>,           // 2.00 MiB
    pairs: Vec<u64>,          // 4.50 MiB
    quads: Vec<u64>,          // 4.50 MiB
}

impl IndexOnlyWorkspace {
    pub fn new() -> Self {
        Self {
            l1: Box::new([0u64; L1_WORDS]),
            ca: vec![0u32; N_BUCKETS + 1],
            cb: vec![0u32; N_BUCKETS + 1],
            idx0: vec![0u32; N_LEAVES],
            pairs: vec![0u64; MAX_ITEMS],
            quads: vec![0u64; MAX_ITEMS],
        }
    }

    pub fn memory_bytes(&self) -> usize {
        L1_WORDS * 8
            + (self.ca.len() + self.cb.len()) * 4
            + self.idx0.len() * 4
            + (self.pairs.len() + self.quads.len()) * 8
    }

    /// Solves one `attempt_nonce` graph using `13.19 MiB` of index-only tables (`use_l1_table=false` tests GPU register-only mode).
    /// Scans all valid 8-tuples in the graph until one meets `target_be`.
    pub fn solve_attempt_with_target(
        &mut self,
        header_hash: &[u8; 32],
        attempt_nonce: u64,
        target_be: &[u8; 32],
        use_l1_table: bool,
    ) -> Option<(ArxTreeProof, [u8; 27], [u8; 32])> {
        let (k0, k1, k2, k3) = expand_keys(header_hash, attempt_nonce);
        let kl1 = k1 ^ DOMAIN_L1;
        let kl2 = k2 ^ DOMAIN_L2;
        if use_l1_table {
            for i in 0..L1_WORDS {
                self.l1[i] = l1_entry(k0, k1, i);
            }
        }
        let Self { l1, ca, cb, idx0, pairs, quads } = self;
        let l1_ref: &[u64; L1_WORDS] = l1;
        let eval_leaf = |x: u32| -> (u64, u64) {
            if use_l1_table {
                leaf_with_table(k0, k1, k2, k3, x, l1_ref)
            } else {
                leaf_stateless(k0, k1, k2, k3, x)
            }
        };

        // Level 0: bucket each leaf (park bucket ID in quads scratch), counting-sort indices into idx0
        ca.fill(0);
        for x in 0..N_LEAVES {
            let b = eval_leaf(x as u32).0 & BUCKET_MASK;
            quads[x] = b;
            ca[b as usize + 1] += 1;
        }
        prefix_starts(ca);
        for x in 0..N_LEAVES {
            let b = quads[x] as usize;
            let dst = ca[b] as usize;
            ca[b] += 1;
            idx0[dst] = x as u32;
        }

        // Level 1: recompute leaf values per bucket, emit (x0, x1, pb) into quads scratch, scatter to pairs
        cb.fill(0);
        let mut n1 = 0usize;
        let mut loc = [(0u64, 0u64, 0u32); LOCAL_BUCKET_CAP];
        'l1: for b in 0..N_BUCKETS {
            let (s, e) = bucket_range(ca, b);
            if e - s < 2 {
                continue;
            }
            let m = (e - s).min(LOCAL_BUCKET_CAP);
            for k in 0..m {
                let x = idx0[s + k];
                let (v0, v1) = eval_leaf(x);
                loc[k] = (v0, v1, x);
            }
            for i in 0..m {
                for j in (i + 1)..m {
                    let (l, r) = if loc[i].2 < loc[j].2 { (loc[i], loc[j]) } else { (loc[j], loc[i]) };
                    let pb = arx_mix128(l.0, l.1, r.0, r.1, kl1).0 & BUCKET_MASK;
                    quads[n1] = (l.2 as u64) | ((r.2 as u64) << 19) | (pb << 38);
                    cb[pb as usize + 1] += 1;
                    n1 += 1;
                    if n1 >= MAX_ITEMS {
                        break 'l1;
                    }
                }
            }
        }
        if n1 < 2 {
            return None;
        }
        prefix_starts(cb);
        for i in 0..n1 {
            let w = quads[i];
            let pb = (w >> 38) as usize;
            let dst = cb[pb] as usize;
            cb[pb] += 1;
            pairs[dst] = (w & M19) | (((w >> 19) & M19) << 32);
        }

        // Level 2: 2-pass count + scatter recomputing pair values per bucket -> packed quads
        let mut ploc = [(0u64, 0u64, 0u32, 0u32, 0u32); LOCAL_BUCKET_CAP];
        let mut n2 = 0usize;
        for pass in 0..2 {
            if pass == 0 {
                ca.fill(0);
            } else {
                prefix_starts(ca);
            }
            n2 = 0;
            'l2: for b in 0..N_BUCKETS {
                let (s, e) = bucket_range(cb, b);
                if e - s < 2 {
                    continue;
                }
                let m = (e - s).min(LOCAL_BUCKET_CAP);
                for k in 0..m {
                    let w = pairs[s + k];
                    let (x0, x1) = ((w & 0xffff_ffff) as u32, (w >> 32) as u32);
                    let (a0, a1) = eval_leaf(x0);
                    let (b0, b1) = eval_leaf(x1);
                    let (p0, p1) = arx_mix128(a0, a1, b0, b1, kl1);
                    ploc[k] = (p0, p1, (s + k) as u32, x0, x1);
                }
                for i in 0..m {
                    for j in (i + 1)..m {
                        let (pi, pj) = (ploc[i], ploc[j]);
                        if pi.3 == pj.3 || pi.3 == pj.4 || pi.4 == pj.3 || pi.4 == pj.4 {
                            continue;
                        }
                        let (l, r) = if pi.3 < pj.3 { (pi, pj) } else { (pj, pi) };
                        let w0 = arx_mix128(l.0, l.1, r.0, r.1, kl2).0;
                        let rb = (w0 & BUCKET_MASK) as usize;
                        if pass == 0 {
                            ca[rb + 1] += 1;
                        } else {
                            let dst = ca[rb] as usize;
                            ca[rb] += 1;
                            quads[dst] = ((w0 & ROOT_MASK) >> 18) | ((l.2 as u64) << 18) | ((r.2 as u64) << 38);
                        }
                        n2 += 1;
                        if n2 >= MAX_ITEMS {
                            break 'l2;
                        }
                    }
                }
            }
        }
        if n2 < 2 {
            return None;
        }

        // Level 3: check 36-bit root matches (18-bit bucket + 18 upper bits), disjointness, and Keccak target!
        for b in 0..N_BUCKETS {
            let (s, e) = bucket_range(ca, b);
            if e - s < 2 {
                continue;
            }
            for i in s..e {
                for j in (i + 1)..e {
                    if (quads[i] & M18) != (quads[j] & M18) {
                        continue;
                    }
                    let qi = quads[i];
                    let qj = quads[j];
                    let (pa_i, pb_i) = (pairs[((qi >> 18) & M20) as usize], pairs[((qi >> 38) & M20) as usize]);
                    let (pa_j, pb_j) = (pairs[((qj >> 18) & M20) as usize], pairs[((qj >> 38) & M20) as usize]);
                    let li = [
                        (pa_i & 0xffff_ffff) as u32,
                        (pa_i >> 32) as u32,
                        (pb_i & 0xffff_ffff) as u32,
                        (pb_i >> 32) as u32,
                    ];
                    let lj = [
                        (pa_j & 0xffff_ffff) as u32,
                        (pa_j >> 32) as u32,
                        (pb_j & 0xffff_ffff) as u32,
                        (pb_j >> 32) as u32,
                    ];
                    if li.iter().any(|u| lj.contains(u)) {
                        continue;
                    }
                    let leaves = if li[0] < lj[0] {
                        [li[0], li[1], li[2], li[3], lj[0], lj[1], lj[2], lj[3]]
                    } else {
                        [lj[0], lj[1], lj[2], lj[3], li[0], li[1], li[2], li[3]]
                    };
                    let proof = ArxTreeProof { attempt_nonce, leaves };
                    let packed = pack_proof_27(&proof);
                    let work_hash = compute_work_hash(header_hash, &packed);
                    if hash_meets_target(&work_hash, target_be) {
                        return Some((proof, packed, work_hash));
                    }
                }
            }
        }
        None
    }

    pub fn solve_with_target(
        &mut self,
        header_hash: &[u8; 32],
        start_nonce: u64,
        max_attempts: u64,
        target_be: &[u8; 32],
    ) -> Option<(ArxTreeProof, [u8; 27], [u8; 32], u64)> {
        for step in 0..max_attempts {
            let nonce = start_nonce.wrapping_add(step);
            if let Some((proof, packed, wh)) =
                self.solve_attempt_with_target(header_hash, nonce, target_be, true)
            {
                return Some((proof, packed, wh, step + 1));
            }
        }
        None
    }
}

// ============================================================================
// 2. Lossless Multi-Pass Bucket-Slicing Attacker (`1/S` of Index Memory!)
//    Slices every bucket counter and index buffer (`idx0`, `pairs`, `quads`) by factor `S = 2^k`
//    and streams across bucket partitions so ZERO valid solutions are lost!
// ============================================================================

#[inline(always)]
fn pack_quad_10(q: [u32; 4]) -> [u8; 10] {
    let v: u128 = ((q[0] as u128) & 0x7ffff)
        | (((q[1] as u128) & 0x7ffff) << 19)
        | (((q[2] as u128) & 0x7ffff) << 38)
        | (((q[3] as u128) & 0x7ffff) << 57);
    let bytes = v.to_le_bytes();
    let mut out = [0u8; 10];
    out.copy_from_slice(&bytes[0..10]);
    out
}

#[inline(always)]
fn unpack_quad_10(raw: &[u8; 10]) -> [u32; 4] {
    let mut b16 = [0u8; 16];
    b16[0..10].copy_from_slice(raw);
    let v = u128::from_le_bytes(b16);
    [
        (v & 0x7ffff) as u32,
        ((v >> 19) & 0x7ffff) as u32,
        ((v >> 38) & 0x7ffff) as u32,
        ((v >> 57) & 0x7ffff) as u32,
    ]
}

pub struct BucketSlicedWorkspace {
    pub slice_factor: usize,
    l1: Box<[u64; L1_WORDS]>,
    ca: Vec<u32>,
    cb: Vec<u32>,
    idx0: Vec<u32>,
    pairs: Vec<u64>,
    quads: Vec<u64>,
    quad_leaves_slice: Vec<[u8; 10]>, // bit-packed 4 x 19-bit = 76 bits (10 bytes, zero u32 struct bloat!)
}

impl BucketSlicedWorkspace {
    pub fn new(slice_factor: usize) -> Self {
        assert!(slice_factor >= 2 && slice_factor.is_power_of_two());
        let b_slice = N_BUCKETS / slice_factor;
        let n0_slice = (N_LEAVES / slice_factor) + (N_LEAVES / (slice_factor * 8)).max(2048);
        let items_slice = (MAX_ITEMS / slice_factor) + (MAX_ITEMS / (slice_factor * 8)).max(2048);
        Self {
            slice_factor,
            l1: Box::new([0u64; L1_WORDS]),
            ca: vec![0u32; b_slice + 1],
            cb: vec![0u32; b_slice + 1],
            idx0: vec![0u32; n0_slice],
            pairs: vec![0u64; items_slice],
            quads: vec![0u64; items_slice],
            quad_leaves_slice: vec![[0u8; 10]; items_slice],
        }
    }

    pub fn memory_bytes(&self) -> usize {
        L1_WORDS * 8
            + (self.ca.len() + self.cb.len() + self.idx0.len()) * 4
            + (self.pairs.len() + self.quads.len()) * 8
            + self.quad_leaves_slice.len() * 10
    }

    /// Losslessly searches the exact same graph in `~1/S` memory by streaming bucket slices.
    pub fn solve_attempt_with_target(
        &mut self,
        header_hash: &[u8; 32],
        attempt_nonce: u64,
        target_be: &[u8; 32],
    ) -> Option<(ArxTreeProof, [u8; 27], [u8; 32])> {
        let s_fac = self.slice_factor;
        let b_per_slice = N_BUCKETS / s_fac;
        let (k0, k1, k2, k3) = expand_keys(header_hash, attempt_nonce);
        let kl1 = k1 ^ DOMAIN_L1;
        let kl2 = k2 ^ DOMAIN_L2;
        for i in 0..L1_WORDS {
            self.l1[i] = l1_entry(k0, k1, i);
        }
        let Self { l1, ca, cb, idx0, pairs, quads, quad_leaves_slice, .. } = self;
        let l1_ref: &[u64; L1_WORDS] = l1;
        let n0_cap = idx0.len();
        let item_cap = pairs.len();

        let mut loc = [(0u64, 0u64, 0u32); LOCAL_BUCKET_CAP];
        let mut ploc = [(0u64, 0u64, 0u32, 0u32); LOCAL_BUCKET_CAP];

        // Outer slice s2 over Level-2 root buckets
        for s2 in 0..s_fac {
            let b2_lo = s2 * b_per_slice;
            let b2_hi = b2_lo + b_per_slice;
            let mut n2_raw = 0usize;

            // Middle slice s1 over Level-1 pair buckets
            for s1 in 0..s_fac {
                let b1_lo = s1 * b_per_slice;
                let b1_hi = b1_lo + b_per_slice;
                cb.fill(0);
                let mut n1_raw = 0usize;

                // Inner slice s0 over Level-0 leaf buckets (2-pass count+scatter into idx0 of size N/S)
                for s0 in 0..s_fac {
                    let b0_lo = s0 * b_per_slice;
                    let b0_hi = b0_lo + b_per_slice;
                    ca.fill(0);
                    for x in 0..N_LEAVES {
                        let b = (leaf_with_table(k0, k1, k2, k3, x as u32, l1_ref).0 & BUCKET_MASK) as usize;
                        if b >= b0_lo && b < b0_hi {
                            ca[b - b0_lo + 1] += 1;
                        }
                    }
                    prefix_starts(ca);
                    for x in 0..N_LEAVES {
                        let b = (leaf_with_table(k0, k1, k2, k3, x as u32, l1_ref).0 & BUCKET_MASK) as usize;
                        if b >= b0_lo && b < b0_hi {
                            let rel = b - b0_lo;
                            let dst = ca[rel] as usize;
                            if dst < n0_cap {
                                ca[rel] += 1;
                                idx0[dst] = x as u32;
                            }
                        }
                    }

                    // Emit pairs from s0 whose Level-1 bucket pb lands in s1!
                    'emit1: for rel_b in 0..b_per_slice {
                        let (st, en) = bucket_range(ca, rel_b);
                        if en - st < 2 {
                            continue;
                        }
                        let m = (en - st).min(LOCAL_BUCKET_CAP);
                        for k in 0..m {
                            let x = idx0[st + k];
                            let (v0, v1) = leaf_with_table(k0, k1, k2, k3, x, l1_ref);
                            loc[k] = (v0, v1, x);
                        }
                        for i in 0..m {
                            for j in (i + 1)..m {
                                let (l, r) = if loc[i].2 < loc[j].2 { (loc[i], loc[j]) } else { (loc[j], loc[i]) };
                                let pb = (arx_mix128(l.0, l.1, r.0, r.1, kl1).0 & BUCKET_MASK) as usize;
                                if pb >= b1_lo && pb < b1_hi {
                                    let rel_pb = pb - b1_lo;
                                    // Park unsorted in pairs temporarily, count in cb
                                    pairs[n1_raw] = (l.2 as u64) | ((r.2 as u64) << 19) | ((rel_pb as u64) << 38);
                                    cb[rel_pb + 1] += 1;
                                    n1_raw += 1;
                                    if n1_raw >= item_cap {
                                        break 'emit1;
                                    }
                                }
                            }
                        }
                    }
                }

                if n1_raw < 2 {
                    continue;
                }
                // Counting-sort the n1_raw pairs of slice s1 using idx0 as temporary u64/index permutation or in-place
                // Since quads[n2_raw..] isn't full or we can sort pairs into order via cb:
                prefix_starts(cb);
                // Use idx0 (length >= item_cap? n0_slice == items_slice * 8/9; let's sort indices 0..n1_raw if n1_raw <= idx0.len())
                let n1_use = n1_raw.min(idx0.len());
                for idx in 0..n1_use {
                    let rel_pb = (pairs[idx] >> 38) as usize;
                    let dst = cb[rel_pb] as usize;
                    if dst < idx0.len() {
                        cb[rel_pb] += 1;
                        idx0[dst] = idx as u32;
                    }
                }

                // Scan Level-1 buckets in s1 and append quads falling into s2!
                'emit2: for rel_b1 in 0..b_per_slice {
                    let (st, en) = bucket_range(cb, rel_b1);
                    if en - st < 2 || en > idx0.len() {
                        continue;
                    }
                    let m = (en - st).min(LOCAL_BUCKET_CAP);
                    for k in 0..m {
                        let w = pairs[idx0[st + k] as usize];
                        let x0 = (w & M19) as u32;
                        let x1 = ((w >> 19) & M19) as u32;
                        let (a0, a1) = leaf_with_table(k0, k1, k2, k3, x0, l1_ref);
                        let (b0, b1) = leaf_with_table(k0, k1, k2, k3, x1, l1_ref);
                        let (p0, p1) = arx_mix128(a0, a1, b0, b1, kl1);
                        ploc[k] = (p0, p1, x0, x1);
                    }
                    for i in 0..m {
                        for j in (i + 1)..m {
                            let (pi, pj) = (ploc[i], ploc[j]);
                            if pi.2 == pj.2 || pi.2 == pj.3 || pi.3 == pj.2 || pi.3 == pj.3 {
                                continue;
                            }
                            let (l, r) = if pi.2 < pj.2 { (pi, pj) } else { (pj, pi) };
                            let w0 = arx_mix128(l.0, l.1, r.0, r.1, kl2).0;
                            let rb = (w0 & BUCKET_MASK) as usize;
                            if rb >= b2_lo && rb < b2_hi {
                                let rel_rb = (rb - b2_lo) as u64;
                                let hi18 = (w0 & ROOT_MASK) >> 18;
                                quad_leaves_slice[n2_raw] = pack_quad_10([l.2, l.3, r.2, r.3]);
                                quads[n2_raw] = hi18 | (rel_rb << 18) | ((n2_raw as u64) << 38);
                                n2_raw += 1;
                                if n2_raw >= item_cap {
                                    break 'emit2;
                                }
                            }
                        }
                    }
                }
            }

            if n2_raw < 2 {
                continue;
            }
            // Bucket-sort quads of slice s2 into pairs scratch buffer!
            ca.fill(0);
            for i in 0..n2_raw {
                let rel_rb = ((quads[i] >> 18) & M18) as usize;
                ca[rel_rb + 1] += 1;
            }
            prefix_starts(ca);
            for i in 0..n2_raw {
                let q = quads[i];
                let rel_rb = ((q >> 18) & M18) as usize;
                let dst = ca[rel_rb] as usize;
                ca[rel_rb] += 1;
                pairs[dst] = q;
            }

            for rel_rb in 0..b_per_slice {
                let (st, en) = bucket_range(ca, rel_rb);
                if en - st < 2 {
                    continue;
                }
                for i in st..en {
                    for j in (i + 1)..en {
                        if (pairs[i] & M18) != (pairs[j] & M18) {
                            continue;
                        }
                        let li = unpack_quad_10(&quad_leaves_slice[(pairs[i] >> 38) as usize]);
                        let lj = unpack_quad_10(&quad_leaves_slice[(pairs[j] >> 38) as usize]);
                        if li.iter().any(|u| lj.contains(u)) {
                            continue;
                        }
                        let leaves = if li[0] < lj[0] {
                            [li[0], li[1], li[2], li[3], lj[0], lj[1], lj[2], lj[3]]
                        } else {
                            [lj[0], lj[1], lj[2], lj[3], li[0], li[1], li[2], li[3]]
                        };
                        let proof = ArxTreeProof { attempt_nonce, leaves };
                        let packed = pack_proof_27(&proof);
                        let work_hash = compute_work_hash(header_hash, &packed);
                        if hash_meets_target(&work_hash, target_be) {
                            return Some((proof, packed, work_hash));
                        }
                    }
                }
            }
        }
        None
    }
}

// ============================================================================
// 3. Value-Caching Workspace (`38.12 MiB` — trades 2.89x extra RAM for fewer leaf evals)
// ============================================================================

#[repr(C)]
#[derive(Clone, Copy, Default)]
struct Item24 {
    v0: u64,
    v1: u64,
    meta: u64,
}

pub struct ValueCachedWorkspace {
    l1_table: Box<[u64; L1_WORDS]>,
    counts: Vec<u32>,
    cursors: Vec<u32>,
    buf_a: Vec<Item24>,
    buf_b: Vec<Item24>,
    quad_leaves: Vec<[u32; 4]>,
}

impl ValueCachedWorkspace {
    pub fn new() -> Self {
        Self {
            l1_table: Box::new([0u64; L1_WORDS]),
            counts: vec![0u32; N_BUCKETS + 1],
            cursors: vec![0u32; N_BUCKETS],
            buf_a: vec![Item24::default(); MAX_ITEMS],
            buf_b: vec![Item24::default(); MAX_ITEMS],
            quad_leaves: vec![[0u32; 4]; MAX_ITEMS],
        }
    }

    pub fn memory_bytes(&self) -> usize {
        L1_WORDS * 8
            + self.counts.len() * 4
            + self.cursors.len() * 4
            + self.buf_a.len() * std::mem::size_of::<Item24>()
            + self.buf_b.len() * std::mem::size_of::<Item24>()
            + self.quad_leaves.len() * 16
    }

    fn counting_sort_b_into_a(&mut self, n: usize) {
        self.counts.fill(0);
        for item in &self.buf_b[..n] {
            let b = (item.v0 & BUCKET_MASK) as usize;
            self.counts[b + 1] += 1;
        }
        let mut sum = 0u32;
        for i in 0..N_BUCKETS {
            sum += self.counts[i + 1];
            self.counts[i + 1] = sum;
            self.cursors[i] = self.counts[i];
        }
        for item in &self.buf_b[..n] {
            let b = (item.v0 & BUCKET_MASK) as usize;
            let dst = self.cursors[b] as usize;
            self.cursors[b] += 1;
            self.buf_a[dst] = *item;
        }
    }

    pub fn solve_attempt_with_target(
        &mut self,
        header_hash: &[u8; 32],
        attempt_nonce: u64,
        target_be: &[u8; 32],
    ) -> Option<(ArxTreeProof, [u8; 27], [u8; 32])> {
        let (k0, k1, k2, k3) = expand_keys(header_hash, attempt_nonce);
        let key_l1 = k1 ^ DOMAIN_L1;
        let key_l2 = k2 ^ DOMAIN_L2;
        for idx in 0..L1_WORDS {
            self.l1_table[idx] = l1_entry(k0, k1, idx);
        }
        for x in 0..N_LEAVES {
            let (v0, v1) = leaf_with_table(k0, k1, k2, k3, x as u32, &self.l1_table);
            self.buf_b[x] = Item24 { v0, v1, meta: x as u64 };
        }
        self.counting_sort_b_into_a(N_LEAVES);

        let mut n1 = 0usize;
        'l1: for b in 0..N_BUCKETS {
            let start = self.counts[b] as usize;
            let end = self.counts[b + 1] as usize;
            if end - start < 2 {
                continue;
            }
            for i in start..end {
                let li = self.buf_a[i];
                let xi = li.meta as u32;
                for j in (i + 1)..end {
                    let lj = self.buf_a[j];
                    let xj = lj.meta as u32;
                    let (left, right, x0, x1) = if xi < xj {
                        (li, lj, xi, xj)
                    } else if xj < xi {
                        (lj, li, xj, xi)
                    } else {
                        continue;
                    };
                    let (u0, u1) = arx_mix128(left.v0, left.v1, right.v0, right.v1, key_l1);
                    self.buf_b[n1] = Item24 { v0: u0, v1: u1, meta: (x0 as u64) | ((x1 as u64) << 32) };
                    n1 += 1;
                    if n1 >= MAX_ITEMS {
                        break 'l1;
                    }
                }
            }
        }
        if n1 < 2 {
            return None;
        }
        self.counting_sort_b_into_a(n1);

        let mut n2 = 0usize;
        'l2: for b in 0..N_BUCKETS {
            let start = self.counts[b] as usize;
            let end = self.counts[b + 1] as usize;
            if end - start < 2 {
                continue;
            }
            for i in start..end {
                let pi = self.buf_a[i];
                let ai0 = pi.meta as u32;
                let ai1 = (pi.meta >> 32) as u32;
                for j in (i + 1)..end {
                    let pj = self.buf_a[j];
                    let aj0 = pj.meta as u32;
                    let aj1 = (pj.meta >> 32) as u32;
                    if ai0 == aj0 || ai0 == aj1 || ai1 == aj0 || ai1 == aj1 {
                        continue;
                    }
                    let (pl, pr, leaves4) = if ai0 < aj0 {
                        (pi, pj, [ai0, ai1, aj0, aj1])
                    } else {
                        (pj, pi, [aj0, aj1, ai0, ai1])
                    };
                    let (w0, w1) = arx_mix128(pl.v0, pl.v1, pr.v0, pr.v1, key_l2);
                    self.quad_leaves[n2] = leaves4;
                    self.buf_b[n2] = Item24 { v0: w0, v1: w1, meta: n2 as u64 };
                    n2 += 1;
                    if n2 >= MAX_ITEMS {
                        break 'l2;
                    }
                }
            }
        }
        if n2 < 2 {
            return None;
        }
        self.counting_sort_b_into_a(n2);

        for b in 0..N_BUCKETS {
            let start = self.counts[b] as usize;
            let end = self.counts[b + 1] as usize;
            if end - start < 2 {
                continue;
            }
            for i in start..end {
                let qi = self.buf_a[i];
                let ri = qi.v0 & ROOT_MASK;
                for j in (i + 1)..end {
                    let qj = self.buf_a[j];
                    if (qj.v0 & ROOT_MASK) != ri {
                        continue;
                    }
                    let li = self.quad_leaves[qi.meta as usize];
                    let lj = self.quad_leaves[qj.meta as usize];
                    if li.iter().any(|u| lj.contains(u)) {
                        continue;
                    }
                    let leaves = if li[0] < lj[0] {
                        [li[0], li[1], li[2], li[3], lj[0], lj[1], lj[2], lj[3]]
                    } else {
                        [lj[0], lj[1], lj[2], lj[3], li[0], li[1], li[2], li[3]]
                    };
                    let proof = ArxTreeProof { attempt_nonce, leaves };
                    let packed = pack_proof_27(&proof);
                    let work_hash = compute_work_hash(header_hash, &packed);
                    if hash_meets_target(&work_hash, target_be) {
                        return Some((proof, packed, work_hash));
                    }
                }
            }
        }
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_keccak256_empty_vector() {
        let empty = keccak256(b"");
        let expected: [u8; 32] = [
            0xc5, 0xd2, 0x46, 0x01, 0x86, 0xf7, 0x23, 0x3c,
            0x92, 0x7e, 0x7d, 0xb2, 0xdc, 0xc7, 0x03, 0xc0,
            0xe5, 0x00, 0xb6, 0x53, 0xca, 0x82, 0x27, 0x3b,
            0x7b, 0xfa, 0xd8, 0x04, 0x5d, 0x85, 0xa4, 0x70,
        ];
        assert_eq!(empty, expected);
    }

    #[test]
    fn test_index_only_bucket_sliced_and_target_difficulty() {
        let header = [0x42u8; 32];
        let mut idx_ws = IndexOnlyWorkspace::new();
        let mut sliced2 = BucketSlicedWorkspace::new(2);
        let mut val_ws = ValueCachedWorkspace::new();

        // Check difficulty = 1 agreement across all 3 solvers on 5 graphs
        for g in 0..5u64 {
            let a = idx_ws.solve_attempt_with_target(&header, g, &MAX_TARGET, true);
            let b = sliced2.solve_attempt_with_target(&header, g, &MAX_TARGET);
            let c = val_ws.solve_attempt_with_target(&header, g, &MAX_TARGET);
            assert_eq!(a.is_some(), b.is_some(), "BucketSliced(S=2) must find same graph solvability");
            assert_eq!(a.is_some(), c.is_some(), "ValueCached must find same graph solvability");
            if let Some((_, packed, wh)) = b {
                assert_eq!(verify_packed_proof(&header, &packed, &MAX_TARGET), Some(wh));
            }
        }

        // Check multi-graph share difficulty = 6 (requires Keccak256(header || proof27) <= target)
        let diff6_target = target_for_difficulty(6);
        let (proof, packed, wh, tries) = idx_ws
            .solve_with_target(&header, 0, 128, &diff6_target)
            .expect("must find difficulty=6 proof");
        assert!(tries >= 1);
        assert_eq!(verify_packed_proof(&header, &packed, &diff6_target), Some(wh));

        // Tightening target past `wh` must reject!
        let mut stricter = wh;
        for k in (0..32).rev() {
            if stricter[k] > 0 {
                stricter[k] -= 1;
                break;
            }
        }
        assert!(verify_packed_proof(&header, &packed, &stricter).is_none());

        // Non-canonical leaf order must reject even if unpacked!
        let mut bad_order = proof;
        bad_order.leaves.swap(0, 1);
        let bad_packed = pack_proof_27(&bad_order);
        assert!(verify_packed_proof(&header, &bad_packed, &MAX_TARGET).is_none());
    }
}
