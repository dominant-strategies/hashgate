package issuer

import (
	"crypto/rand"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"math/big"
	"math/bits"
	"os"
	"path/filepath"
	"strings"
	"time"
)

var (
	secpP, _  = new(big.Int).SetString("fffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2f", 16)
	secpN, _  = new(big.Int).SetString("fffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141", 16)
	secpGx, _ = new(big.Int).SetString("79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798", 16)
	secpGy, _ = new(big.Int).SetString("483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8", 16)
	bigTwo    = big.NewInt(2)
	bigThree  = big.NewInt(3)
)

var keccakRC = [24]uint64{
	0x0000000000000001, 0x0000000000008082, 0x800000000000808a, 0x8000000080008000,
	0x000000000000808b, 0x0000000080000001, 0x8000000080008081, 0x8000000000008009,
	0x000000000000008a, 0x0000000000000088, 0x0000000080008009, 0x000000008000000a,
	0x000000008000808b, 0x800000000000008b, 0x8000000000008089, 0x8000000000008003,
	0x8000000000008002, 0x8000000000000080, 0x000000000000800a, 0x800000008000000a,
	0x8000000080008081, 0x8000000000008080, 0x0000000080000001, 0x8000000080008008,
}

var keccakRotC = [24]int{
	1, 3, 6, 10, 15, 21, 28, 36, 45, 55, 2, 14,
	27, 41, 56, 8, 25, 43, 62, 18, 39, 61, 20, 44,
}

var keccakPiln = [24]int{
	10, 7, 11, 17, 18, 3, 5, 16, 8, 21, 24, 4,
	15, 23, 19, 13, 12, 2, 20, 14, 22, 9, 6, 1,
}

func keccakF1600(st *[25]uint64) {
	var bc [5]uint64
	for round := 0; round < 24; round++ {
		for i := 0; i < 5; i++ {
			bc[i] = st[i] ^ st[i+5] ^ st[i+10] ^ st[i+15] ^ st[i+20]
		}
		for i := 0; i < 5; i++ {
			t := bc[(i+4)%5] ^ bits.RotateLeft64(bc[(i+1)%5], 1)
			for j := 0; j < 25; j += 5 {
				st[j+i] ^= t
			}
		}
		t := st[1]
		for i := 0; i < 24; i++ {
			j := keccakPiln[i]
			bc[0] = st[j]
			st[j] = bits.RotateLeft64(t, keccakRotC[i])
			t = bc[0]
		}
		for j := 0; j < 25; j += 5 {
			for i := 0; i < 5; i++ {
				bc[i] = st[j+i]
			}
			for i := 0; i < 5; i++ {
				st[j+i] ^= (^bc[(i+1)%5]) & bc[(i+2)%5]
			}
		}
		st[0] ^= keccakRC[round]
	}
}

// Keccak256 computes the Ethereum / Quai Keccak-256 digest (0x01 padding).
func Keccak256(data []byte) [32]byte {
	var st [25]uint64
	off := 0
	for off+136 <= len(data) {
		for i := 0; i < 17; i++ {
			st[i] ^= binary.LittleEndian.Uint64(data[off+i*8 : off+(i+1)*8])
		}
		keccakF1600(&st)
		off += 136
	}
	var last [136]byte
	copy(last[:], data[off:])
	last[len(data)-off] ^= 0x01
	last[135] ^= 0x80
	for i := 0; i < 17; i++ {
		st[i] ^= binary.LittleEndian.Uint64(last[i*8 : (i+1)*8])
	}
	keccakF1600(&st)

	var out [32]byte
	for i := 0; i < 4; i++ {
		binary.LittleEndian.PutUint64(out[i*8:(i+1)*8], st[i])
	}
	return out
}

func secpAdd(x1, y1, x2, y2 *big.Int) (*big.Int, *big.Int) {
	if x1 == nil || y1 == nil {
		return new(big.Int).Set(x2), new(big.Int).Set(y2)
	}
	if x2 == nil || y2 == nil {
		return new(big.Int).Set(x1), new(big.Int).Set(y1)
	}
	lambda := new(big.Int)
	if x1.Cmp(x2) == 0 {
		sumY := new(big.Int).Add(y1, y2)
		sumY.Mod(sumY, secpP)
		if sumY.Sign() == 0 {
			return nil, nil
		}
		num := new(big.Int).Mul(x1, x1)
		num.Mul(num, bigThree)
		num.Mod(num, secpP)
		den := new(big.Int).Mul(y1, bigTwo)
		den.ModInverse(den, secpP)
		lambda.Mul(num, den)
		lambda.Mod(lambda, secpP)
	} else {
		num := new(big.Int).Sub(y2, y1)
		num.Mod(num, secpP)
		den := new(big.Int).Sub(x2, x1)
		den.Mod(den, secpP)
		den.ModInverse(den, secpP)
		lambda.Mul(num, den)
		lambda.Mod(lambda, secpP)
	}
	x3 := new(big.Int).Mul(lambda, lambda)
	x3.Sub(x3, x1)
	x3.Sub(x3, x2)
	x3.Mod(x3, secpP)

	y3 := new(big.Int).Sub(x1, x3)
	y3.Mul(lambda, y3)
	y3.Sub(y3, y1)
	y3.Mod(y3, secpP)
	return x3, y3
}

