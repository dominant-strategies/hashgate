// Spec-compliant Yellow-Paper / Cancun / Go-Quai 256-bit EVM Bytecode VM & Assembler
// Compiles and EXECUTES real EVM runtime bytecode for:
//   QuaiArxTreeVerifier.verifyArxTree(bytes32 headerHash, bytes calldata proof27, uint256 target)
//   -> returns (bool valid, bytes32 workHash)
// Measures actual executed EVM dynamic opcode gas, quadratic memory expansion gas, and EIP-2028 164-byte ABI calldata gas.

import { keccak256 } from "../js/arxtree.mjs";

const MASK256 = (1n << 256n) - 1n;
const MASK64 = 0xffffffffffffffffn;

export const VERIFY_SELECTOR = keccak256(
  new TextEncoder().encode("verifyArxTree(bytes32,bytes,uint256)"),
).slice(0, 4);

/** Encodes standard 164-byte Solidity ABI calldata for `verifyArxTree(bytes32,bytes,uint256)`. */
export function encodeVerifyCalldata(headerHash32, proofBytes, targetBe32) {
  const paddedProofLen = Math.ceil(proofBytes.length / 32) * 32;
  const out = new Uint8Array(4 + 32 * 4 + paddedProofLen);
  out.set(VERIFY_SELECTOR, 0);
  out.set(headerHash32, 4);
  // arg 1: dynamic offset = 96 (0x60)
  out[4 + 63] = 0x60;
  // arg 2: uint256 target (big-endian)
  out.set(targetBe32, 4 + 64);
  // dynamic bytes length
  let len = proofBytes.length;
  for (let i = 31; i >= 0 && len > 0; i--) {
    out[4 + 96 + i] = len & 0xff;
    len >>>= 8;
  }
  out.set(proofBytes, 4 + 128);
  return out;
}

export function calldataEip2028Gas(calldata) {
  let gas = 0;
  for (let i = 0; i < calldata.length; i++) gas += calldata[i] === 0 ? 4 : 16;
  return gas;
}

