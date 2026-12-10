package issuer

import (
	"encoding/hex"
	"path/filepath"
	"strings"
	"testing"
)

func TestKeccak256AndCyprus1WalletKeygen(t *testing.T) {
	empty := Keccak256(nil)
	if got := hex.EncodeToString(empty[:]); got != "c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470" {
		t.Fatalf("unexpected empty keccak256: %s", got)
	}

	knownAddr, err := DeriveQuaiAddress("0x4c0883a69102937d6231471b5dbb6204fe5129617082792ae468d01a3f362318")
	if err != nil {
		t.Fatalf("unexpected derive error: %v", err)
	}
	if knownAddr != "0x2c7536e3605d9c16a7a3d7b1898e529396a65c23" {
		t.Fatalf("unexpected derived address: %s", knownAddr)
	}

	keyFile := filepath.Join(t.TempDir(), "wallet.json")
	addr, priv, auto := EnsurePayToWalletWithFile("", keyFile)
	if !auto || !strings.HasPrefix(addr, "0x00") || len(addr) != 42 {
		t.Fatalf("expected auto-generated Cyprus-1 address, got %s (auto=%v)", addr, auto)
	}
	reDerived, err := DeriveQuaiAddress(priv)
	if err != nil || reDerived != addr {
		t.Fatalf("expected private key to derive %s, got %s (%v)", addr, reDerived, err)
	}

	addr2, priv2, _ := EnsurePayToWalletWithFile("", keyFile)
	if addr2 != addr || priv2 != priv {
		t.Fatalf("expected persisted wallet reload to match: %s vs %s", addr2, addr)
	}
}
