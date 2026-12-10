use arxtree_prototype::{
    pack_proof_27, target_for_difficulty, verify_packed_proof, ArxTreeProof, BucketSlicedWorkspace,
    IndexOnlyWorkspace, ValueCachedWorkspace, MAX_TARGET,
};
use std::hint::black_box;
use std::time::Instant;

fn percentile(sorted: &[f64], p: f64) -> f64 {
    if sorted.is_empty() {
        return 0.0;
    }
    let idx = ((sorted.len() - 1) as f64 * p).round() as usize;
    sorted[idx.min(sorted.len() - 1)]
}

fn to_hex(bytes: &[u8]) -> String {
    let mut s = String::with_capacity(bytes.len() * 2);
    for &b in bytes {
        s.push_str(&format!("{:02x}", b));
    }
    s
}

fn header_for_seed(g: u64) -> [u8; 32] {
    let mut hdr = [0u8; 32];
    hdr[0..8].copy_from_slice(&(g ^ 0xa5a5_5a5a_dead_beef).to_le_bytes());
    hdr[8..16].copy_from_slice(&g.wrapping_mul(0x9e37_79b9_7f4a_7c15).to_le_bytes());
    hdr[16..24].copy_from_slice(&g.wrapping_mul(0xbf58_476d_1ce4_e5b9).to_le_bytes());
    hdr[24..32].copy_from_slice(&g.wrapping_mul(0x94d0_49bb_1331_11eb).to_le_bytes());
    hdr
}

