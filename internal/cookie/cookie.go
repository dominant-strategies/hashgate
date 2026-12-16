package cookie

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"
)

type Claims struct {
	Aud      string `json:"aud"`
	Exp      int64  `json:"exp"`
	Iat      int64  `json:"iat"`
	GrantExp int64  `json:"gexp"`
	GrantID  string `json:"gid"`
	Seq      int    `json:"seq"`
	PowFP    string `json:"fp,omitempty"`
	IPNet    string `json:"ip,omitempty"`
	UA       string `json:"ua"`
	Tier     int    `json:"tier"`
}

type bucket struct {
	count       int
	windowStart int64
	totalCount  int
}

type Manager struct {
	Name                  string
	TTL                   time.Duration
	MaxGrantLifetime      time.Duration
	MaxRequestsPerMin     int
	MaxTotalGrantRequests int
	secret                []byte

	mu            sync.Mutex
	buckets       map[string]bucket
	prefixBuckets map[string]bucket
}

func NewManager(secret []byte, ttl time.Duration, maxReqPerMin int) *Manager {
	if len(secret) == 0 {
		secret = make([]byte, 32)
		_, _ = rand.Read(secret)
	}
	if ttl <= 0 {
		ttl = 10 * time.Minute
	}
	if maxReqPerMin <= 0 {
		maxReqPerMin = 240
	}
	return &Manager{
		Name:                  "x402_access",
		TTL:                   ttl,
		MaxGrantLifetime:      30 * time.Minute,
		MaxRequestsPerMin:     maxReqPerMin,
		MaxTotalGrantRequests: maxReqPerMin * 20,
		secret:                secret,
		buckets:               make(map[string]bucket),
		prefixBuckets:         make(map[string]bucket),
	}
}

// ClientIP uses the same trust boundary for reputation and prefix budgets.
func ClientIP(r *http.Request, trustProxyHeaders bool) string {
	raw := r.RemoteAddr
	if trustProxyHeaders {
		if xff := strings.TrimSpace(r.Header.Get("X-Forwarded-For")); xff != "" {
			raw = strings.TrimSpace(strings.Split(xff, ",")[0])
		}
	}
	host, _, err := net.SplitHostPort(raw)
	if err != nil {
		host = raw
	}
	ip := net.ParseIP(strings.TrimSpace(host))
	if ip == nil {
		return "local"
	}
	return ip.String()
}

// ClientPrefix extracts a /24 IPv4 or /56 IPv6 prefix for rate and session binding.
func ClientPrefix(r *http.Request, trustProxyHeaders bool) string {
	ip := net.ParseIP(ClientIP(r, trustProxyHeaders))
	if ip == nil {
		return "local"
	}
	if v4 := ip.To4(); v4 != nil {
		return (&net.IPNet{IP: v4.Mask(net.CIDRMask(24, 32)), Mask: net.CIDRMask(24, 32)}).String()
	}
	return (&net.IPNet{IP: ip.Mask(net.CIDRMask(56, 128)), Mask: net.CIDRMask(56, 128)}).String()
}

// CheckPrefixRate enforces a per-subnet (/24 or /56) request budget so attackers cannot bypass
// per-grant rate limits by omitting or dropping the x402_access cookie.
func (m *Manager) CheckPrefixRate(r *http.Request, trustProxyHeaders bool, nowUnix int64) (overLimit bool, count int, tierBump int) {
	pfx := ClientPrefix(r, trustProxyHeaders)
	m.mu.Lock()
	defer m.mu.Unlock()
	if len(m.prefixBuckets) > 4096 {
		for k, v := range m.prefixBuckets {
			if nowUnix-v.windowStart >= 60 {
				delete(m.prefixBuckets, k)
			}
		}
	}
	b := m.prefixBuckets[pfx]
	if nowUnix-b.windowStart >= 60 {
		b.count = 1
		b.windowStart = nowUnix
	} else {
		b.count++
	}
	m.prefixBuckets[pfx] = b
	half := m.MaxRequestsPerMin / 2
	if half < 10 {
		half = 10
	}
	bump := 0
	if b.count > half {
		bump = 1
	}
	return b.count > m.MaxRequestsPerMin, b.count, bump
}

