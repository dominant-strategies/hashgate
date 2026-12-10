package verifier

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"math/big"
	"math/bits"
	"regexp"
	"strconv"
	"strings"
	"sync"
)

var (
	uint256Space = new(big.Int).Lsh(big.NewInt(1), 256)
	amountRe     = regexp.MustCompile(`^[1-9][0-9]{0,77}$`)
	hexRe        = regexp.MustCompile(`^[0-9a-fA-F]*$`)
)

// scratchPool holds reusable 128 KiB Scrypt(1024,1,1) ROMix scratchpads so
// PoW verification allocates zero heap memory under L7 proof floods.
var scratchPool = sync.Pool{
	New: func() any {
		return new([1024][32]uint32)
	},
}

type WorkTemplate struct {
	ExtraNonce1       string   `json:"extraNonce1"`
	ExtraNonce2Size   int      `json:"extraNonce2Size"`
	PreviousBlockHash string   `json:"previousBlockHash"`
	Coinbase1         string   `json:"coinbase1"`
	Coinbase2         string   `json:"coinbase2"`
	MerkleBranches    []string `json:"merkleBranches"`
	Version           string   `json:"version"`
	Bits              string   `json:"bits"`
	Time              string   `json:"time"`
}

type Solution struct {
	ExtraNonce2 string `json:"extraNonce2"`
	Time        string `json:"time"`
	Nonce       string `json:"nonce"`
}

// TargetForAmount computes floor(2^256 / amount) - 1 per canonical @x402/work spec.
func TargetForAmount(amount string) (*big.Int, error) {
	if !amountRe.MatchString(amount) {
		return nil, errors.New("amount must be a positive integer string")
	}
	val, ok := new(big.Int).SetString(amount, 10)
	if !ok || val.Sign() <= 0 || val.Cmp(uint256Space) > 0 {
		return nil, errors.New("amount out of uint256 range")
	}
	q := new(big.Int).Div(uint256Space, val)
	return q.Sub(q, big.NewInt(1)), nil
}

func decodeHexExact(s string, expectedBytes int) ([]byte, error) {
	clean := strings.TrimPrefix(strings.TrimPrefix(s, "0x"), "0X")
	if len(clean)%2 != 0 || !hexRe.MatchString(clean) {
		return nil, errors.New("invalid hex string")
	}
	if expectedBytes >= 0 && len(clean) != expectedBytes*2 {
		return nil, fmt.Errorf("expected %d bytes, got %d", expectedBytes, len(clean)/2)
	}
	return hex.DecodeString(clean)
}

func parseUint32Hex(s string) (uint32, error) {
	clean := strings.TrimPrefix(strings.TrimPrefix(s, "0x"), "0X")
	if len(clean) == 0 || len(clean) > 8 {
		return 0, errors.New("invalid uint32 hex")
	}
	v, err := strconv.ParseUint(clean, 16, 32)
	return uint32(v), err
}

func sha256d(data []byte) [32]byte {
	first := sha256.Sum256(data)
	return sha256.Sum256(first[:])
}