/** Yellow-Paper / Cancun 256-bit EVM Bytecode Interpreter with exact gas & memory metering. */
export function executeEvmBytecode(code, calldata, gasLimit = 5_000_000) {
  const stack = [];
  let mem = new Uint8Array(0);
  let memWords = 0;
  let memGasPaid = 0;
  let gasUsed = 0;
  let steps = 0;
  let pc = 0;

  const jumpDests = new Set();
  for (let i = 0; i < code.length; i++) {
    const op = code[i];
    if (op === 0x5b) jumpDests.add(i);
    if (op >= 0x60 && op <= 0x7f) i += op - 0x5f;
  }

  function charge(g) {
    gasUsed += g;
    if (gasUsed > gasLimit) throw new Error(`EVM out of gas (${gasUsed} > ${gasLimit})`);
  }

  function ensureMem(endByte) {
    if (endByte <= 0) return;
    const neededWords = Math.ceil(endByte / 32);
    if (neededWords > memWords) {
      const newCost = 3 * neededWords + Math.floor((neededWords * neededWords) / 512);
      charge(newCost - memGasPaid);
      memGasPaid = newCost;
      memWords = neededWords;
      const next = new Uint8Array(neededWords * 32);
      next.set(mem);
      mem = next;
    }
  }

  const pop = () => {
    if (stack.length === 0) throw new Error(`EVM stack underflow at pc=${pc}`);
    return stack.pop();
  };
  const push = (v) => {
    if (stack.length >= 1024) throw new Error(`EVM stack overflow at pc=${pc}`);
    stack.push(v & MASK256);
  };

  function readWord(buf, offset) {
    let v = 0n;
    for (let i = 0; i < 32; i++) {
      const idx = offset + i;
      v = (v << 8n) | BigInt(idx < buf.length ? buf[idx] : 0);
    }
    return v;
  }

  function writeWord(buf, offset, val) {
    let cur = val & MASK256;
    for (let i = 31; i >= 0; i--) {
      buf[offset + i] = Number(cur & 0xffn);
      cur >>= 8n;
    }
  }

  while (pc < code.length) {
    const op = code[pc++];
    steps++;
    switch (op) {
      case 0x00: // STOP
        return { reverted: false, returnData: new Uint8Array(0), executionGas: gasUsed, steps, memBytes: mem.length };
      case 0x01: { charge(3); const a = pop(), b = pop(); push(a + b); break; }
      case 0x02: { charge(5); const a = pop(), b = pop(); push(a * b); break; }
      case 0x03: { charge(3); const a = pop(), b = pop(); push(a - b); break; }
      case 0x10: { charge(3); const a = pop(), b = pop(); push(a < b ? 1n : 0n); break; }
      case 0x11: { charge(3); const a = pop(), b = pop(); push(a > b ? 1n : 0n); break; }
      case 0x14: { charge(3); const a = pop(), b = pop(); push(a === b ? 1n : 0n); break; }
      case 0x15: { charge(3); const a = pop(); push(a === 0n ? 1n : 0n); break; }
      case 0x16: { charge(3); const a = pop(), b = pop(); push(a & b); break; }
      case 0x17: { charge(3); const a = pop(), b = pop(); push(a | b); break; }
      case 0x18: { charge(3); const a = pop(), b = pop(); push(a ^ b); break; }
      case 0x19: { charge(3); const a = pop(); push((~a) & MASK256); break; }
      case 0x1a: {
        charge(3);
        const idx = Number(pop());
        const x = pop();
        push(idx < 32 ? (x >> BigInt((31 - idx) * 8)) & 0xffn : 0n);
        break;
      }
      case 0x1b: {
        charge(3);
        const shift = pop();
        const val = pop();
        push(shift >= 256n ? 0n : val << shift);
        break;
      }
      case 0x1c: {
        charge(3);
        const shift = pop();
        const val = pop();
        push(shift >= 256n ? 0n : val >> shift);
        break;
      }
      case 0x20: { // KECCAK256
        const off = Number(pop());
        const len = Number(pop());
        ensureMem(off + len);
        charge(30 + 6 * Math.ceil(len / 32));
        const digest = keccak256(mem.subarray(off, off + len));
        push(readWord(digest, 0));
        break;
      }
      case 0x35: { // CALLDATALOAD
        charge(3);
        const off = Number(pop());
        push(readWord(calldata, off));
        break;
      }
      case 0x36: { charge(2); push(BigInt(calldata.length)); break; }
      case 0x37: { // CALLDATACOPY
        const dstOff = Number(pop());
        const srcOff = Number(pop());
        const len = Number(pop());
        ensureMem(dstOff + len);
        charge(3 + 3 * Math.ceil(len / 32));
        for (let i = 0; i < len; i++) {
          mem[dstOff + i] = srcOff + i < calldata.length ? calldata[srcOff + i] : 0;
        }
        break;
      }
      case 0x50: { charge(2); pop(); break; }
      case 0x51: { // MLOAD
        const off = Number(pop());
        ensureMem(off + 32);
        charge(3);
        push(readWord(mem, off));
        break;
      }
      case 0x52: { // MSTORE
        const off = Number(pop());
        const val = pop();
        ensureMem(off + 32);
        charge(3);
        writeWord(mem, off, val);
        break;
      }
      case 0x56: { // JUMP
        charge(8);
        const dest = Number(pop());
        if (!jumpDests.has(dest)) throw new Error(`Invalid JUMP dest ${dest} at pc=${pc - 1}`);
        pc = dest;
        break;
      }
      case 0x57: { // JUMPI
        charge(10);
        const dest = Number(pop());
        const cond = pop();
        if (cond !== 0n) {
          if (!jumpDests.has(dest)) throw new Error(`Invalid JUMPI dest ${dest} at pc=${pc - 1}`);
          pc = dest;
        }
        break;
      }
      case 0x5b: { charge(1); break; } // JUMPDEST
      case 0x5f: { charge(2); push(0n); break; } // PUSH0 (Cancun/Shanghai)
      case 0xf3: { // RETURN
        const off = Number(pop());
        const len = Number(pop());
        ensureMem(off + len);
        return { reverted: false, returnData: mem.slice(off, off + len), executionGas: gasUsed, steps, memBytes: mem.length, mem };
      }
      case 0xfd: { // REVERT
        const off = Number(pop());
        const len = Number(pop());
        ensureMem(off + len);
        return { reverted: true, returnData: mem.slice(off, off + len), executionGas: gasUsed, steps, memBytes: mem.length };
      }
      default: {
        if (op >= 0x60 && op <= 0x7f) {
          charge(3);
          const n = op - 0x5f;
          let v = 0n;
          for (let i = 0; i < n; i++) v = (v << 8n) | BigInt(code[pc++]);
          push(v);
        } else if (op >= 0x80 && op <= 0x8f) {
          charge(3);
          const depth = op - 0x7f;
          if (stack.length < depth) throw new Error(`DUP${depth} underflow`);
          push(stack[stack.length - depth]);
        } else if (op >= 0x90 && op <= 0x9f) {
          charge(3);
          const depth = op - 0x8f;
          if (stack.length <= depth) throw new Error(`SWAP${depth} underflow`);
          const topIdx = stack.length - 1;
          const otherIdx = topIdx - depth;
          const tmp = stack[topIdx];
          stack[topIdx] = stack[otherIdx];
          stack[otherIdx] = tmp;
        } else {
          throw new Error(`Unsupported opcode 0x${op.toString(16)} at pc=${pc - 1}`);
        }
      }
    }
  }
  return { reverted: false, returnData: new Uint8Array(0), executionGas: gasUsed, steps, memBytes: mem.length };
}

