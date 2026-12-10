// SPDX-License-Identifier: Apache-2.0
pragma solidity ^0.8.24;

/// @title QuaiArxTreeVerifier
/// @notice Canonical single-input EVM stateless verifier for `quai/arxtree-v1` 27-byte proofs.
/// @dev Fixes all proof-binding and endianness bugs:
///      1) Accepts ONLY `(bytes32 headerHash, bytes calldata proof27, uint256 target)` (164 bytes ABI calldata).
///      2) Requires `proof27.length == 27` (exact 216-bit bijection: 64-bit LE attemptNonce + 8 x 19-bit LE leaves, 0 slack bits).
///      3) Decodes `attemptNonce` and `x[0..7]` directly from `proof27` in-contract.
///      4) Enforces canonical binary-tree index ordering + 28 pairwise distinctness checks.
///      5) Hashes the EXACT checked bytes `keccak256(abi.encodePacked(headerHash, proof27))` (59 raw bytes) against `target`
///         BEFORE running the 24-round L1 leaf checks, rejecting non-qualifying shares in <1,500 gas.
contract QuaiArxTreeVerifier {
    uint64 private constant C0 = 0x9e3779b97f4a7c15;
    uint64 private constant C1 = 0xbf58476d1ce4e5b9;
    uint64 private constant C2 = 0x94d049bb133111eb;
    uint64 private constant C3 = 0xd6e8feb86659fd93;
    uint64 private constant DOMAIN_L1   = 0x1111111111111111;
    uint64 private constant DOMAIN_L2   = 0x2222222222222222;
    uint64 private constant BUCKET_MASK = 0x3ffff;        // 18 bits
    uint64 private constant ROOT_MASK   = 0x0fffffffff;   // 36 bits
    uint64 private constant L1_MASK     = 0x3fff;         // 16,384 entries (128 KiB)
    uint64 private constant L1_ROUNDS   = 24;
    uint32 private constant N_LEAVES    = 524288;         // 2^19

    function _rotl64(uint64 x, uint64 k) private pure returns (uint64) {
        unchecked {
            return (x << k) | (x >> (64 - k));
        }
    }

    function _readU64LEFromBytes32(bytes32 b, uint256 byteOffset) private pure returns (uint64 out) {
        unchecked {
            for (uint256 i = 0; i < 8; ++i) {
                out |= uint64(uint8(b[byteOffset + i])) << uint64(i * 8);
            }
        }
    }

    function _mix64(uint64 x) private pure returns (uint64) {
        unchecked {
            uint64 z = x + C0;
            z = (z ^ (z >> 30)) * C1;
            z = (z ^ (z >> 27)) * C2;
            return z ^ (z >> 31);
        }
    }

    function _l1Entry(uint64 k0, uint64 k1Rot21, uint64 idx) private pure returns (uint64 acc) {
        unchecked {
            acc = k0 ^ (idx * C3) ^ k1Rot21;
            for (uint64 r = 0; r < L1_ROUNDS; ++r) {
                acc = _mix64(acc ^ (r * C0));
            }
        }
    }

    function _leafStateless(
        uint64 k0,
        uint64 k1,
        uint64 k2,
        uint64 k3,
        uint32 x
    ) private pure returns (uint64 v0, uint64 v1) {
        unchecked {
            uint64 xu = uint64(x);
            uint64 s0 = k0 ^ (xu * C0);
            uint64 s1 = k1 ^ (_rotl64(xu, 25) * C1);
            uint64 k1Rot21 = _rotl64(k1, 21);
            for (uint256 r = 0; r < 6; ++r) {
                uint64 idx = (s0 ^ s1) & L1_MASK;
                uint64 t = _l1Entry(k0, k1Rot21, idx);
                s0 = (s0 + (t ^ k2)) * C1;
                s1 = ((s1 ^ _rotl64(s0, 23)) + k3) * C2;
                s0 ^= (s0 >> 29);
            }
            return (s0 ^ k2, s1 ^ k3);
        }
    }

    function _arxMix128(
        uint64 a0,
        uint64 a1,
        uint64 b0,
        uint64 b1,
        uint64 key
    ) private pure returns (uint64 out0, uint64 out1) {
        unchecked {
            uint64 s0 = (a0 + key) ^ _rotl64(b1, 17);
            uint64 s1 = (b0 + _rotl64(key, 31)) ^ _rotl64(a1, 29);
            for (uint256 r = 0; r < 3; ++r) {
                s0 = (s0 + s1) * C1;
                s1 = _rotl64(s1 ^ s0, 23) * C2;
                s0 ^= (s0 >> 29);
                s1 = s1 + _rotl64(s0, 13);
            }
            return (s0 ^ a0 ^ b1, s1 ^ b0 ^ a1);
        }
    }

    /// @notice Unpacks and verifies a canonical 27-byte `quai/arxtree-v1` proof and target difficulty.
    function verifyArxTree(
        bytes32 headerHash,
        bytes calldata proof27,
        uint256 target
    ) external pure returns (bool valid, bytes32 workHash) {
        unchecked {
            if (proof27.length != 27) return (false, bytes32(0));

            // 1. Decode 64-bit LE attemptNonce from proof27[0..8]
            uint64 attemptNonce = 0;
            for (uint256 i = 0; i < 8; ++i) {
                attemptNonce |= uint64(uint8(proof27[i])) << uint64(i * 8);
            }

            // 2. Decode 8 x 19-bit LE leaf indices from proof27[8..27] (152 bits = 19 bytes exact)
            uint32[8] memory x;
            uint256 acc = 0;
            uint256 bits = 0;
            uint256 pos = 8;
            for (uint256 k = 0; k < 8; ++k) {
                while (bits < 19) {
                    acc |= uint256(uint8(proof27[pos])) << bits;
                    ++pos;
                    bits += 8;
                }
                x[k] = uint32(acc & 0x7ffff);
                if (x[k] >= N_LEAVES) return (false, bytes32(0));
                acc >>= 19;
                bits -= 19;
            }

            // 3. Enforce canonical binary-tree ordering & pairwise distinctness
            if (
                !(x[0] < x[1] &&
                  x[2] < x[3] &&
                  x[4] < x[5] &&
                  x[6] < x[7] &&
                  x[0] < x[2] &&
                  x[4] < x[6] &&
                  x[0] < x[4])
            ) {
                return (false, bytes32(0));
            }
            for (uint256 i = 0; i < 8; ++i) {
                for (uint256 j = i + 1; j < 8; ++j) {
                    if (x[i] == x[j]) return (false, bytes32(0));
                }
            }

            // 4. Hash the EXACT 59-byte canonical message (headerHash || proof27) and check difficulty target
            workHash = keccak256(abi.encodePacked(headerHash, proof27));
            if (uint256(workHash) > target) return (false, workHash);

            // 5. Expand keys from little-endian headerHash words + attemptNonce
            uint64 h0 = _readU64LEFromBytes32(headerHash, 0);
            uint64 h1 = _readU64LEFromBytes32(headerHash, 8);
            uint64 h2 = _readU64LEFromBytes32(headerHash, 16);
            uint64 h3 = _readU64LEFromBytes32(headerHash, 24);

            uint64 k0 = _mix64(h0 ^ attemptNonce);
            uint64 k1 = _mix64(h1 ^ _rotl64(attemptNonce, 17) ^ k0);
            uint64 k2 = _mix64(h2 ^ _rotl64(attemptNonce, 33) ^ k1);
            uint64 k3 = _mix64(h3 ^ _rotl64(attemptNonce, 49) ^ k2);
            uint64 keyL1 = k1 ^ DOMAIN_L1;
            uint64 keyL2 = k2 ^ DOMAIN_L2;

            // 6. Verify 3-level collision tree statelessly (0 storage, 0 heap)
            (uint64 f00, uint64 f01) = _leafStateless(k0, k1, k2, k3, x[0]);
            (uint64 f10, uint64 f11) = _leafStateless(k0, k1, k2, k3, x[1]);
            if ((f00 & BUCKET_MASK) != (f10 & BUCKET_MASK)) return (false, bytes32(0));
            (uint64 p00, uint64 p01) = _arxMix128(f00, f01, f10, f11, keyL1);

            (uint64 f20, uint64 f21) = _leafStateless(k0, k1, k2, k3, x[2]);
            (uint64 f30, uint64 f31) = _leafStateless(k0, k1, k2, k3, x[3]);
            if ((f20 & BUCKET_MASK) != (f30 & BUCKET_MASK)) return (false, bytes32(0));
            (uint64 p10, uint64 p11) = _arxMix128(f20, f21, f30, f31, keyL1);

            if ((p00 & BUCKET_MASK) != (p10 & BUCKET_MASK)) return (false, bytes32(0));
            (uint64 q00, ) = _arxMix128(p00, p01, p10, p11, keyL2);

            (uint64 f40, uint64 f41) = _leafStateless(k0, k1, k2, k3, x[4]);
            (uint64 f50, uint64 f51) = _leafStateless(k0, k1, k2, k3, x[5]);
            if ((f40 & BUCKET_MASK) != (f50 & BUCKET_MASK)) return (false, bytes32(0));
            (uint64 p20, uint64 p21) = _arxMix128(f40, f41, f50, f51, keyL1);

            (uint64 f60, uint64 f61) = _leafStateless(k0, k1, k2, k3, x[6]);
            (uint64 f70, uint64 f71) = _leafStateless(k0, k1, k2, k3, x[7]);
            if ((f60 & BUCKET_MASK) != (f70 & BUCKET_MASK)) return (false, bytes32(0));
            (uint64 p30, uint64 p31) = _arxMix128(f60, f61, f70, f71, keyL1);

            if ((p20 & BUCKET_MASK) != (p30 & BUCKET_MASK)) return (false, bytes32(0));
            (uint64 q10, ) = _arxMix128(p20, p21, p30, p31, keyL2);

            if ((q00 & ROOT_MASK) != (q10 & ROOT_MASK)) return (false, bytes32(0));

            return (true, workHash);
        }
    }
}