// BuildHeader constructs the canonical 80-byte Quai block header for quai/sha256d-v1 and quai/scrypt-v1.
func BuildHeader(w WorkTemplate, sol Solution) ([80]byte, error) {
	var header [80]byte
	if w.ExtraNonce2Size != 4 {
		return header, errors.New("extraNonce2Size must be 4")
	}
	if len(w.MerkleBranches) > 64 {
		return header, errors.New("too many merkle branches")
	}
	if !strings.HasPrefix(sol.ExtraNonce2, "0x") || !strings.HasPrefix(sol.Time, "0x") || !strings.HasPrefix(sol.Nonce, "0x") {
		return header, errors.New("solution fields must be 0x-prefixed lowercase hex")
	}
	if sol.ExtraNonce2 != strings.ToLower(sol.ExtraNonce2) || sol.Time != strings.ToLower(sol.Time) || sol.Nonce != strings.ToLower(sol.Nonce) {
		return header, errors.New("solution hex must be lowercase")
	}
	if sol.Time != "0x"+strings.ToLower(w.Time) {
		return header, errors.New("time rolling was not negotiated")
	}

	cb1, err := decodeHexExact(w.Coinbase1, -1)
	if err != nil {
		return header, err
	}
	en1, err := decodeHexExact(w.ExtraNonce1, 4)
	if err != nil {
		return header, err
	}
	en2, err := decodeHexExact(sol.ExtraNonce2, 4)
	if err != nil {
		return header, err
	}
	cb2, err := decodeHexExact(w.Coinbase2, -1)
	if err != nil {
		return header, err
	}
	if len(cb1)+len(cb2) > 512*1024 {
		return header, errors.New("coinbase exceeds 512 KiB")
	}

	coinbase := make([]byte, 0, len(cb1)+4+4+len(cb2))
	coinbase = append(coinbase, cb1...)
	coinbase = append(coinbase, en1...)
	coinbase = append(coinbase, en2...)
	coinbase = append(coinbase, cb2...)

	merkle := sha256d(coinbase)
	var concat [64]byte
	for _, br := range w.MerkleBranches {
		brBytes, err := decodeHexExact(br, 32)
		if err != nil {
			return header, err
		}
		copy(concat[:32], merkle[:])
		copy(concat[32:], brBytes)
		merkle = sha256d(concat[:])
	}

	prev, err := decodeHexExact(w.PreviousBlockHash, 32)
	if err != nil {
		return header, err
	}
	for off := 0; off < 32; off += 4 {
		prev[off], prev[off+1], prev[off+2], prev[off+3] = prev[off+3], prev[off+2], prev[off+1], prev[off]
	}

	ver, err := parseUint32Hex(w.Version)
	if err != nil {
		return header, err
	}
	stamp, err := parseUint32Hex(sol.Time)
	if err != nil {
		return header, err
	}
	nbits, err := parseUint32Hex(w.Bits)
	if err != nil {
		return header, err
	}
	nonce, err := parseUint32Hex(sol.Nonce)
	if err != nil {
		return header, err
	}

	binary.LittleEndian.PutUint32(header[0:4], ver)
	copy(header[4:36], prev)
	copy(header[36:68], merkle[:])
	binary.LittleEndian.PutUint32(header[68:72], stamp)
	binary.LittleEndian.PutUint32(header[72:76], nbits)
	binary.LittleEndian.PutUint32(header[76:80], nonce)
	return header, nil
}

func salsa208(b *[16]uint32) {
	x := *b
	for i := 0; i < 4; i++ {
		x[4] ^= bits.RotateLeft32(x[0]+x[12], 7)
		x[8] ^= bits.RotateLeft32(x[4]+x[0], 9)
		x[12] ^= bits.RotateLeft32(x[8]+x[4], 13)
		x[0] ^= bits.RotateLeft32(x[12]+x[8], 18)

		x[9] ^= bits.RotateLeft32(x[5]+x[1], 7)
		x[13] ^= bits.RotateLeft32(x[9]+x[5], 9)
		x[1] ^= bits.RotateLeft32(x[13]+x[9], 13)
		x[5] ^= bits.RotateLeft32(x[1]+x[13], 18)

		x[14] ^= bits.RotateLeft32(x[10]+x[6], 7)
		x[2] ^= bits.RotateLeft32(x[14]+x[10], 9)
		x[6] ^= bits.RotateLeft32(x[2]+x[14], 13)
		x[10] ^= bits.RotateLeft32(x[6]+x[2], 18)

		x[3] ^= bits.RotateLeft32(x[15]+x[11], 7)
		x[7] ^= bits.RotateLeft32(x[3]+x[15], 9)
		x[11] ^= bits.RotateLeft32(x[7]+x[3], 13)
		x[15] ^= bits.RotateLeft32(x[11]+x[7], 18)

		x[1] ^= bits.RotateLeft32(x[0]+x[3], 7)
		x[2] ^= bits.RotateLeft32(x[1]+x[0], 9)
		x[3] ^= bits.RotateLeft32(x[2]+x[1], 13)
		x[0] ^= bits.RotateLeft32(x[3]+x[2], 18)

		x[6] ^= bits.RotateLeft32(x[5]+x[4], 7)
		x[7] ^= bits.RotateLeft32(x[6]+x[5], 9)
		x[4] ^= bits.RotateLeft32(x[7]+x[6], 13)
		x[5] ^= bits.RotateLeft32(x[4]+x[7], 18)

		x[11] ^= bits.RotateLeft32(x[10]+x[9], 7)
		x[8] ^= bits.RotateLeft32(x[11]+x[10], 9)
		x[9] ^= bits.RotateLeft32(x[8]+x[11], 13)
		x[10] ^= bits.RotateLeft32(x[9]+x[8], 18)

		x[12] ^= bits.RotateLeft32(x[15]+x[14], 7)
		x[13] ^= bits.RotateLeft32(x[12]+x[15], 9)
		x[14] ^= bits.RotateLeft32(x[13]+x[12], 13)
		x[15] ^= bits.RotateLeft32(x[14]+x[13], 18)
	}
	for i := 0; i < 16; i++ {
		b[i] += x[i]
	}
}