/** Label-linking EVM bytecode builder for `QuaiArxTreeVerifier.verifyArxTree(bytes32,bytes,uint256)`. */
export function assembleQuaiArxTreeVerifierBytecode() {
  const ops = [];
  const emit = (...bytes) => ops.push(...bytes);
  const pushBig = (val) => {
    const v = BigInt(val) & MASK256;
    if (v === 0n) {
      emit(0x5f); // PUSH0
      return;
    }
    const bytes = [];
    let cur = v;
    while (cur > 0n) {
      bytes.push(Number(cur & 0xffn));
      cur >>= 8n;
    }
    bytes.reverse();
    emit(0x5f + bytes.length, ...bytes);
  };
  const pushLabel = (name) => ops.push({ labelRef: name });
  const markLabel = (name) => ops.push({ labelDef: name }, 0x5b); // JUMPDEST

  const ADD = 0x01, MUL = 0x02, SUB = 0x03, LT = 0x10, GT = 0x11, EQ = 0x14, ISZERO = 0x15;
  const AND = 0x16, OR = 0x17, XOR = 0x18, BYTE = 0x1a, SHL = 0x1b, SHR = 0x1c, KECCAK256 = 0x20;
  const CALLDATALOAD = 0x35, CALLDATASIZE = 0x36, CALLDATACOPY = 0x37;
  const POP = 0x50, MLOAD = 0x51, MSTORE = 0x52, JUMP = 0x56, JUMPI = 0x57, RETURN = 0xf3, REVERT = 0xfd;
  const DUP1 = 0x80, DUP2 = 0x81, DUP3 = 0x82, DUP4 = 0x83, DUP5 = 0x84, DUP6 = 0x85;
  const SWAP1 = 0x90, SWAP2 = 0x91, SWAP3 = 0x92, SWAP4 = 0x93;

  const C0 = 0x9e3779b97f4a7c15n;
  const C1 = 0xbf58476d1ce4e5b9n;
  const C2 = 0x94d049bb133111ebn;
  const C3 = 0xd6e8feb86659fd93n;
  const DOMAIN_L1 = 0x1111111111111111n;
  const DOMAIN_L2 = 0x2222222222222222n;

  // Memory map inside EVM:
  // 0x00..0x3b: 59-byte message (headerHash || proof27) -> then 0x00..0x40 holds ABI return (bool valid, bytes32 workHash)
  // 0x60: workHash
  // 0x80..0x160: k0(0x80), k1(0xa0), k2(0xc0), k3(0xe0), k1Rot21(0x100), keyL1(0x120), keyL2(0x140)
  // 0x180..0x260: leaves x[0..7] (8 * 32B slots: 0x180 + k*0x20)
  // 0x280..0x380: intermediate node slots (fL0, fL1, fR0, fR1, p00, p01, p10, p11, q00, q10)

  const mloadSlot = (off) => { pushBig(off); emit(MLOAD); };
  const mstoreSlot = (off) => { pushBig(off); emit(MSTORE); };
  const mask64 = () => { pushBig(MASK64); emit(AND); };
  // Stack top: x (uint64) -> rotl64(x, k)
  const rotl64Const = (k) => {
    emit(DUP1);
    pushBig(k);
    emit(SHL);
    mask64();
    emit(SWAP1);
    pushBig(64 - k);
    emit(SHR);
    emit(OR);
  };

  // 1. Dispatcher & ABI bounds check (exact 164-byte calldata!)
  emit(CALLDATASIZE); pushBig(164); emit(EQ, ISZERO); pushLabel("revert_tx"); emit(JUMPI);
  pushBig(0); emit(CALLDATALOAD); pushBig(224); emit(SHR);
  const selVal = (BigInt(VERIFY_SELECTOR[0]) << 24n) | (BigInt(VERIFY_SELECTOR[1]) << 16n) | (BigInt(VERIFY_SELECTOR[2]) << 8n) | BigInt(VERIFY_SELECTOR[3]);
  pushBig(selVal); emit(EQ, ISZERO); pushLabel("revert_tx"); emit(JUMPI);
  // Check dynamic offset == 96 (0x60) and proof27.length == 27 (0x1b) and trailing 5 pad bytes == 0
  pushBig(36); emit(CALLDATALOAD); pushBig(96); emit(EQ, ISZERO); pushLabel("ret_false_zero"); emit(JUMPI);
  pushBig(100); emit(CALLDATALOAD); pushBig(27); emit(EQ, ISZERO); pushLabel("ret_false_zero"); emit(JUMPI);
  pushBig(132); emit(CALLDATALOAD); pushBig(0xffffffffffn); emit(AND); pushLabel("ret_false_zero"); emit(JUMPI);

  // 2. Copy headerHash (calldata 4..36) and proof27 (calldata 132..159) into memory 0x00..0x3b
  pushBig(32); pushBig(4); pushBig(0); emit(CALLDATACOPY);
  pushBig(27); pushBig(132); pushBig(32); emit(CALLDATACOPY);

  // 3. Unpack 64-bit LE attemptNonce from memory[32..40] (i.e. proof27[0..8]) -> store at 0x280 temporarily
  pushBig(0); // acc = 0
  for (let i = 0; i < 8; i++) {
    pushBig(32); emit(MLOAD); pushBig(i); emit(BYTE);
    if (i > 0) { pushBig(i * 8); emit(SHL); }
    emit(OR);
  }
  mstoreSlot(0x280); // attemptNonce

  // 4. Unpack 8 x 19-bit LE leaves from proof27[8..27] (calldata offset 140..159):
  // Load all 19 bytes into one 152-bit little-endian integer on stack!
  pushBig(0);
  for (let i = 0; i < 19; i++) {
    pushBig(140); emit(CALLDATALOAD); pushBig(i); emit(BYTE);
    if (i > 0) { pushBig(i * 8); emit(SHL); }
    emit(OR);
  }
  // Top of stack: 152-bit packed leaves; extract x[0..7] -> 0x180 + k*32 and check < 524288
  for (let k = 0; k < 8; k++) {
    emit(DUP1);
    if (k > 0) { pushBig(k * 19); emit(SHR); }
    pushBig(0x7ffff); emit(AND);
    emit(DUP1); pushBig(524288); emit(SWAP1, LT, ISZERO); pushLabel("pop_ret_false_zero"); emit(JUMPI);
    mstoreSlot(0x180 + k * 32);
  }
  emit(POP);

  // 5. Canonical tree ordering checks: x0<x1, x2<x3, x4<x5, x6<x7, x0<x2, x4<x6, x0<x4
  const orderPairs = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [4, 6], [0, 4]];
  for (const [a, b] of orderPairs) {
    mloadSlot(0x180 + b * 32);
    mloadSlot(0x180 + a * 32);
    emit(LT, ISZERO); pushLabel("ret_false_zero"); emit(JUMPI);
  }
  // 28 pairwise distinctness checks
  for (let i = 0; i < 8; i++) {
    for (let j = i + 1; j < 8; j++) {
      mloadSlot(0x180 + i * 32);
      mloadSlot(0x180 + j * 32);
      emit(EQ); pushLabel("ret_false_zero"); emit(JUMPI);
    }
  }

  // 6. Compute workHash = keccak256(mem[0..59]) -> store at 0x60, compare workHash <= target (calldata 68)
  pushBig(59); pushBig(0); emit(KECCAK256);
  emit(DUP1); mstoreSlot(0x60);
  pushBig(68); emit(CALLDATALOAD); // target
  emit(SWAP1, GT); // workHash > target
  pushLabel("ret_false_with_hash"); emit(JUMPI);

  // 7. Key expansion from headerHash LE uint64 words (mem[0..32]) + attemptNonce (0x280)
  const loadHeaderU64LE = (byteOff) => {
    pushBig(0);
    pushBig(0); emit(MLOAD); // 32B headerHash word
    for (let i = 0; i < 8; i++) {
      emit(DUP1); pushBig(byteOff + i); emit(BYTE);
      if (i > 0) { pushBig(i * 8); emit(SHL); }
      emit(SWAP1, SWAP2, OR, SWAP1);
    }
    emit(POP);
  };

  const callMix64 = (retLabel) => {
    pushLabel(retLabel);
    emit(SWAP1);
    pushLabel("fn_mix64");
    emit(JUMP);
    markLabel(retLabel);
  };

  // k0 = mix64(h0 ^ attemptNonce)
  loadHeaderU64LE(0); mloadSlot(0x280); emit(XOR);
  callMix64("ret_k0"); mstoreSlot(0x80);
  // k1 = mix64(h1 ^ rotl64(nonce, 17) ^ k0)
  loadHeaderU64LE(8); mloadSlot(0x280); rotl64Const(17); emit(XOR); mloadSlot(0x80); emit(XOR);
  callMix64("ret_k1"); emit(DUP1); mstoreSlot(0xa0);
  emit(DUP1); rotl64Const(21); mstoreSlot(0x100); // k1Rot21
  pushBig(DOMAIN_L1); emit(XOR); mstoreSlot(0x120); // keyL1
  // k2 = mix64(h2 ^ rotl64(nonce, 33) ^ k1)
  loadHeaderU64LE(16); mloadSlot(0x280); rotl64Const(33); emit(XOR); mloadSlot(0xa0); emit(XOR);
  callMix64("ret_k2"); emit(DUP1); mstoreSlot(0xc0);
  pushBig(DOMAIN_L2); emit(XOR); mstoreSlot(0x140); // keyL2
  // k3 = mix64(h3 ^ rotl64(nonce, 49) ^ k2)
  loadHeaderU64LE(24); mloadSlot(0x280); rotl64Const(49); emit(XOR); mloadSlot(0xc0); emit(XOR);
  callMix64("ret_k3"); mstoreSlot(0xe0);

  // Helper to invoke fn_leaf(x_slot) -> stores (v0, v1) into (dst0, dst1)
  let callId = 0;
  const evalLeafTo = (leafIdx, dst0, dst1) => {
    const lbl = `ret_leaf_${++callId}`;
    pushLabel(lbl);
    mloadSlot(0x180 + leafIdx * 32);
    pushLabel("fn_leaf");
    emit(JUMP);
    markLabel(lbl);
    // stack top: v0, below: v1
    mstoreSlot(dst0);
    mstoreSlot(dst1);
  };

  const evalMix128To = (a0s, a1s, b0s, b1s, keySlot, dst0, dst1) => {
    const lbl = `ret_mix128_${++callId}`;
    pushLabel(lbl);
    mloadSlot(keySlot);
    mloadSlot(b1s);
    mloadSlot(b0s);
    mloadSlot(a1s);
    mloadSlot(a0s);
    pushLabel("fn_arx_mix128");
    emit(JUMP);
    markLabel(lbl);
    mstoreSlot(dst0);
    mstoreSlot(dst1);
  };

  const checkMaskMatch = (slotA, slotB, maskBig) => {
    mloadSlot(slotA); pushBig(maskBig); emit(AND);
    mloadSlot(slotB); pushBig(maskBig); emit(AND);
    emit(EQ, ISZERO); pushLabel("ret_false_zero"); emit(JUMPI);
  };

  // Left subtree: leaves 0,1 -> p0 (0x300, 0x320); leaves 2,3 -> p1 (0x340, 0x360) -> q0 (0x380, 0x3a0)
  evalLeafTo(0, 0x280, 0x2a0);
  evalLeafTo(1, 0x2c0, 0x2e0);
  checkMaskMatch(0x280, 0x2c0, 0x3ffffn);
  evalMix128To(0x280, 0x2a0, 0x2c0, 0x2e0, 0x120, 0x300, 0x320);

  evalLeafTo(2, 0x280, 0x2a0);
  evalLeafTo(3, 0x2c0, 0x2e0);
  checkMaskMatch(0x280, 0x2c0, 0x3ffffn);
  evalMix128To(0x280, 0x2a0, 0x2c0, 0x2e0, 0x120, 0x340, 0x360);

  checkMaskMatch(0x300, 0x340, 0x3ffffn);
  evalMix128To(0x300, 0x320, 0x340, 0x360, 0x140, 0x380, 0x3a0);

  // Right subtree: leaves 4,5 -> p2 (0x300, 0x320); leaves 6,7 -> p3 (0x340, 0x360) -> q1 (0x3c0, 0x3e0)
  evalLeafTo(4, 0x280, 0x2a0);
  evalLeafTo(5, 0x2c0, 0x2e0);
  checkMaskMatch(0x280, 0x2c0, 0x3ffffn);
  evalMix128To(0x280, 0x2a0, 0x2c0, 0x2e0, 0x120, 0x300, 0x320);

  evalLeafTo(6, 0x280, 0x2a0);
  evalLeafTo(7, 0x2c0, 0x2e0);
  checkMaskMatch(0x280, 0x2c0, 0x3ffffn);
  evalMix128To(0x280, 0x2a0, 0x2c0, 0x2e0, 0x120, 0x340, 0x360);

  checkMaskMatch(0x300, 0x340, 0x3ffffn);
  evalMix128To(0x300, 0x320, 0x340, 0x360, 0x140, 0x3c0, 0x3e0);

  // Level 3: 36-bit root check between q0 (0x380) and q1 (0x3c0)
  checkMaskMatch(0x380, 0x3c0, 0x0fffffffffn);

  // Return (true, workHash)
  pushBig(1); mstoreSlot(0x00);
  mloadSlot(0x60); mstoreSlot(0x20);
  pushBig(64); pushBig(0); emit(RETURN);

  // Exit handlers
  markLabel("pop_ret_false_zero");
  emit(POP, POP);
  markLabel("ret_false_zero");
  pushBig(0); mstoreSlot(0x00);
  pushBig(0); mstoreSlot(0x20);
  pushBig(64); pushBig(0); emit(RETURN);

  markLabel("ret_false_with_hash");
  pushBig(0); mstoreSlot(0x00);
  mloadSlot(0x60); mstoreSlot(0x20);
  pushBig(64); pushBig(0); emit(RETURN);

  markLabel("revert_tx");
  pushBig(0); pushBig(0); emit(REVERT);

  // ========================================================================
  // Subroutine: fn_mix64 (stack in: [retDest, x] -> stack out: [z])
  // ========================================================================
  markLabel("fn_mix64");
  pushBig(C0); emit(ADD); mask64();
  emit(DUP1); pushBig(30); emit(SHR, XOR); pushBig(C1); emit(MUL); mask64();
  emit(DUP1); pushBig(27); emit(SHR, XOR); pushBig(C2); emit(MUL); mask64();
  emit(DUP1); pushBig(31); emit(SHR, XOR);
  emit(SWAP1, JUMP);

  // ========================================================================
  // Subroutine: fn_leaf (stack in: [retDest, x] -> stack out: [v1, v0] with v0 on top)
  // Uses memory scratch 0x400:s0, 0x420:s1, 0x440:outerRound, 0x460:retDest
  // ========================================================================
  markLabel("fn_leaf");
  emit(SWAP1); mstoreSlot(0x460); // save retDest; stack: [x]
  emit(DUP1); pushBig(C0); emit(MUL); mask64(); mloadSlot(0x80); emit(XOR); mstoreSlot(0x400); // s0
  rotl64Const(25); pushBig(C1); emit(MUL); mask64(); mloadSlot(0xa0); emit(XOR); mstoreSlot(0x420); // s1
  pushBig(0); mstoreSlot(0x440); // outer r = 0..6

  markLabel("leaf_outer_loop");
  mloadSlot(0x440); pushBig(6); emit(EQ); pushLabel("leaf_outer_done"); emit(JUMPI);
  // idx = (s0 ^ s1) & 0x3fff -> acc = k0 ^ (idx * C3) ^ k1Rot21
  mloadSlot(0x400); mloadSlot(0x420); emit(XOR); pushBig(0x3fff); emit(AND);
  pushBig(C3); emit(MUL); mask64(); mloadSlot(0x80); emit(XOR); mloadSlot(0x100); emit(XOR);
  pushBig(0); // stack: [acc, inner_r]

  markLabel("l1_inner_loop");
  // stack: [acc, inner_r]
  emit(DUP1); pushBig(24); emit(EQ); pushLabel("l1_inner_done"); emit(JUMPI);
  // acc = mix64(acc ^ (inner_r * C0))
  emit(DUP1); pushBig(C0); emit(MUL); mask64(); // [acc, inner_r, rC0]
  emit(SWAP1, SWAP2, XOR); // [inner_r, acc^rC0]
  callMix64("ret_l1_mix"); // [inner_r, new_acc]
  emit(SWAP1); pushBig(1); emit(ADD); // [new_acc, inner_r + 1]
  pushLabel("l1_inner_loop"); emit(JUMP);

  markLabel("l1_inner_done");
  emit(POP); // stack: [t]
  // s0 = ((s0 + (t ^ k2)) * C1) & MASK64
  mloadSlot(0xc0); emit(XOR); mloadSlot(0x400); emit(ADD); mask64(); pushBig(C1); emit(MUL); mask64();
  // s1 = (((s1 ^ rotl64(s0, 23)) + k3) * C2) & MASK64
  emit(DUP1); rotl64Const(23); mloadSlot(0x420); emit(XOR); mloadSlot(0xe0); emit(ADD); mask64(); pushBig(C2); emit(MUL); mask64();
  mstoreSlot(0x420);
  // s0 ^= s0 >> 29
  emit(DUP1); pushBig(29); emit(SHR, XOR); mstoreSlot(0x400);
  mloadSlot(0x440); pushBig(1); emit(ADD); mstoreSlot(0x440);
  pushLabel("leaf_outer_loop"); emit(JUMP);

  markLabel("leaf_outer_done");
  mloadSlot(0x420); mloadSlot(0xe0); emit(XOR); // v1 = s1 ^ k3
  mloadSlot(0x400); mloadSlot(0xc0); emit(XOR); // v0 = s0 ^ k2 (top)
  mloadSlot(0x460); emit(JUMP);

  // ========================================================================
  // Subroutine: fn_arx_mix128 (stack in: [retDest, key, b1, b0, a1, a0] with a0 on top -> out: [out1, out0])
  // ========================================================================
  markLabel("fn_arx_mix128");
  mstoreSlot(0x400); // a0
  mstoreSlot(0x420); // a1
  mstoreSlot(0x440); // b0
  mstoreSlot(0x460); // b1
  mstoreSlot(0x480); // key
  mstoreSlot(0x4a0); // retDest

  mloadSlot(0x400); mloadSlot(0x480); emit(ADD); mask64();
  mloadSlot(0x460); rotl64Const(17); emit(XOR); // s0
  mloadSlot(0x440); mloadSlot(0x480); rotl64Const(31); emit(ADD); mask64();
  mloadSlot(0x420); rotl64Const(29); emit(XOR); // stack: [s0, s1]

  for (let r = 0; r < 3; r++) {
    // stack: [s0, s1] (s1 on top)
    emit(SWAP1, DUP2, ADD); mask64(); pushBig(C1); emit(MUL); mask64(); // [s1, s0_new]
    emit(SWAP1, DUP2, XOR); rotl64Const(23); pushBig(C2); emit(MUL); mask64(); // [s0_new, s1_mid]
    emit(SWAP1, DUP1); pushBig(29); emit(SHR, XOR); // [s1_mid, s0_final]
    emit(SWAP1, DUP2); rotl64Const(13); emit(ADD); mask64(); // [s0_final, s1_final]
  }
  // stack: [s0, s1] -> out1 = s1 ^ b0 ^ a1; out0 = s0 ^ a0 ^ b1
  mloadSlot(0x440); emit(XOR); mloadSlot(0x420); emit(XOR); // [s0, out1]
  emit(SWAP1);
  mloadSlot(0x400); emit(XOR); mloadSlot(0x460); emit(XOR); // [out1, out0]
  mloadSlot(0x4a0); emit(JUMP);

  // Two-pass label resolution (2-byte big-endian PUSH2 jump offsets)
  const labelOffsets = new Map();
  let bytePos = 0;
  for (const item of ops) {
    if (typeof item === "number") bytePos += 1;
    else if (item.labelDef) labelOffsets.set(item.labelDef, bytePos);
    else if (item.labelRef) bytePos += 3; // PUSH2 hi lo
  }

  const finalBytes = [];
  for (const item of ops) {
    if (typeof item === "number") {
      finalBytes.push(item);
    } else if (item.labelRef) {
      const addr = labelOffsets.get(item.labelRef);
      if (addr === undefined) throw new Error(`Missing EVM label: ${item.labelRef}`);
      finalBytes.push(0x61, (addr >>> 8) & 0xff, addr & 0xff); // PUSH2
    }
  }
  return new Uint8Array(finalBytes);
}