func secpScalarBaseMult(k *big.Int) (*big.Int, *big.Int) {
	var rx, ry *big.Int
	for i := k.BitLen() - 1; i >= 0; i-- {
		if rx != nil {
			rx, ry = secpAdd(rx, ry, rx, ry)
		}
		if k.Bit(i) == 1 {
			rx, ry = secpAdd(rx, ry, secpGx, secpGy)
		}
	}
	return rx, ry
}

func pubCoordsToAddress(x, y *big.Int) [20]byte {
	var pub [64]byte
	x.FillBytes(pub[0:32])
	y.FillBytes(pub[32:64])
	digest := Keccak256(pub[:])
	var addr [20]byte
	copy(addr[:], digest[12:32])
	return addr
}

// DeriveQuaiAddress derives the 20-byte lowercase 0x-prefixed EVM/Quai address from a 32-byte hex secp256k1 private key.
func DeriveQuaiAddress(privateKeyHex string) (string, error) {
	clean := strings.TrimPrefix(strings.TrimPrefix(strings.TrimSpace(privateKeyHex), "0x"), "0X")
	if len(clean) != 64 {
		return "", errors.New("invalid 32-byte secp256k1 private key length")
	}
	raw, err := hex.DecodeString(clean)
	if err != nil {
		return "", err
	}
	k := new(big.Int).SetBytes(raw)
	if k.Sign() <= 0 || k.Cmp(secpN) >= 0 {
		return "", errors.New("secp256k1 private key scalar out of range")
	}
	x, y := secpScalarBaseMult(k)
	addr := pubCoordsToAddress(x, y)
	return "0x" + hex.EncodeToString(addr[:]), nil
}

type WalletFile struct {
	Network    string `json:"network"`
	Shard      string `json:"shard"`
	Address    string `json:"address"`
	PrivateKey string `json:"privateKey"`
	CreatedAt  string `json:"createdAt"`
}

func isValidCyprus1Hex(clean string) bool {
	if len(clean) != 42 || !strings.HasPrefix(clean, "0x00") {
		return false
	}
	_, err := hex.DecodeString(clean[2:])
	return err == nil
}

func generateCyprus1Keypair() (address string, privateKey string, err error) {
	var seed [32]byte
	if _, err := rand.Read(seed[:]); err != nil {
		return "", "", err
	}
	k := new(big.Int).SetBytes(seed[:])
	k.Mod(k, new(big.Int).Sub(secpN, bigTwo))
	k.Add(k, big.NewInt(1))

	px, py := secpScalarBaseMult(k)
	one := big.NewInt(1)
	for attempt := 0; attempt < 100_000; attempt++ {
		addr := pubCoordsToAddress(px, py)
		if addr[0] == 0x00 && addr[1] <= 0x7f {
			var privBytes [32]byte
			k.FillBytes(privBytes[:])
			return "0x" + hex.EncodeToString(addr[:]), "0x" + hex.EncodeToString(privBytes[:]), nil
		}
		k.Add(k, one)
		if k.Cmp(secpN) >= 0 {
			k.SetInt64(1)
			px, py = new(big.Int).Set(secpGx), new(big.Int).Set(secpGy)
		} else {
			px, py = secpAdd(px, py, secpGx, secpGy)
		}
	}
	return "", "", errors.New("failed to grind Cyprus-1 keypair within 100k steps")
}

// EnsurePayToWalletWithFile returns a valid Quai Cyprus-1 address and optional spendable private key,
// persisting or reloading a 0600 JSON keyfile when walletPath is non-empty.
func EnsurePayToWalletWithFile(payTo, walletPath string) (address string, privateKey string, autoGenerated bool) {
	clean := strings.ToLower(strings.TrimSpace(payTo))
	if isValidCyprus1Hex(clean) {
		return clean, "", false
	}

	resolvedPath := strings.TrimSpace(walletPath)
	if resolvedPath != "" {
		if abs, err := filepath.Abs(resolvedPath); err == nil {
			resolvedPath = abs
		}
		if raw, err := os.ReadFile(resolvedPath); err == nil {
			var wf WalletFile
			if json.Unmarshal(raw, &wf) == nil && wf.PrivateKey != "" {
				if derived, derr := DeriveQuaiAddress(wf.PrivateKey); derr == nil && isValidCyprus1Hex(derived) {
					privNorm := "0x" + strings.ToLower(strings.TrimPrefix(strings.TrimPrefix(wf.PrivateKey, "0x"), "0X"))
					return derived, privNorm, true
				}
			}
		}
	}

	addr, priv, err := generateCyprus1Keypair()
	if err != nil {
		// Fallback should never happen unless OS CSPRNG fails
		return "0x0000000000000000000000000000000000000001", "", true
	}
	if resolvedPath != "" {
		wf := WalletFile{
			Network:    "quai:9",
			Shard:      "cyprus-1",
			Address:    addr,
			PrivateKey: priv,
			CreatedAt:  time.Now().UTC().Format(time.RFC3339),
		}
		if encoded, err := json.MarshalIndent(wf, "", "  "); err == nil {
			_ = os.WriteFile(resolvedPath, append(encoded, '\n'), 0o600)
			_ = os.Chmod(resolvedPath, 0o600)
		}
	}
	return addr, priv, true
}

// EnsurePayToWallet preserves backwards compatibility while generating a real Cyprus-1 keypair.
func EnsurePayToWallet(payTo string) (address string, autoGenerated bool) {
	addr, _, auto := EnsurePayToWalletWithFile(payTo, "")
	return addr, auto
}