func blockMixR1(x *[32]uint32) {
	var t [16]uint32
	for i := 0; i < 16; i++ {
		t[i] = x[16+i] ^ x[i]
	}
	salsa208(&t)
	y0 := t
	for i := 0; i < 16; i++ {
		t[i] = y0[i] ^ x[16+i]
	}
	salsa208(&t)
	copy(x[:16], y0[:])
	copy(x[16:], t[:])
}

func pbkdf2SingleIterBlock(password, salt []byte, blockIdx uint32, dst []byte) {
	mac := hmac.New(sha256.New, password)
	mac.Write(salt)
	var idxBytes [4]byte
	binary.BigEndian.PutUint32(idxBytes[:], blockIdx)
	mac.Write(idxBytes[:])
	sum := mac.Sum(nil)
	copy(dst, sum)
}

// Scrypt1024Pooled computes Scrypt(header, header, N=1024, r=1, p=1, dkLen=32)
// reusing a pooled 128 KiB ROMix scratchpad.
func Scrypt1024Pooled(header [80]byte) [32]byte {
	var bBytes [128]byte
	for i := uint32(0); i < 4; i++ {
		pbkdf2SingleIterBlock(header[:], header[:], i+1, bBytes[i*32:(i+1)*32])
	}

	var x [32]uint32
	for i := 0; i < 32; i++ {
		x[i] = binary.LittleEndian.Uint32(bBytes[i*4 : (i+1)*4])
	}

	v := scratchPool.Get().(*[1024][32]uint32)
	defer scratchPool.Put(v)

	for i := 0; i < 1024; i++ {
		v[i] = x
		blockMixR1(&x)
	}
	for i := 0; i < 1024; i++ {
		j := x[16] & 1023
		for k := 0; k < 32; k++ {
			x[k] ^= v[j][k]
		}
		blockMixR1(&x)
	}

	for i := 0; i < 32; i++ {
		binary.LittleEndian.PutUint32(bBytes[i*4:(i+1)*4], x[i])
	}
	var out [32]byte
	pbkdf2SingleIterBlock(header[:], bBytes[:], 1, out[:])
	return out
}

// DigestHeader hashes an 80-byte header under the given canonical profile.
func DigestHeader(profile string, header [80]byte) ([32]byte, error) {
	switch profile {
	case "quai/sha256d-v1":
		return sha256d(header[:]), nil
	case "quai/scrypt-v1":
		return Scrypt1024Pooled(header), nil
	default:
		return [32]byte{}, fmt.Errorf("unsupported work profile: %s", profile)
	}
}

// ScoreFromDigest reads a 32-byte digest as an unsigned 256-bit little-endian integer.
func ScoreFromDigest(digest [32]byte) *big.Int {
	var be [32]byte
	for i := 0; i < 32; i++ {
		be[i] = digest[31-i]
	}
	return new(big.Int).SetBytes(be[:])
}

// Fingerprint computes the canonical @x402/work Stratum fingerprint:
// sha256(profile + "\0" + network + "\0" + candidateHeaderBytes).
func Fingerprint(profile, network string, header [80]byte) string {
	h := sha256.New()
	h.Write([]byte(profile))
	h.Write([]byte{0})
	h.Write([]byte(network))
	h.Write([]byte{0})
	h.Write(header[:])
	return "0x" + hex.EncodeToString(h.Sum(nil))
}

// Verify checks a solution against a template and expected amount, returning its score and canonical fingerprint.
func Verify(profile, network, amount string, w WorkTemplate, sol Solution) (score *big.Int, fingerprint string, err error) {
	target, err := TargetForAmount(amount)
	if err != nil {
		return nil, "", err
	}
	header, err := BuildHeader(w, sol)
	if err != nil {
		return nil, "", err
	}
	digest, err := DigestHeader(profile, header)
	if err != nil {
		return nil, "", err
	}
	score = ScoreFromDigest(digest)
	if score.Cmp(target) > 0 {
		return score, "", errors.New("invalid_work_target")
	}
	return score, Fingerprint(profile, network, header), nil
}