func uaHash(ua string) string {
	sum := sha256.Sum256([]byte(ua))
	return hex.EncodeToString(sum[:6])
}

func (m *Manager) deriveGrantID(aud, proofFingerprint string) string {
	if proofFingerprint == "" {
		var b [8]byte
		_, _ = rand.Read(b[:])
		return hex.EncodeToString(b[:])
	}
	mac := hmac.New(sha256.New, m.secret)
	mac.Write([]byte("grant|" + aud + "|" + proofFingerprint))
	return hex.EncodeToString(mac.Sum(nil)[:8])
}

func (m *Manager) signB64(b64Payload string) string {
	mac := hmac.New(sha256.New, m.secret)
	mac.Write([]byte(b64Payload))
	return base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

func (m *Manager) encodeCookie(r *http.Request, claims Claims, nowUnix int64) *http.Cookie {
	raw, _ := json.Marshal(claims)
	b64 := base64.RawURLEncoding.EncodeToString(raw)
	val := b64 + "." + m.signB64(b64)
	maxAge := int(claims.Exp - nowUnix)
	if maxAge < 0 {
		maxAge = 0
	}
	return &http.Cookie{
		Name:     m.Name,
		Value:    val,
		Path:     "/",
		HttpOnly: true,
		Secure:   r.TLS != nil,
		SameSite: http.SameSiteLaxMode,
		MaxAge:   maxAge,
	}
}

// IssueGrant mints the initial x402_access session cookie bound to one settled proof fingerprint.
func (m *Manager) IssueGrant(r *http.Request, tier int, proofFingerprint string) *http.Cookie {
	return m.IssueShortGrant(r, tier, proofFingerprint, false)
}

func (m *Manager) IssueShortGrant(r *http.Request, tier int, proofFingerprint string, limited bool) *http.Cookie {
	now := time.Now()
	ceiling := m.MaxGrantLifetime
	if limited {
		ceiling = min(ceiling, time.Minute)
	}
	fpTag := proofFingerprint
	if len(fpTag) > 18 {
		fpTag = fpTag[:18]
	}
	aud := strings.ToLower(r.Host)
	claims := Claims{
		Aud:      aud,
		Iat:      now.Unix(),
		Exp:      now.Add(min(m.TTL, ceiling, 2*time.Minute)).Unix(),
		GrantExp: now.Add(ceiling).Unix(),
		GrantID:  m.deriveGrantID(aud, proofFingerprint),
		Seq:      0,
		PowFP:    fpTag,
		UA:       uaHash(r.UserAgent()),
		Tier:     tier,
	}
	if tier >= 2 {
		claims.IPNet = ClientPrefix(r, false)
	}
	return m.encodeCookie(r, claims, now.Unix())
}

// Renew extends an existing grant within its hard GrantExp ceiling while preserving
// the immutable GrantID (and its rate-limit quota) so renewals never mimic duplicate grants.
func (m *Manager) Renew(r *http.Request, prev Claims) (*http.Cookie, bool) {
	now := time.Now()
	newExp := now.Add(m.TTL).Unix()
	if prev.GrantExp > 0 && newExp > prev.GrantExp {
		newExp = prev.GrantExp
	}
	if newExp <= prev.Exp {
		return nil, false
	}
	next := prev
	next.Iat = now.Unix()
	next.Exp = newExp
	next.Seq = prev.Seq + 1
	return m.encodeCookie(r, next, now.Unix()), true
}

// Validate checks signature, expiry, bindings, and per-GrantID rate & total quotas.
func (m *Manager) Validate(r *http.Request) (valid bool, shouldRefresh bool, overQuota bool, claims Claims) {
	c, err := r.Cookie(m.Name)
	if err != nil || c.Value == "" {
		return false, false, false, Claims{}
	}
	parts := strings.Split(c.Value, ".")
	if len(parts) != 2 || parts[0] == "" || parts[1] == "" {
		return false, false, false, Claims{}
	}
	if !hmac.Equal([]byte(parts[1]), []byte(m.signB64(parts[0]))) {
		return false, false, false, Claims{}
	}
	raw, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil || json.Unmarshal(raw, &claims) != nil || claims.GrantID == "" {
		return false, false, false, Claims{}
	}
	now := time.Now().Unix()
	if claims.Exp <= now || (claims.GrantExp > 0 && claims.GrantExp <= now) || !strings.EqualFold(claims.Aud, r.Host) {
		return false, false, false, Claims{}
	}
	if claims.UA != uaHash(r.UserAgent()) {
		return false, false, false, Claims{}
	}
	if claims.IPNet != "" && claims.IPNet != ClientPrefix(r, false) {
		return false, false, false, Claims{}
	}

	m.mu.Lock()
	if len(m.buckets) > 4096 {
		for k, v := range m.buckets {
			if now-v.windowStart >= 600 {
				delete(m.buckets, k)
			}
		}
	}
	b := m.buckets[claims.GrantID]
	if now-b.windowStart >= 60 {
		b.count = 1
		b.windowStart = now
	} else {
		b.count++
	}
	b.totalCount++
	m.buckets[claims.GrantID] = b
	exceeded := b.count > m.MaxRequestsPerMin || (m.MaxTotalGrantRequests > 0 && b.totalCount > m.MaxTotalGrantRequests)
	m.mu.Unlock()
	if exceeded {
		return false, false, true, claims
	}

	lifetime := claims.Exp - claims.Iat
	remaining := claims.Exp - now
	canExtend := b.totalCount >= 3 && claims.Exp < claims.GrantExp
	return true, canExtend && lifetime > 0 && remaining <= lifetime/5, false, claims
}

type AppSessionClaims struct {
	Sub string `json:"sub"`
	Aud string `json:"aud"`
	Iat int64  `json:"iat"`
	Exp int64  `json:"exp"`
}

// SignAppSessionAssertion creates an HMAC-signed app-session assertion for verified trusted-capacity priority.
func SignAppSessionAssertion(secret []byte, sub, aud string, nowUnix, ttlSec int64) string {
	raw, _ := json.Marshal(AppSessionClaims{
		Sub: sub,
		Aud: strings.ToLower(aud),
		Iat: nowUnix,
		Exp: nowUnix + ttlSec,
	})
	b64 := base64.RawURLEncoding.EncodeToString(raw)
	mac := hmac.New(sha256.New, secret)
	mac.Write([]byte("appsess|" + b64))
	return b64 + "." + base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

// VerifyAppSessionAssertion cryptographically validates an app-session cookie or trusted upstream assertion.
func VerifyAppSessionAssertion(secret []byte, token, expectedHost string, nowUnix int64) (AppSessionClaims, bool) {
	if len(secret) < 32 || token == "" {
		return AppSessionClaims{}, false
	}
	parts := strings.Split(strings.TrimSpace(token), ".")
	if len(parts) != 2 || parts[0] == "" || parts[1] == "" {
		return AppSessionClaims{}, false
	}
	mac := hmac.New(sha256.New, secret)
	mac.Write([]byte("appsess|" + parts[0]))
	expectedSig := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	if !hmac.Equal([]byte(parts[1]), []byte(expectedSig)) {
		return AppSessionClaims{}, false
	}
	raw, err := base64.RawURLEncoding.DecodeString(parts[0])
	var claims AppSessionClaims
	if err != nil || json.Unmarshal(raw, &claims) != nil {
		return AppSessionClaims{}, false
	}
	if claims.Sub == "" || !strings.EqualFold(claims.Aud, expectedHost) || claims.Exp <= nowUnix {
		return AppSessionClaims{}, false
	}
	return claims, true
}
