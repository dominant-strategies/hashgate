package proxy

import (
	"bytes"
	"crypto/rand"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"io"
	"math/big"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"path"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/dominant-strategies/hashgate/embedded"
	"github.com/dominant-strategies/hashgate/internal/adaptive"
	"github.com/dominant-strategies/hashgate/internal/apishield"
	"github.com/dominant-strategies/hashgate/internal/bot"
	"github.com/dominant-strategies/hashgate/internal/cookie"
	"github.com/dominant-strategies/hashgate/internal/dashboard"
	"github.com/dominant-strategies/hashgate/internal/replay"
	"github.com/dominant-strategies/hashgate/internal/turnstile"
	"github.com/dominant-strategies/hashgate/internal/verifier"
	"github.com/dominant-strategies/hashgate/internal/waf"
	"github.com/dominant-strategies/hashgate/internal/waitingroom"
	"github.com/dominant-strategies/hashgate/issuer"
)

type Config struct {
	OwnerID                string
	OriginURL              *url.URL
	Network                string
	PayTo                  string
	WalletPath             string
	AdminToken             string
	AllowRemoteAdmin       bool
	PublicStats            bool
	TrustProxyHeaders      bool
	VerifyGoodBots         bool
	AppSessionCookie       string
	AppSessionSecret       []byte
	InteractiveAPIPrefixes []string
	MeteredAPIPrefixes     []string
	AIPrefixes             []string
	AICostUSD              float64
	ExpressOnlyAPI         bool
	StratumAddr            string
	Profile                string
	BaseAmount             uint64
	ExpressBaseAmount      uint64
	ChannelBasePriceWei    string
	Mode                   string
	SurgePolicy            string
	Enforcement            string
	SessionTTL             time.Duration
	WAFEnabled             bool
	MaxOriginConcurrent    int64
	ExpressReserveSlots    int64
	TrustedReserveSlots    int64
	MaxBodyBytes           int64
	BypassPrefixes         []string
	FastLaneSecret         []byte
}

type EventRecord struct {
	Time   string `json:"time"`
	Method string `json:"method"`
	Path   string `json:"path"`
	Action string `json:"action"`
	Detail string `json:"detail,omitempty"`
}

type ShieldHandler struct {
	cfg              Config
	adminToken       string
	appSessionSecret []byte
	channelBasePrice *big.Int
	fastLaneSecret   []byte
	upstream         http.Handler
	adaptive         *adaptive.Controller
	admission        admission
	cookies          *cookie.Manager
	replay           replay.Store
	issuer           *issuer.Issuer
	turnstile        *turnstile.Verifier
	bots             *bot.Scorer
	waf              *waf.Engine
	waitRoom         *waitingroom.Room
	verifySem        chan struct{}

	mu                    sync.RWMutex
	enforcement           string
	bypassPrefixes        []string
	channelReserved       map[string]*big.Int
	recentEvents          []EventRecord
	challengesIssued      atomic.Int64
	proofsSettled         atomic.Int64
	expressSettled        atomic.Int64
	replaysBlocked        atomic.Int64
	cookiePasses          atomic.Int64
	trustedSessionPasses  atomic.Int64
	formsVerified         atomic.Int64
	wafBlocked            atomic.Int64
	rateLimited           atomic.Int64
	observeWouldChallenge atomic.Int64
}

func NewShieldHandler(cfg Config, upstream http.Handler) *ShieldHandler {
	appSec := cfg.AppSessionSecret
	if len(appSec) == 0 {
		if envSec := os.Getenv("HASHGATE_APP_SESSION_SECRET"); envSec != "" {
			appSec = []byte(envSec)
		}
	}
	if cfg.AppSessionCookie != "" && len(appSec) < 32 {
		panic("hashgate: AppSessionSecret (>= 32 bytes) is required when AppSessionCookie is configured")
	}

	if cfg.OwnerID == "" {
		cfg.OwnerID = "pop-local-01"
	}
	if cfg.Network == "" {
		cfg.Network = "quai:9"
	}
	if cfg.Profile == "" {
		cfg.Profile = "quai/scrypt-v1"
	}
	if cfg.BaseAmount == 0 {
		cfg.BaseAmount = 1024
	}
	if cfg.ExpressBaseAmount == 0 {
		cfg.ExpressBaseAmount = 65536
	}
	if cfg.Mode == "" {
		cfg.Mode = "always"
	}
	if cfg.SurgePolicy == "" {
		cfg.SurgePolicy = "queue"
	}
	if cfg.Enforcement == "" {
		cfg.Enforcement = "enforce"
	}
	if len(cfg.MeteredAPIPrefixes) == 0 {
		cfg.MeteredAPIPrefixes = []string{"/api/"}
	}
	if cfg.AIPrefixes == nil {
		cfg.AIPrefixes = strings.Split(DefaultAIPrefixes, ",")
	}
	paths, err := ParseAIPrefixes(strings.Join(cfg.AIPrefixes, ","), cfg.AICostUSD)
	if err != nil {
		panic(err)
	}
	cfg.AIPrefixes = paths
	if cfg.MaxBodyBytes <= 0 {
		cfg.MaxBodyBytes = 10 << 20
	}
	chanPrice, ok := new(big.Int).SetString(strings.TrimSpace(cfg.ChannelBasePriceWei), 10)
	if !ok || chanPrice.Sign() <= 0 {
		chanPrice, _ = new(big.Int).SetString("1000000000000000", 10)
	}
	fastSecret := cfg.FastLaneSecret
	if len(fastSecret) == 0 {
		fastSecret = make([]byte, 32)
		_, _ = rand.Read(fastSecret)
	}
	adminTok := strings.TrimSpace(cfg.AdminToken)
	if adminTok == "" {
		adminTok = strings.TrimSpace(os.Getenv("HASHGATE_ADMIN_TOKEN"))
	}
	if adminTok == "" {
		var rnd [24]byte
		_, _ = rand.Read(rnd[:])
		adminTok = hex.EncodeToString(rnd[:])
	}

	if upstream == nil && cfg.OriginURL != nil {
		targetBase := *cfg.OriginURL
		rp := httputil.NewSingleHostReverseProxy(&targetBase)
		origDirector := rp.Director
		rp.Director = func(req *http.Request) {
			origDirector(req)
			req.Host = targetBase.Host
			req.Header.Del("Payment-Signature")
			req.Header.Del("Early-Data")
			if !cfg.TrustProxyHeaders {
				req.Header.Del("X-JA4-Fingerprint")
				req.Header.Del("X-ASN-Type")
				req.Header.Del("X-HashGate-Verified-Session")
			}
		}
		rp.ErrorHandler = func(rw http.ResponseWriter, _ *http.Request, _ error) {
			rw.Header().Set("Content-Type", "application/json; charset=utf-8")
			rw.Header().Set("Cache-Control", "no-store")
			rw.WriteHeader(http.StatusBadGateway)
			_ = json.NewEncoder(rw).Encode(map[string]any{"error": "bad_gateway", "detail": "upstream_unreachable"})
		}
		upstream = rp
	}

	iss := issuer.NewIssuerWithWalletFile(cfg.OwnerID, cfg.PayTo, cfg.WalletPath, cfg.StratumAddr)
	cfg.PayTo = iss.PayTo

	scorer := bot.NewScorer(cfg.VerifyGoodBots)
	scorer.TrustProxyHeaders = cfg.TrustProxyHeaders

	ctrl := adaptive.NewController(cfg.OwnerID, cfg.BaseAmount, 15, cfg.Mode)
	ctrl.ExpressBaseAmount = cfg.ExpressBaseAmount

	er := int64(-1)
	if cfg.ExpressReserveSlots > 0 {
		er = cfg.ExpressReserveSlots
	}
	tr := int64(-1)
	if cfg.TrustedReserveSlots > 0 {
		tr = cfg.TrustedReserveSlots
	}

	return &ShieldHandler{
		cfg:              cfg,
		adminToken:       adminTok,
		appSessionSecret: appSec,
		channelBasePrice: chanPrice,
		fastLaneSecret:   fastSecret,
		upstream:         upstream,
		adaptive:         ctrl,
		admission:        admission{pressure: adaptive.NewPressure()},
		cookies:          cookie.NewManager(nil, cfg.SessionTTL, 240),
		replay:           replay.NewMemoryStore(),
		issuer:           iss,
		turnstile:        turnstile.NewVerifier(nil, 5*time.Minute),
		bots:             scorer,
		waf:              waf.NewEngine(cfg.WAFEnabled),
		waitRoom:         waitingroom.NewRoomWithReserves(cfg.MaxOriginConcurrent, er, tr),
		verifySem:        make(chan struct{}, 32),
		enforcement:      cfg.Enforcement,
		bypassPrefixes:   append([]string{}, cfg.BypassPrefixes...),
		channelReserved:  make(map[string]*big.Int),
	}
}