fn main() {
    let mib = |b: usize| b as f64 / (1024.0 * 1024.0);
    let mut idx_ws = IndexOnlyWorkspace::new();
    let mut val_ws = ValueCachedWorkspace::new();
    let mut slice2_ws = BucketSlicedWorkspace::new(2);
    let mut slice4_ws = BucketSlicedWorkspace::new(4);

    let idx_mib = mib(idx_ws.memory_bytes());
    let val_mib = mib(val_ws.memory_bytes());
    let slice2_mib = mib(slice2_ws.memory_bytes());
    let slice4_mib = mib(slice4_ws.memory_bytes());

    // Warm-up
    let warm = header_for_seed(9999);
    let _ = idx_ws.solve_attempt_with_target(&warm, 1, &MAX_TARGET, true);
    let _ = val_ws.solve_attempt_with_target(&warm, 1, &MAX_TARGET);

    // 1. 60-Graph Head-to-Head: Reference Index-Only (13.19 MiB) vs Value-Cached (38.19 MiB)
    let n_graphs = 60u64;
    let mut t_idx_graphs = 0.0f64;
    let mut t_val_graphs = 0.0f64;
    let mut hits_idx = 0u32;
    let mut hits_val = 0u32;
    let mut agree_val = 0u32;

    for g in 0..n_graphs {
        let hdr = header_for_seed(g);
        let t0 = Instant::now();
        let r_idx = idx_ws.solve_attempt_with_target(&hdr, g, &MAX_TARGET, true);
        t_idx_graphs += t0.elapsed().as_secs_f64() * 1000.0;

        let t1 = Instant::now();
        let r_val = val_ws.solve_attempt_with_target(&hdr, g, &MAX_TARGET);
        t_val_graphs += t1.elapsed().as_secs_f64() * 1000.0;

        hits_idx += r_idx.is_some() as u32;
        hits_val += r_val.is_some() as u32;
        agree_val += (r_idx.is_some() == r_val.is_some()) as u32;
    }
    let idx_graph_ms = t_idx_graphs / (n_graphs as f64);
    let val_graph_ms = t_val_graphs / (n_graphs as f64);

    // 2. Lossless Multi-Pass Bucket-Slicing Attacker Benchmark (S=2 on 20 graphs, S=4 on 6 graphs)
    let s2_graphs = 20u64;
    let mut t_s2 = 0.0f64;
    let mut agree_s2 = 0u32;
    let mut hits_s2 = 0u32;
    for g in 0..s2_graphs {
        let hdr = header_for_seed(g);
        let ref_hit = idx_ws.solve_attempt_with_target(&hdr, g, &MAX_TARGET, true).is_some();
        let t0 = Instant::now();
        let s2_res = slice2_ws.solve_attempt_with_target(&hdr, g, &MAX_TARGET);
        t_s2 += t0.elapsed().as_secs_f64() * 1000.0;
        if let Some((_, packed, wh)) = s2_res {
            assert_eq!(verify_packed_proof(&hdr, &packed, &MAX_TARGET), Some(wh));
            hits_s2 += 1;
        }
        agree_s2 += (s2_res.is_some() == ref_hit) as u32;
    }
    let s2_graph_ms = t_s2 / (s2_graphs as f64);

    let s4_graphs = 6u64;
    let mut t_s4 = 0.0f64;
    let mut agree_s4 = 0u32;
    let mut hits_s4 = 0u32;
    for g in 0..s4_graphs {
        let hdr = header_for_seed(g);
        let ref_hit = idx_ws.solve_attempt_with_target(&hdr, g, &MAX_TARGET, true).is_some();
        let t0 = Instant::now();
        let s4_res = slice4_ws.solve_attempt_with_target(&hdr, g, &MAX_TARGET);
        t_s4 += t0.elapsed().as_secs_f64() * 1000.0;
        if let Some((_, packed, wh)) = s4_res {
            assert_eq!(verify_packed_proof(&hdr, &packed, &MAX_TARGET), Some(wh));
            hits_s4 += 1;
        }
        agree_s4 += (s4_res.is_some() == ref_hit) as u32;
    }
    let s4_graph_ms = t_s4 / (s4_graphs as f64);

    // 3. GPU Register-Only Attack (Omitting the 128 KiB 24-round L1 Table) on 5 graphs
    let gpu_graphs = 5u64;
    let mut t_no_l1 = 0.0f64;
    for g in 0..gpu_graphs {
        let hdr = header_for_seed(g);
        let t0 = Instant::now();
        let r = idx_ws.solve_attempt_with_target(&hdr, g, &MAX_TARGET, false);
        black_box(r);
        t_no_l1 += t0.elapsed().as_secs_f64() * 1000.0;
    }
    let no_l1_graph_ms = t_no_l1 / (gpu_graphs as f64);

    // 4. Full End-to-End Solve Distribution: Difficulty = 1 (80 runs) AND Difficulty = 4 (30 runs)
    let mut d1_times = Vec::with_capacity(80);
    let mut d1_tries = Vec::with_capacity(80);
    let mut valid_samples: Vec<([u8; 32], ArxTreeProof, [u8; 27], [u8; 32])> = Vec::new();
    for s in 0..80u64 {
        let hdr = header_for_seed(1000 + s);
        let t0 = Instant::now();
        let (prf, packed, wh, tries) = idx_ws
            .solve_with_target(&hdr, 0, 32, &MAX_TARGET)
            .expect("must solve d=1");
        d1_times.push(t0.elapsed().as_secs_f64() * 1000.0);
        d1_tries.push(tries);
        assert_eq!(verify_packed_proof(&hdr, &packed, &MAX_TARGET), Some(wh));
        if valid_samples.len() < 16 {
            valid_samples.push((hdr, prf, packed, wh));
        }
    }
    d1_times.sort_by(|a, b| a.partial_cmp(b).unwrap());
    let d1_mean = d1_times.iter().sum::<f64>() / (d1_times.len() as f64);
    let d1_p50 = percentile(&d1_times, 0.50);
    let d1_p95 = percentile(&d1_times, 0.95);
    let d1_max = *d1_times.last().unwrap();
    let d1_mean_tries = d1_tries.iter().sum::<u64>() as f64 / (d1_tries.len() as f64);

    // Difficulty = 4 (Express / Quai Workshare target scaling: geometric tail returns as expected!)
    let target_d4 = target_for_difficulty(4);
    let mut d4_times = Vec::with_capacity(30);
    let mut d4_tries = Vec::with_capacity(30);
    let mut d4_vector = None;
    for s in 0..30u64 {
        let hdr = header_for_seed(2000 + s);
        let t0 = Instant::now();
        let (prf, packed, wh, tries) = idx_ws
            .solve_with_target(&hdr, 0, 128, &target_d4)
            .expect("must solve d=4");
        d4_times.push(t0.elapsed().as_secs_f64() * 1000.0);
        d4_tries.push(tries);
        assert_eq!(verify_packed_proof(&hdr, &packed, &target_d4), Some(wh));
        if d4_vector.is_none() {
            d4_vector = Some((hdr, prf, packed, wh, tries));
        }
    }
    d4_times.sort_by(|a, b| a.partial_cmp(b).unwrap());
    let d4_mean = d4_times.iter().sum::<f64>() / (d4_times.len() as f64);
    let d4_p50 = percentile(&d4_times, 0.50);
    let d4_p95 = percentile(&d4_times, 0.95);

    // 5. Stateless `0 B` RAM Verifier Benchmarks (Full Keccak256 + Unpack + Tree Check)
    let ver_iters = 100_000usize;
    let t_ver_valid = Instant::now();
    let mut acc = 0u8;
    for i in 0..ver_iters {
        let (hdr, _, packed, _) = &valid_samples[i % valid_samples.len()];
        if let Some(wh) = verify_packed_proof(black_box(hdr), black_box(packed), black_box(&MAX_TARGET)) {
            acc ^= wh[0];
        }
    }
    black_box(acc);
    let verify_valid_ns = (t_ver_valid.elapsed().as_secs_f64() * 1e9) / (ver_iters as f64);

    // Canonically ordered fake witness (forces verifier to run Keccak + key expansion + first 2 leaves of 24-round L1!)
    let fake_ordered_packed = pack_proof_27(&ArxTreeProof {
        attempt_nonce: 77,
        leaves: [10, 25, 40, 99, 120, 300, 700, 1500],
    });
    let t_ver_fake_ord = Instant::now();
    let mut rej1 = 0usize;
    for i in 0..ver_iters {
        let (hdr, _, _, _) = &valid_samples[i % valid_samples.len()];
        if verify_packed_proof(black_box(hdr), black_box(&fake_ordered_packed), black_box(&MAX_TARGET)).is_none() {
            rej1 += 1;
        }
    }
    assert_eq!(rej1, ver_iters);
    let verify_fake_ordered_ns = (t_ver_fake_ord.elapsed().as_secs_f64() * 1e9) / (ver_iters as f64);

    // Random arbitrary 27-byte garbage flood (almost always fails canonical tree index order in nanoseconds after Keccak)
    let mut random_garbage = [[0u8; 27]; 64];
    for g in 0..64usize {
        let h = header_for_seed(5000 + g as u64);
        random_garbage[g].copy_from_slice(&h[0..27]);
    }
    let t_ver_rand = Instant::now();
    let mut rej2 = 0usize;
    for i in 0..ver_iters {
        let (hdr, _, _, _) = &valid_samples[i % valid_samples.len()];
        let junk = &random_garbage[i & 63];
        if verify_packed_proof(black_box(hdr), black_box(junk), black_box(&MAX_TARGET)).is_none() {
            rej2 += 1;
        }
    }
    assert_eq!(rej2, ver_iters);
    let verify_random_junk_ns = (t_ver_rand.elapsed().as_secs_f64() * 1e9) / (ver_iters as f64);

    // Build shared cross-runtime test vectors (d=1 and d=4)
    let (v1_hdr, v1_prf, v1_pack, v1_wh) = &valid_samples[0];
    let (v4_hdr, v4_prf, v4_pack, v4_wh, v4_tries) = d4_vector.unwrap();

    println!(
        "{{\n  \"algorithm\": \"quai/arxtree-v1\",\n  \"dBits\": 19,\n  \"leavesPerGraph\": 524288,\n  \"l1TableKiB\": 128,\n  \"l1InitRounds\": 24,\n  \"proofBytes\": 27,\n  \"solvers60Graphs\": {{\n    \"referenceIndexOnly\": {{\n      \"memoryMiB\": {:.2},\n      \"msPerGraph\": {:.2},\n      \"solvedOf60\": {},\n      \"memoryRatio\": 1.00,\n      \"timeRatio\": 1.00,\n      \"memoryTimeProduct\": 1.00\n    }},\n    \"valueCachedFast\": {{\n      \"memoryMiB\": {:.2},\n      \"msPerGraph\": {:.2},\n      \"solvedOf60\": {},\n      \"agreedWithRefOf60\": {},\n      \"memoryRatio\": {:.2},\n      \"timeRatio\": {:.2},\n      \"memoryTimeProduct\": {:.2}\n    }},\n    \"losslessBucketSlicedHalfRamS2\": {{\n      \"graphsTested\": {},\n      \"solved\": {},\n      \"agreedWithRef\": {},\n      \"memoryMiB\": {:.2},\n      \"msPerGraph\": {:.2},\n      \"memoryRatio\": {:.2},\n      \"timeRatio\": {:.2},\n      \"memoryTimeProduct\": {:.2}\n    }},\n    \"losslessBucketSlicedQuarterRamS4\": {{\n      \"graphsTested\": {},\n      \"solved\": {},\n      \"agreedWithRef\": {},\n      \"memoryMiB\": {:.2},\n      \"msPerGraph\": {:.2},\n      \"memoryRatio\": {:.2},\n      \"timeRatio\": {:.2},\n      \"memoryTimeProduct\": {:.2}\n    }},\n    \"noL1TableGpuRegisterMode\": {{\n      \"msPerGraph\": {:.2},\n      \"computeSlowdownVsRefX\": {:.2}\n    }}\n  }},\n  \"solveDistribution\": {{\n    \"difficulty1BrowserAdmission80Runs\": {{\n      \"meanMs\": {:.2},\n      \"p50Ms\": {:.2},\n      \"p95Ms\": {:.2},\n      \"maxMs\": {:.2},\n      \"p95OverMean\": {:.2},\n      \"meanAttempts\": {:.2}\n    }},\n    \"difficulty4WorkshareTarget30Runs\": {{\n      \"meanMs\": {:.2},\n      \"p50Ms\": {:.2},\n      \"p95Ms\": {:.2},\n      \"p95OverMean\": {:.2},\n      \"meanAttempts\": {:.2}\n    }}\n  }},\n  \"statelessVerifier0Ram\": {{\n    \"validFullKeccakAndTreeNs\": {:.1},\n    \"validPerCorePerSec\": {:.0},\n    \"fakeCanonicalOrderedEarlyLeafRejectNs\": {:.1},\n    \"fakeCanonicalPerCorePerSec\": {:.0},\n    \"random27ByteJunkOrderRejectNs\": {:.1},\n    \"randomJunkPerCorePerSec\": {:.0},\n    \"solveToVerifyAsymmetryValid\": {:.0}\n  }},\n  \"sharedVectors\": [\n    {{\n      \"name\": \"valid_difficulty_1\",\n      \"difficulty\": 1,\n      \"headerHashHex\": \"{}\",\n      \"targetHex\": \"{}\",\n      \"packedProof27Hex\": \"{}\",\n      \"attemptNonce\": {},\n      \"leaves\": {:?},\n      \"expectedWorkHashHex\": \"{}\"\n    }},\n    {{\n      \"name\": \"valid_difficulty_4\",\n      \"difficulty\": 4,\n      \"attemptsTaken\": {},\n      \"headerHashHex\": \"{}\",\n      \"targetHex\": \"{}\",\n      \"packedProof27Hex\": \"{}\",\n      \"attemptNonce\": {},\n      \"leaves\": {:?},\n      \"expectedWorkHashHex\": \"{}\"\n    }}\n  ]\n}}",
        idx_mib,
        idx_graph_ms,
        hits_idx,
        val_mib,
        val_graph_ms,
        hits_val,
        agree_val,
        val_mib / idx_mib,
        val_graph_ms / idx_graph_ms,
        (val_mib / idx_mib) * (val_graph_ms / idx_graph_ms),
        s2_graphs,
        hits_s2,
        agree_s2,
        slice2_mib,
        s2_graph_ms,
        slice2_mib / idx_mib,
        s2_graph_ms / idx_graph_ms,
        (slice2_mib / idx_mib) * (s2_graph_ms / idx_graph_ms),
        s4_graphs,
        hits_s4,
        agree_s4,
        slice4_mib,
        s4_graph_ms,
        slice4_mib / idx_mib,
        s4_graph_ms / idx_graph_ms,
        (slice4_mib / idx_mib) * (s4_graph_ms / idx_graph_ms),
        no_l1_graph_ms,
        no_l1_graph_ms / idx_graph_ms,
        d1_mean,
        d1_p50,
        d1_p95,
        d1_max,
        d1_p95 / d1_mean,
        d1_mean_tries,
        d4_mean,
        d4_p50,
        d4_p95,
        d4_p95 / d4_mean,
        d4_tries.iter().sum::<u64>() as f64 / (d4_tries.len() as f64),
        verify_valid_ns,
        1e9 / verify_valid_ns,
        verify_fake_ordered_ns,
        1e9 / verify_fake_ordered_ns,
        verify_random_junk_ns,
        1e9 / verify_random_junk_ns,
        (d1_mean * 1e6) / verify_valid_ns,
        to_hex(v1_hdr),
        to_hex(&MAX_TARGET),
        to_hex(v1_pack),
        v1_prf.attempt_nonce,
        v1_prf.leaves,
        to_hex(v1_wh),
        v4_tries,
        to_hex(&v4_hdr),
        to_hex(&target_d4),
        to_hex(&v4_pack),
        v4_prf.attempt_nonce,
        v4_prf.leaves,
        to_hex(&v4_wh),
    );
}
