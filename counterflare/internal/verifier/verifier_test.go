package verifier

import (
	"testing"
)

func TestScryptAndTargetVerification(t *testing.T) {
	tmpl := WorkTemplate{
		ExtraNonce1:       "a1b2c3d4",
		ExtraNonce2Size:   4,
		PreviousBlockHash: "000000000019d6689c085ae165831e934ff763ae46a2a6c172b3f1b60a8ce26f",
		Coinbase1:         "01000000010000000000000000000000000000000000000000000000000000000000000000ffffffff08",
		Coinbase2:         "ffffffff0100f2052a010000001976a914007f5ac8d9d06a27565172cb75f8e5589074f8e488ac00000000",
		MerkleBranches:    []string{},
		Version:           "20000000",
		Bits:              "1d00ffff",
		Time:              "67560000",
	}
	// Amount "1" -> target = 2^256 - 1 (every valid header satisfies amount 1)
	score, fp, err := Verify("quai/scrypt-v1", "quai:9", "1", tmpl, Solution{
		ExtraNonce2: "0x01020304",
		Time:        "0x67560000",
		Nonce:       "0x0000002a",
	})
	if err != nil {
		t.Fatalf("unexpected verify error: %v", err)
	}
	if score == nil || len(fp) != 66 {
		t.Fatalf("expected valid score and 0x-prefixed 32-byte fingerprint, got %v / %s", score, fp)
	}
}