func (s *ShieldHandler) AdminToken() string     { return s.adminToken }
func (s *ShieldHandler) PayTo() string          { return s.cfg.PayTo }
func (s *ShieldHandler) AutoGeneratedKey() bool { return s.issuer.AutoGeneratedKey }
func (s *ShieldHandler) WalletPath() string     { return s.issuer.WalletPath }

func (s *ShieldHandler) HandleReplayStateLoss() uint64 {
	newGen := s.adaptive.InvalidateOnStateLoss()
	s.issuer.RotateGeneration(newGen)
	return newGen
}

func (s *ShieldHandler) logEvent(method, reqPath, action, detail string) {
	if len(reqPath) > 160 {
		reqPath = reqPath[:160]
	}
	if len(detail) > 160 {
		detail = detail[:160]
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	ev := EventRecord{
		Time:   time.Now().Format("15:04:05"),
		Method: method,
		Path:   reqPath,
		Action: action,
		Detail: detail,
	}
	s.recentEvents = append([]EventRecord{ev}, s.recentEvents...)
	if len(s.recentEvents) > 25 {
		s.recentEvents = s.recentEvents[:25]
	}
}

type resourceInfo struct {
	URL         string `json:"url"`
	Description string `json:"description,omitempty"`
	MimeType    string `json:"mimeType,omitempty"`
}

type offerExtra struct {
	Name            string              `json:"name"`
	Version         string              `json:"version"`
	Lane            string              `json:"lane,omitempty"`
	SettlementMode  string              `json:"settlementMode,omitempty"`
	OnChainFunded   *bool               `json:"onChainFunded,omitempty"`
	Profile         string              `json:"profile,omitempty"`
	Epoch           int64               `json:"epoch,omitempty"`
	ExpiresAt       int64               `json:"expiresAt,omitempty"`
	OfferToken      string              `json:"offerToken,omitempty"`
	Job             *issuer.JobSnapshot `json:"job,omitempty"`
	AuthorizedPopID string              `json:"authorizedPopId,omitempty"`
}

type paymentRequirements struct {
	Scheme            string     `json:"scheme"`
	Network           string     `json:"network"`
	Asset             string     `json:"asset"`
	Amount            string     `json:"amount"`
	PayTo             string     `json:"payTo"`
	MaxTimeoutSeconds int        `json:"maxTimeoutSeconds"`
	Extra             offerExtra `json:"extra"`
}

type paymentRequired struct {
	X402Version int                   `json:"x402Version"`
	Error       string                `json:"error,omitempty"`
	Resource    resourceInfo          `json:"resource"`
	Accepts     []paymentRequirements `json:"accepts"`
}

type paymentPayload struct {
	X402Version int                 `json:"x402Version"`
	Resource    *resourceInfo       `json:"resource,omitempty"`
	Accepted    paymentRequirements `json:"accepted"`
	Payload     struct {
		Solution verifier.Solution `json:"solution"`
		Voucher  struct {
			ChannelID string `json:"channelId"`
			CumAmount string `json:"cumAmount"`
			Signature string `json:"signature"`
		} `json:"voucher"`
	} `json:"payload"`
}

func encodeB64JSON(v any) string {
	raw, _ := json.Marshal(v)
	return base64.StdEncoding.EncodeToString(raw)
}

func fullRequestURL(r *http.Request) string {
	scheme := "http"
	if r.TLS != nil || r.Header.Get("X-Forwarded-Proto") == "https" {
		scheme = "https"
	}
	q := ""
	if r.URL.RawQuery != "" {
		q = "?" + r.URL.RawQuery
	}
	return scheme + "://" + r.Host + r.URL.Path + q
}

func prefersHTML(r *http.Request) bool {
	accept := r.Header.Get("Accept")
	return r.Method == http.MethodGet && strings.Contains(accept, "text/html") && !strings.Contains(accept, "application/json")
}

func normalizeRequestPath(rawPath string) (string, bool) {
	if rawPath == "" {
		return "/", true
	}
	lower := strings.ToLower(rawPath)
	if strings.ContainsRune(rawPath, '\x00') || strings.Contains(lower, "%00") {
		return "", false
	}
	replacer := strings.NewReplacer(
		"%2e", ".", "%2E", ".",
		"%2f", "/", "%2F", "/",
		"%5c", "/", "%5C", "/",
		"\\", "/",
	)
	decoded := replacer.Replace(rawPath)
	trailing := len(decoded) > 1 && strings.HasSuffix(decoded, "/")
	clean := path.Clean("/" + decoded)
	if !strings.HasPrefix(clean, "/") {
		clean = "/" + clean
	}
	if trailing && clean != "/" && !strings.HasSuffix(clean, "/") {
		clean += "/"
	}
	return clean, true
}

func isLoopbackRemote(remoteAddr string) bool {
	host, _, err := net.SplitHostPort(remoteAddr)
	if err != nil {
		host = remoteAddr
	}
	ip := net.ParseIP(strings.TrimSpace(host))
	return ip != nil && ip.IsLoopback()
}

func (s *ShieldHandler) verifyAdminAuth(r *http.Request) (ok bool, status int, errCode string) {
	if !s.cfg.AllowRemoteAdmin && !isLoopbackRemote(r.RemoteAddr) {
		return false, http.StatusForbidden, "admin_loopback_only"
	}
	authHdr := strings.TrimSpace(r.Header.Get("Authorization"))
	tok := ""
	if len(authHdr) >= 7 && strings.EqualFold(authHdr[:7], "Bearer ") {
		tok = strings.TrimSpace(authHdr[7:])
	} else {
		tok = strings.TrimSpace(r.Header.Get("X-HashGate-Admin-Token"))
	}
	if len(tok) != len(s.adminToken) || subtle.ConstantTimeCompare([]byte(tok), []byte(s.adminToken)) != 1 {
		return false, http.StatusUnauthorized, "admin_unauthorized"
	}
	return true, http.StatusOK, ""
}

func (s *ShieldHandler) verifyAppSession(r *http.Request, nowUnix int64) bool {
	if len(s.appSessionSecret) < 32 {
		return false
	}
	tok := ""
	if s.cfg.AppSessionCookie != "" {
		if c, err := r.Cookie(s.cfg.AppSessionCookie); err == nil {
			tok = c.Value
		}
	}
	if tok == "" && s.cfg.TrustProxyHeaders {
		tok = strings.TrimSpace(r.Header.Get("X-HashGate-Verified-Session"))
	}
	_, ok := cookie.VerifyAppSessionAssertion(s.appSessionSecret, tok, r.Host, nowUnix)
	return ok
}

func (s *ShieldHandler) channelAmountForTier(tier int) *big.Int {
	if tier < 0 {
		tier = 0
	}
	if tier > s.adaptive.MaxExpressTier {
		tier = s.adaptive.MaxExpressTier
	}
	return new(big.Int).Lsh(s.channelBasePrice, uint(tier))
}

func (s *ShieldHandler) classifyRoute(cleanPath string) string {
	if cleanPath == "/favicon.ico" || cleanPath == "/robots.txt" {
		return "public_static"
	}
	s.mu.RLock()
	for _, p := range s.bypassPrefixes {
		if strings.HasPrefix(p, "=") {
			if cleanPath == p[1:] {
				s.mu.RUnlock()
				return "public_static"
			}
		} else if strings.HasPrefix(cleanPath, p) {
			s.mu.RUnlock()
			return "public_static"
		}
	}
	s.mu.RUnlock()

	for _, p := range s.cfg.InteractiveAPIPrefixes {
		if strings.HasPrefix(cleanPath, p) {
			return "interactive_app"
		}
	}
	if s.isAI(cleanPath) {
		return "metered_api"
	}
	for _, p := range s.cfg.MeteredAPIPrefixes {
		if strings.HasPrefix(cleanPath, p) || strings.Contains(cleanPath, p) {
			return "metered_api"
		}
	}
	return "interactive_app"
}

func (s *ShieldHandler) buildChallenge(r *http.Request, now time.Time, routeKey, routeClass string, stdTier int, errReason string) paymentRequired {
	epoch := s.adaptive.CurrentEpoch(now)
	expTier := s.adaptive.CurrentExpressTier(now)
	if routeClass != "metered_api" {
		stdTier = min(2, stdTier)
	}
	stdAmt := s.adaptive.StandardAmountForTier(stdTier)
	expWorkAmt := s.adaptive.ExpressAmountForTier(s.issuer.LiveStratumAmount(), expTier)
	chanAmt := s.channelAmountForTier(expTier).String()
	job := s.issuer.CurrentJob(now)

	var accepts []paymentRequirements
	allowStd := !(routeClass == "metered_api" && s.cfg.ExpressOnlyAPI) &&
		!(s.cfg.SurgePolicy == "express-only" && s.waitRoom.Active() >= s.waitRoom.StandardSlotLimit)

	if allowStd {
		stdTok := s.adaptive.SignOfferToken(adaptive.OfferFields{
			Lane: "standard", Scheme: "work", RouteKey: routeKey, Method: r.Method,
			Epoch: epoch, Amount: stdAmt, JobID: job.ID, ExpiresAt: job.ExpiresAt,
		})
		accepts = append(accepts, paymentRequirements{
			Scheme: "work", Network: s.cfg.Network, Asset: "hash", Amount: stdAmt,
			PayTo: s.cfg.PayTo, MaxTimeoutSeconds: 30,
			Extra: offerExtra{
				Name: "x402-work", Version: "1", Lane: "standard", Profile: s.cfg.Profile,
				Epoch: epoch, ExpiresAt: job.ExpiresAt, OfferToken: stdTok, Job: &job,
			},
		})
	}

	expTok := s.adaptive.SignOfferToken(adaptive.OfferFields{
		Lane: "express", Scheme: "work", RouteKey: routeKey, Method: r.Method,
		Epoch: epoch, Amount: expWorkAmt, JobID: job.ID, ExpiresAt: job.ExpiresAt,
	})
	accepts = append(accepts, paymentRequirements{
		Scheme: "work", Network: s.cfg.Network, Asset: "hash", Amount: expWorkAmt,
		PayTo: s.cfg.PayTo, MaxTimeoutSeconds: 30,
		Extra: offerExtra{
			Name: "x402-work", Version: "1", Lane: "express", Profile: s.cfg.Profile,
			Epoch: epoch, ExpiresAt: job.ExpiresAt, OfferToken: expTok, Job: &job,
		},
	})

	chanExp := now.Unix() + 60
	chanTok := s.adaptive.SignOfferToken(adaptive.OfferFields{
		Lane: "express", Scheme: "channel", RouteKey: routeKey, Method: r.Method,
		Epoch: epoch, Amount: chanAmt, JobID: "channel", ExpiresAt: chanExp,
	})
	notOnChain := false
	accepts = append(accepts, paymentRequirements{
		Scheme: "channel", Network: "local-hmac", Asset: "QUAI-LOCAL-VOUCHER", Amount: chanAmt,
		PayTo: s.cfg.PayTo, MaxTimeoutSeconds: 60,
		Extra: offerExtra{
			Name: "hashgate-local-hmac-voucher", Version: "1", Lane: "express",
			SettlementMode: "local-hmac-simulation", OnChainFunded: &notOnChain,
			AuthorizedPopID: s.cfg.OwnerID, Epoch: epoch, ExpiresAt: chanExp, OfferToken: chanTok,
		},
	})

	mime := "text/html"
	if routeClass == "metered_api" {
		mime = "application/json"
	}
	return paymentRequired{
		X402Version: 2,
		Error:       errReason,
		Resource: resourceInfo{
			URL:         fullRequestURL(r),
			Description: r.Host + r.URL.Path,
			MimeType:    mime,
		},
		Accepts: accepts,
	}
}

func (s *ShieldHandler) serveHold(w http.ResponseWriter, r *http.Request, now time.Time, routeClass string) {
	pos := s.waitRoom.IssueOrRefreshTicket(w, r, now)
	routeKey := strings.ToLower(r.Host) + ":" + r.URL.Path
	tier := s.history(r, routeClass, now, 0) + requestTier(routeClass, s.bots.Assess(r), 0)
	ch := s.buildChallenge(r, now, routeKey, routeClass, tier, "waiting_room_express_bypass_available")
	rawJSON, _ := json.Marshal(ch)
	s.logEvent(r.Method, r.URL.Path, "waiting_room", "origin_at_capacity")
	waitingroom.ServeHoldPage(w, r, pos, s.waitRoom.Active(), s.waitRoom.StandardSlotLimit, s.waitRoom.MaxConcurrent, s.waitRoom.ExpressBypassAvailable(), encodeB64JSON(ch), string(rawJSON))
}

func (s *ShieldHandler) proxyWithLease(w http.ResponseWriter, r *http.Request, routeClass, priority string, held *waitingroom.SlotLease) {
	lease := held
	if lease == nil {
		lease = s.waitRoom.AcquireAtomically(r, priority, time.Now())
	}
	if !lease.Admitted {
		s.serveHold(w, r, time.Now(), routeClass)
		return
	}
	defer lease.Release()

	if lease.ClearQueueCookie {
		http.SetCookie(w, &http.Cookie{Name: "x402_queue", Value: "", Path: "/", MaxAge: -1, HttpOnly: true, SameSite: http.SameSiteLaxMode})
	}
	if lease.BypassedQueue {
		w.Header().Set("X-HashGate-Lane", "express-priority")
	}

	r.Body = http.MaxBytesReader(w, r.Body, s.cfg.MaxBodyBytes)
	if routeClass == "metered_api" && (r.Method == http.MethodPost || r.Method == http.MethodPut) {
		if ok, reason := apishield.ValidateRequest(r, apishield.RouteSchema{MaxBodyBytes: 1 << 20, RequireJSON: true}); !ok {
			s.logEvent(r.Method, r.URL.Path, "api_shield_reject", reason)
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			if reason == "payload_too_large" {
				w.WriteHeader(http.StatusRequestEntityTooLarge)
			} else {
				w.WriteHeader(http.StatusBadRequest)
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"error": reason})
			return
		}
	}

	if blocked, ruleID := s.waf.Inspect(r); blocked {
		s.wafBlocked.Add(1)
		s.logEvent(r.Method, r.URL.Path, "waf_block", ruleID)
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.WriteHeader(http.StatusForbidden)
		_ = json.NewEncoder(w).Encode(map[string]any{"error": "waf_blocked", "rule": ruleID})
		return
	}

	if s.upstream == nil {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.WriteHeader(http.StatusBadGateway)
		_ = json.NewEncoder(w).Encode(map[string]any{"error": "no_upstream_configured"})
		return
	}
	s.upstream.ServeHTTP(w, r)
}

