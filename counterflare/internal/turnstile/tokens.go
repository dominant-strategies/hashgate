package turnstile

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"strings"
	"sync"
	"time"
)

type TokenClaims struct {
	Host      string `json:"host"`
	GrantID   string `json:"gid"`
	ProofFP   string `json:"fp"`
	IssuedAt  int64  `json:"iat"`
	ExpiresAt int64  `json:"exp"`
}

// Verifier mints and atomically consumes one-time x402_verify form tokens
// generated when <counterflare-verify> settles an HTTP 402 proof.
type Verifier struct {
	TTL    time.Duration
	secret []byte

	mu    sync.Mutex
	spent map[string]int64
}

func NewVerifier(secret []byte, ttl time.Duration) *Verifier {
	if len(secret) == 0 {
		secret = make([]byte, 32)
		_, _ = rand.Read(secret)
	}
	if ttl <= 0 {
		ttl = 5 * time.Minute
	}
	return &Verifier{
		TTL:    ttl,
		secret: secret,
		spent:  make(map[string]int64),
	}
}

func (v *Verifier) signB64(b64Payload string) string {
	mac := hmac.New(sha256.New, v.secret)
	mac.Write([]byte(b64Payload))
	return base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

func (v *Verifier) Mint(host, proofFP string, now time.Time) string {
	var b [8]byte
	_, _ = rand.Read(b[:])
	claims := TokenClaims{
		Host:      strings.ToLower(host),
		GrantID:   hex.EncodeToString(b[:]),
		ProofFP:   proofFP,
		IssuedAt:  now.Unix(),
		ExpiresAt: now.Add(v.TTL).Unix(),
	}
	raw, _ := json.Marshal(claims)
	b64 := base64.RawURLEncoding.EncodeToString(raw)
	return b64 + "." + v.signB64(b64)
}

func (v *Verifier) Consume(token, expectedHost string, now time.Time) (TokenClaims, bool, string) {
	parts := strings.Split(strings.TrimSpace(token), ".")
	if len(parts) != 2 || parts[0] == "" || parts[1] == "" {
		return TokenClaims{}, false, "malformed_token"
	}
	if !hmac.Equal([]byte(parts[1]), []byte(v.signB64(parts[0]))) {
		return TokenClaims{}, false, "invalid_signature"
	}
	raw, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return TokenClaims{}, false, "malformed_token"
	}
	var claims TokenClaims
	if json.Unmarshal(raw, &claims) != nil || claims.GrantID == "" {
		return TokenClaims{}, false, "invalid_claims"
	}
	nowUnix := now.Unix()
	if claims.ExpiresAt <= nowUnix {
		return TokenClaims{}, false, "token_expired"
	}
	if expectedHost != "" && !strings.EqualFold(claims.Host, expectedHost) {
		return TokenClaims{}, false, "host_mismatch"
	}

	v.mu.Lock()
	defer v.mu.Unlock()
	for k, exp := range v.spent {
		if exp <= nowUnix {
			delete(v.spent, k)
		}
	}
	if _, exists := v.spent[claims.GrantID]; exists {
		return TokenClaims{}, false, "token_already_spent"
	}
	v.spent[claims.GrantID] = claims.ExpiresAt + 30
	return claims, true, ""
}