func peekPaymentSignature(sig string) (payload paymentPayload, lane string, ok bool) {
	if len(sig) == 0 || len(sig) > 32768 {
		return paymentPayload{}, "", false
	}
	rawSig, err := base64.StdEncoding.DecodeString(sig)
	if err != nil || json.Unmarshal(rawSig, &payload) != nil || payload.X402Version != 2 {
		return paymentPayload{}, "", false
	}
	lane = "standard"
	if payload.Accepted.Scheme == "channel" || payload.Accepted.Extra.Lane == "express" {
		lane = "express"
	}
	return payload, lane, true
}

func (s *ShieldHandler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	defer func() {
		if rec := recover(); rec != nil {
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			w.WriteHeader(http.StatusInternalServerError)
			_ = json.NewEncoder(w).Encode(map[string]any{"error": "internal_proxy_error"})
		}
	}()

	rawURI := r.RequestURI
	if r.Method == http.MethodConnect ||
		(rawURI != "" && (!strings.HasPrefix(rawURI, "/") || strings.HasPrefix(rawURI, "//"))) ||
		r.URL.Scheme != "" || r.URL.Host != "" {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.WriteHeader(http.StatusBadRequest)
		_ = json.NewEncoder(w).Encode(map[string]any{"error": "invalid_request_target"})
		return
	}

	cleanPath, pathOK := normalizeRequestPath(r.URL.Path)
	if !pathOK {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.WriteHeader(http.StatusBadRequest)
		_ = json.NewEncoder(w).Encode(map[string]any{"error": "invalid_request_path"})
		return
	}
	r.URL.Path = cleanPath
	r.URL.RawPath = ""

	switch cleanPath {
	case "/.well-known/x402":
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"x402Version":           2,
			"product":               "hashgate",
			"version":               "1.0.0",
			"lanes":                 []string{"standard", "express"},
			"schemes":               []string{"work", "channel"},
			"voucherSettlementMode": "local-hmac-simulation",
			"onChainVoucherFunded":  false,
			"network":               s.cfg.Network,
			"profiles":              []string{s.cfg.Profile},
			"payTo":                 s.cfg.PayTo,
		})
		return
	case "/__hashgate/fetch.mjs", "/__x402/x402-fetch.mjs":
		w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
		w.Header().Set("Cache-Control", "public, max-age=300")
		_, _ = w.Write(embedded.FetchHelperJS)
		return
	case "/__hashgate/widget.js":
		w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
		w.Header().Set("Cache-Control", "public, max-age=300")
		_, _ = w.Write(embedded.WidgetJS)
		return
	case "/__hashgate/dashboard":
		if !s.cfg.AllowRemoteAdmin && !isLoopbackRemote(r.RemoteAddr) {
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			w.WriteHeader(http.StatusForbidden)
			_ = json.NewEncoder(w).Encode(map[string]any{"error": "admin_loopback_only"})
			return
		}
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Frame-Options", "DENY")
		w.Header().Set("Content-Security-Policy", "default-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-ancestors 'none'")
		_, _ = w.Write([]byte(dashboard.DashboardHTML))
		return
	case "/__hashgate/bot-inspect":
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		_ = json.NewEncoder(w).Encode(s.bots.Assess(r))
		return
	case "/__hashgate/challenge":
		now := time.Now()
		over, _, _ := s.cookies.CheckPrefixRate(r, s.cfg.TrustProxyHeaders, now.Unix())
		if over {
			s.rateLimited.Add(1)
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			w.Header().Set("Retry-After", "60")
			w.WriteHeader(http.StatusTooManyRequests)
			_ = json.NewEncoder(w).Encode(map[string]any{"error": "rate_limit_exceeded", "retryAfterSeconds": 60})
			return
		}
		routeKey := strings.ToLower(r.Host) + ":/__hashgate/challenge"
		sig := r.Header.Get("Payment-Signature")
		if sig == "" {
			s.issue402(w, r, now, routeKey, "interactive_app", 0, "")
			return
		}
		parsed, _, okEnv := peekPaymentSignature(sig)
		if !okEnv {
			s.issue402(w, r, now, routeKey, "interactive_app", 0, "invalid_work_payload")
			return
		}
		fp, _, ok := s.settleParsedSignature(w, r, parsed, now, routeKey, "interactive_app", 0, false)
		if !ok {
			return
		}
		tok := s.turnstile.Mint(r.Host, fp, now)
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		_ = json.NewEncoder(w).Encode(map[string]any{"ok": true, "token": tok})
		return
	case "/__hashgate/verify":
		if r.Method != http.MethodPost {
			w.WriteHeader(http.StatusMethodNotAllowed)
			return
		}
		var body struct {
			Token string `json:"token"`
		}
		_ = json.NewDecoder(io.LimitReader(r.Body, 65536)).Decode(&body)
		claims, ok, reason := s.turnstile.Consume(body.Token, r.Host, time.Now())
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		if !ok {
			w.WriteHeader(http.StatusBadRequest)
			_ = json.NewEncoder(w).Encode(map[string]any{"success": false, "error": reason})
			return
		}
		s.formsVerified.Add(1)
		s.logEvent("POST", "/__hashgate/verify", "form_verified", claims.GrantID)
		_ = json.NewEncoder(w).Encode(map[string]any{"success": true, "grantId": claims.GrantID, "proof": claims.ProofFP})
		return
	case "/__hashgate/admin":
		if r.Method != http.MethodPost {
			w.WriteHeader(http.StatusMethodNotAllowed)
			return
		}
		ok, status, errCode := s.verifyAdminAuth(r)
		if !ok {
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			w.WriteHeader(status)
			_ = json.NewEncoder(w).Encode(map[string]any{"error": errCode})
			return
		}
		if !strings.Contains(strings.ToLower(r.Header.Get("Content-Type")), "application/json") {
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			w.WriteHeader(http.StatusUnsupportedMediaType)
			_ = json.NewEncoder(w).Encode(map[string]any{"error": "json_content_type_required"})
			return
		}
		if orig := strings.TrimSpace(r.Header.Get("Origin")); orig != "" {
			ou, err := url.Parse(orig)
			if err != nil || !strings.EqualFold(ou.Host, r.Host) {
				w.Header().Set("Content-Type", "application/json; charset=utf-8")
				w.WriteHeader(http.StatusForbidden)
				_ = json.NewEncoder(w).Encode(map[string]any{"error": "cross_origin_admin_rejected"})
				return
			}
		}
		var cmd struct {
			Enforcement string `json:"enforcement"`
			AddBypass   string `json:"addBypass"`
		}
		if json.NewDecoder(io.LimitReader(r.Body, 65536)).Decode(&cmd) != nil {
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			w.WriteHeader(http.StatusBadRequest)
			_ = json.NewEncoder(w).Encode(map[string]any{"error": "invalid_json_body"})
			return
		}
		if cmd.AddBypass != "" {
			bp := strings.TrimSpace(cmd.AddBypass)
			if (!strings.HasPrefix(bp, "/") && !strings.HasPrefix(bp, "=/")) || bp == "/" || bp == "=/" || strings.Contains(bp, "..") {
				w.Header().Set("Content-Type", "application/json; charset=utf-8")
				w.WriteHeader(http.StatusBadRequest)
				_ = json.NewEncoder(w).Encode(map[string]any{"error": "root_or_traversal_bypass_forbidden"})
				return
			}
		}
		s.mu.Lock()
		if cmd.Enforcement == "observe" || cmd.Enforcement == "enforce" {
			s.enforcement = cmd.Enforcement
		}
		if cmd.AddBypass != "" {
			s.bypassPrefixes = append(s.bypassPrefixes, strings.TrimSpace(cmd.AddBypass))
		}
		enf := s.enforcement
		byp := append([]string{}, s.bypassPrefixes...)
		s.mu.Unlock()
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		_ = json.NewEncoder(w).Encode(map[string]any{"ok": true, "enforcement": enf, "bypassPrefixes": byp})
		return
	case "/__hashgate/stats", "/__x402/stats":
		authOK, status, errCode := s.verifyAdminAuth(r)
		if !s.cfg.PublicStats && !authOK {
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			w.WriteHeader(status)
			_ = json.NewEncoder(w).Encode(map[string]any{"error": errCode})
			return
		}
		now := time.Now()
		s.mu.RLock()
		enf := s.enforcement
		byp := append([]string{}, s.bypassPrefixes...)
		evs := append([]EventRecord{}, s.recentEvents...)
		s.mu.RUnlock()
		resp := map[string]any{
			"ownerId":               s.cfg.OwnerID,
			"storeGeneration":       s.adaptive.StoreGeneration(),
			"mode":                  s.cfg.Mode,
			"surgePolicy":           s.cfg.SurgePolicy,
			"enforcement":           enf,
			"profile":               s.cfg.Profile,
			"baseAmount":            s.cfg.BaseAmount,
			"expressBaseAmount":     s.cfg.ExpressBaseAmount,
			"payTo":                 s.cfg.PayTo,
			"autoGeneratedWallet":   s.issuer.AutoGeneratedKey,
			"currentTier":           s.adaptive.CurrentExpressTier(now),
			"expressTier":           s.adaptive.CurrentExpressTier(now),
			"challengesIssued":      s.challengesIssued.Load(),
			"proofsSettled":         s.proofsSettled.Load(),
			"expressSettled":        s.expressSettled.Load(),
			"replaysBlocked":        s.replaysBlocked.Load(),
			"cookiePasses":          s.cookiePasses.Load(),
			"trustedSessionPasses":  s.trustedSessionPasses.Load(),
			"formsVerified":         s.formsVerified.Load(),
			"wafBlocked":            s.wafBlocked.Load(),
			"rateLimited":           s.rateLimited.Load(),
			"waitingRoomQueued":     s.waitRoom.QueuedTotal(),
			"expressQueueBypasses":  s.waitRoom.ExpressBypasses(),
			"observeWouldChallenge": s.observeWouldChallenge.Load(),
			"sharesQueued":          s.issuer.SharesQueued(),
			"sharesAccepted":        s.issuer.SharesAccepted(),
		}
		if authOK {
			resp["bypassPrefixes"] = byp
			resp["recentEvents"] = evs
			resp["admission"] = s.admissionReport()
		}
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		_ = json.NewEncoder(w).Encode(resp)
		return
	case "/__hashgate/logout", "/__x402/logout":
		http.SetCookie(w, &http.Cookie{Name: s.cookies.Name, Value: "", Path: "/", MaxAge: -1, HttpOnly: true, SameSite: http.SameSiteLaxMode})
		http.SetCookie(w, &http.Cookie{Name: "x402_queue", Value: "", Path: "/", MaxAge: -1, HttpOnly: true, SameSite: http.SameSiteLaxMode})
		http.Redirect(w, r, "/", http.StatusFound)
		return
	}

	routeClass := s.classifyRoute(cleanPath)
	if routeClass == "public_static" {
		s.proxyWithLease(w, r, routeClass, "standard", nil)
		return
	}

	botRisk := s.bots.Assess(r)
	if botRisk.VerifiedBot != "" {
		w.Header().Set("X-HashGate-Crawler", botRisk.VerifiedBot)
		s.proxyWithLease(w, r, routeClass, "standard", nil)
		return
	}

	now := time.Now()
	overRate, _, rateBump := s.cookies.CheckPrefixRate(r, s.cfg.TrustProxyHeaders, now.Unix())
	routeKey := strings.ToLower(r.Host) + ":" + cleanPath
	initialTier := requestTier(routeClass, botRisk, rateBump)

	if r.Header.Get("Early-Data") == "1" && (r.Header.Get("Payment-Signature") != "" || (r.Method != http.MethodGet && r.Method != http.MethodHead)) {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.WriteHeader(http.StatusTooEarly)
		_ = json.NewEncoder(w).Encode(map[string]any{"error": "too_early_0rtt_rejected"})
		return
	}

	// Atomic acquire-BEFORE-settle: reserve origin slot before consuming proof or voucher
	if sig := r.Header.Get("Payment-Signature"); sig != "" {
		parsed, candLane, okEnv := peekPaymentSignature(sig)
		if !okEnv {
			s.issue402(w, r, now, routeKey, routeClass, initialTier, "invalid_work_payload")
			return
		}
		lease := s.waitRoom.AcquireAtomically(r, candLane, now)
		if !lease.Admitted {
			if candLane == "express" {
				w.Header().Set("Content-Type", "application/json; charset=utf-8")
				w.Header().Set("Retry-After", "2")
				w.WriteHeader(http.StatusServiceUnavailable)
				_ = json.NewEncoder(w).Encode(map[string]any{"error": "origin_at_hard_capacity_payment_not_charged"})
				return
			}
			if routeClass == "interactive_app" {
				fp, _, okSettle := s.settleParsedSignature(w, r, parsed, now, routeKey, routeClass, initialTier, lease.ClearQueueCookie)
				if !okSettle {
					return
				}
				http.SetCookie(w, s.issuePass(r, now, 0, fp))
			}
			s.serveHold(w, r, now, routeClass)
			return
		}

		transferred := false
		defer func() {
			if !transferred {
				lease.Release()
			}
		}()
		fp, lane, ok := s.settleParsedSignature(w, r, parsed, now, routeKey, routeClass, initialTier, lease.ClearQueueCookie)
		if !ok {
			return
		}
		if routeClass == "interactive_app" {
			tier := 0
			if lane == "express" {
				tier = 1
			}
			http.SetCookie(w, s.issuePass(r, now, tier, fp))
		}
		tag := fp
		if len(tag) > 14 {
			tag = tag[:14]
		}
		s.logEvent(r.Method, cleanPath, "settled_"+lane, tag)
		transferred = true
		s.proxyWithLease(w, r, routeClass, lane, lease)
		return
	}

	// Cryptographically verified app-session or trusted upstream assertion (never trusts mere cookie presence)
	if routeClass == "interactive_app" && s.verifyAppSession(r, now.Unix()) {
		s.trustedSessionPasses.Add(1)
		s.proxyWithLease(w, r, routeClass, "trusted", nil)
		return
	}

	cookieQuotaExceeded := false
	if routeClass == "interactive_app" {
		valid, refresh, overQuota, prevClaims := s.cookies.Validate(r)
		if valid {
			s.cookiePasses.Add(1)
			if refresh && initialTier == 0 && s.history(r, routeClass, now, 0) == 0 {
				if renewed, ok := s.cookies.Renew(r, prevClaims); ok {
					http.SetCookie(w, renewed)
					s.admission.earnedRenewals.Add(1)
				}
			}
			surgeAt := s.waitRoom.SurgeStartedAt()
			prio := "standard"
			if prevClaims.Tier >= 1 {
				prio = "express"
			} else if surgeAt > 0 && prevClaims.Iat < surgeAt {
				prio = "trusted"
			}
			s.proxyWithLease(w, r, routeClass, prio, nil)
			return
		}
		cookieQuotaExceeded = overQuota
	}

	if overRate {
		s.countDenied(r, routeClass)
		s.rateLimited.Add(1)
		s.logEvent(r.Method, cleanPath, "rate_limit_429", "prefix_budget_exceeded")
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Header().Set("Retry-After", "60")
		w.WriteHeader(http.StatusTooManyRequests)
		_ = json.NewEncoder(w).Encode(map[string]any{"error": "rate_limit_exceeded", "retryAfterSeconds": 60})
		return
	}

	s.mu.RLock()
	enf := s.enforcement
	s.mu.RUnlock()
	if enf == "observe" {
		s.observeWouldChallenge.Add(1)
		s.logEvent(r.Method, cleanPath, "observe_pass", "would_challenge_402")
		w.Header().Set("X-HashGate-Observe", "would-challenge")
		s.proxyWithLease(w, r, routeClass, "standard", nil)
		return
	}

	if cookieQuotaExceeded {
		s.rateLimited.Add(1)
		s.logEvent(r.Method, cleanPath, "rate_limit_429", "grant_quota_exceeded")
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Header().Set("Cache-Control", "private, no-store")
		w.WriteHeader(http.StatusTooManyRequests)
		_ = json.NewEncoder(w).Encode(map[string]any{"error": "grant_quota_exceeded"})
		return
	}
	if s.adaptive.ObserveStandardIngress(now) && routeClass == "interactive_app" && initialTier == 0 && s.history(r, routeClass, now, 0) == 0 {
		s.proxyWithLease(w, r, routeClass, "standard", nil)
		return
	}
	s.issue402(w, r, now, routeKey, routeClass, initialTier, "")
}

func (s *ShieldHandler) settleParsedSignature(w http.ResponseWriter, r *http.Request, payload paymentPayload, now time.Time, routeKey, routeClass string, initialTier int, queued bool) (string, string, bool) {
	acc := payload.Accepted

	// Local-HMAC Simulated Channel Voucher Settlement
	if acc.Scheme == "channel" && payload.Payload.Voucher.ChannelID != "" {
		v := payload.Payload.Voucher
		validNet := acc.Network == "local-hmac" || acc.Network == s.cfg.Network
		validAsset := acc.Asset == "QUAI-LOCAL-VOUCHER" || acc.Asset == "QUAI"
		if !validNet || !validAsset || !strings.EqualFold(acc.PayTo, s.cfg.PayTo) ||
			acc.Extra.AuthorizedPopID != s.cfg.OwnerID ||
			!apishield.VerifyFastLaneVoucher(s.fastLaneSecret, s.cfg.OwnerID, s.cfg.PayTo, v.ChannelID, v.CumAmount, v.Signature) {
			s.issue402(w, r, now, routeKey, routeClass, initialTier, "invalid_channel_voucher")
			return "", "", false
		}
		activeExpTier := s.adaptive.CurrentExpressTier(now)
		requiredPrice := s.channelAmountForTier(activeExpTier)
		offeredPrice, ok1 := new(big.Int).SetString(acc.Amount, 10)
		nextCum, ok2 := new(big.Int).SetString(v.CumAmount, 10)
		if !ok1 || !ok2 || offeredPrice.Cmp(requiredPrice) < 0 || nextCum.Sign() <= 0 {
			s.issue402(w, r, now, routeKey, routeClass, initialTier, "insufficient_channel_increment")
			return "", "", false
		}
		txID := "channel:" + v.ChannelID + ":" + nextCum.String()
		s.mu.Lock()
		prevCum := s.channelReserved[v.ChannelID]
		if prevCum == nil {
			prevCum = new(big.Int)
		}
		delta := new(big.Int).Sub(nextCum, prevCum)
		if delta.Cmp(requiredPrice) < 0 {
			s.mu.Unlock()
			s.issue402(w, r, now, routeKey, routeClass, initialTier, "insufficient_channel_increment")
			return "", "", false
		}
		if s.replay.Consume(txID, routeKey, now.Add(time.Hour)) != replay.Consumed {
			s.mu.Unlock()
			s.replaysBlocked.Add(1)
			s.issue402(w, r, now, routeKey, routeClass, initialTier, "invalid_channel_replayed")
			return "", "", false
		}
		s.channelReserved[v.ChannelID] = new(big.Int).Set(nextCum)
		s.mu.Unlock()

		s.proofsSettled.Add(1)
		s.expressSettled.Add(1)
		s.adaptive.RecordExpressSettlement(now)
		respHdr := encodeB64JSON(map[string]any{
			"success":     true,
			"transaction": txID,
			"network":     "local-hmac",
			"asset":       "QUAI-LOCAL-VOUCHER",
			"amount":      requiredPrice.String(),
			"extra": map[string]any{
				"scheme":          "channel",
				"lane":            "express",
				"settlementMode":  "local-hmac-simulation",
				"onChainFunded":   false,
				"ownerId":         s.cfg.OwnerID,
				"storeGeneration": s.adaptive.StoreGeneration(),
			},
		})
		w.Header().Set("Payment-Response", respHdr)
		return txID, "express", true
	}

	lane := "standard"
	if acc.Extra.Lane == "express" {
		lane = "express"
	}
	if acc.Extra.Job == nil || !strings.HasPrefix(acc.Extra.Job.ID, s.cfg.OwnerID+":") {
		s.issue402(w, r, now, routeKey, routeClass, initialTier, "invalid_work_stale")
		return "", "", false
	}
	storeGen, validOffer := s.adaptive.VerifyOfferToken(acc.Extra.OfferToken, adaptive.OfferFields{
		Lane:      lane,
		Scheme:    "work",
		RouteKey:  routeKey,
		Method:    r.Method,
		Epoch:     acc.Extra.Epoch,
		Amount:    acc.Amount,
		JobID:     acc.Extra.Job.ID,
		ExpiresAt: acc.Extra.ExpiresAt,
	}, now)
	if !validOffer || acc.Scheme != "work" || acc.Asset != "hash" || acc.Network != s.cfg.Network ||
		!strings.EqualFold(acc.PayTo, s.cfg.PayTo) || acc.Extra.Name != "x402-work" ||
		acc.Extra.Version != "1" || acc.Extra.Profile != s.cfg.Profile {
		s.issue402(w, r, now, routeKey, routeClass, initialTier, "invalid_work_stale")
		return "", "", false
	}
	jobSnap, ok := s.issuer.LookupJob(acc.Extra.Job.ID, now)
	if !ok {
		s.issue402(w, r, now, routeKey, routeClass, initialTier, "invalid_work_stale")
		return "", "", false
	}

	if lane == "standard" && routeClass == "metered_api" && !queued {
		offered, err := strconv.ParseUint(acc.Amount, 10, 64)
		floor, _ := strconv.ParseUint(s.adaptive.StandardAmountForTier(s.history(r, routeClass, now, 0)), 10, 64)
		if err != nil || offered < floor {
			s.issue402(w, r, now, routeKey, routeClass, initialTier, "work_step_up")
			return "", "", false
		}
	}
	select {
	case s.verifySem <- struct{}{}:
	default:
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.Header().Set("Retry-After", "1")
		w.WriteHeader(http.StatusServiceUnavailable)
		_ = json.NewEncoder(w).Encode(map[string]any{"error": "verification_busy"})
		return "", "", false
	}
	score, fp, err := verifier.Verify(s.cfg.Profile, s.cfg.Network, acc.Amount, jobSnap.Work, payload.Payload.Solution)
	<-s.verifySem
	if err != nil {
		s.issue402(w, r, now, routeKey, routeClass, initialTier, "invalid_work_target")
		return "", "", false
	}

	binding := routeKey + "|" + acc.Amount + "|" + jobSnap.ID
	consumeStatus := s.replay.Consume(fp, binding, time.Unix(jobSnap.ExpiresAt+30, 0))
	if consumeStatus != replay.Consumed {
		s.replaysBlocked.Add(1)
		s.issue402(w, r, now, routeKey, routeClass, initialTier, "invalid_work_"+string(consumeStatus))
		return "", "", false
	}

	if lane == "standard" && routeClass == "metered_api" {
		s.history(r, routeClass, now, 1)
	}
	shareSubmitted := false
	if jobSnap.NativeJobID != "" && s.issuer.MeetsUpstreamTarget(score, s.cfg.ExpressBaseAmount) {
		shareSubmitted = s.issuer.SubmitShareAsync(issuer.ShareSubmission{
			NativeJobID: jobSnap.NativeJobID,
			ExtraNonce2: payload.Payload.Solution.ExtraNonce2,
			TimeHex:     payload.Payload.Solution.Time,
			NonceHex:    payload.Payload.Solution.Nonce,
		})
	}

	s.proofsSettled.Add(1)
	if lane == "express" {
		s.expressSettled.Add(1)
		s.adaptive.RecordExpressSettlement(now)
	}

	respHdr := encodeB64JSON(map[string]any{
		"success":     true,
		"transaction": fp,
		"network":     s.cfg.Network,
		"amount":      acc.Amount,
		"extra": map[string]any{
			"lane":            lane,
			"profile":         s.cfg.Profile,
			"jobId":           jobSnap.ID,
			"ownerId":         s.cfg.OwnerID,
			"storeGeneration": storeGen,
			"sourceAccepted":  shareSubmitted,
		},
	})
	w.Header().Set("Payment-Response", respHdr)
	return fp, lane, true
}

func (s *ShieldHandler) issue402(w http.ResponseWriter, r *http.Request, now time.Time, routeKey, routeClass string, stdTier int, errReason string) {
	s.challengesIssued.Add(1)
	stdTier = s.offerTier(r, now, routeClass, errReason, stdTier)
	reqObj := s.buildChallenge(r, now, routeKey, routeClass, stdTier, errReason)
	if stdTier > 0 && len(reqObj.Accepts) > 0 && reqObj.Accepts[0].Extra.Lane == "standard" {
		if routeClass == "metered_api" {
			s.admission.apiEscalations.Add(1)
		} else {
			s.admission.browserEscalations.Add(1)
		}
	}
	action := "challenge_402"
	if errReason != "" && errReason != "work_step_up" {
		action = "proof_rejected"
	}
	s.logEvent(r.Method, r.URL.Path, action, errReason+" tier="+strconv.Itoa(stdTier))

	w.Header().Set("Payment-Required", encodeB64JSON(reqObj))
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("Vary", "Accept, Cookie, Payment-Signature")

	if prefersHTML(r) && len(embedded.InterstitialHTML) > 0 {
		rawJSON, _ := json.Marshal(reqObj)
		body := bytes.Replace(embedded.InterstitialHTML, []byte("__X402_CHALLENGE_JSON__"), rawJSON, 1)
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.WriteHeader(http.StatusPaymentRequired)
		_, _ = w.Write(body)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(http.StatusPaymentRequired)
	_ = json.NewEncoder(w).Encode(reqObj)
}
