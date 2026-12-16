package proxy

import (
	"fmt"
	"math"
	"net/http"
	"strings"
	"sync/atomic"
	"time"

	"github.com/dominant-strategies/hashgate/internal/adaptive"
	"github.com/dominant-strategies/hashgate/internal/bot"
	"github.com/dominant-strategies/hashgate/internal/cookie"
)

const DefaultAIPrefixes = "/api/ai,/api/chat,/api/generate,/v1/chat/completions,/v1/responses,/v1/messages,/v1/embeddings"

// AI routes are metered, unless the operator explicitly exempts them.
func ParseAIPrefixes(raw string, cost float64) ([]string, error) {
	if math.IsNaN(cost) || cost < 0 || cost > 1e6 {
		return nil, fmt.Errorf("AI cost per request must be a finite USD amount from 0 to 1000000")
	}
	paths := []string{}
	for _, item := range strings.Split(raw, ",") {
		path := strings.TrimSpace(item)
		if path == "" {
			continue
		}
		if !strings.HasPrefix(path, "/") || strings.HasPrefix(path, "//") || path == "/" || strings.ContainsAny(path, "?# \t\r\n") {
			return nil, fmt.Errorf("expected absolute AI route prefix, got %q", path)
		}
		paths = append(paths, strings.TrimRight(path, "/"))
	}
	return paths, nil
}

func (s *ShieldHandler) isAI(path string) bool {
	for _, p := range s.cfg.AIPrefixes {
		if path == p || strings.HasPrefix(path, p+"/") {
			return true
		}
	}
	return false
}

type admission struct {
	pressure                              *adaptive.Pressure
	invalid, stale, replays, stepUps      atomic.Int64
	browserEscalations, apiEscalations    atomic.Int64
	shortPasses, earnedRenewals, aiDenied atomic.Int64
}

func (s *ShieldHandler) history(r *http.Request, class string, now time.Time, add int) int {
	return s.admission.pressure.Tier(strings.ToLower(r.Host), cookie.ClientIP(r, s.cfg.TrustProxyHeaders), class, now, add)
}

func requestTier(class string, risk bot.Assessment, rateBump int) int {
	if class == "metered_api" {
		return min(2, rateBump+risk.TierOffset)
	}
	for _, signal := range risk.Signals {
		if strings.HasPrefix(signal, "automated_ua:") || signal == "datacenter_asn" {
			return 1
		}
	}
	return 0
}

func (s *ShieldHandler) countDenied(r *http.Request, class string) {
	if class != "metered_api" || r.Method != http.MethodPost || !s.isAI(r.URL.Path) {
		return
	}
	s.mu.RLock()
	enforce := s.enforcement == "enforce"
	s.mu.RUnlock()
	if enforce {
		s.admission.aiDenied.Add(1)
	}
}

func (s *ShieldHandler) offerTier(r *http.Request, now time.Time, class, reason string, initial int) int {
	if r.URL.Path == "/__hashgate/challenge" {
		return 0
	}
	a := &s.admission
	add := 0
	switch reason {
	case "":
		add = 1
	case "work_step_up":
		a.stepUps.Add(1)
	case "invalid_work_stale":
		a.stale.Add(1)
	default:
		if reason == "invalid_work_settled" || reason == "invalid_work_conflict" || reason == "invalid_channel_replayed" {
			a.replays.Add(1)
		} else {
			a.invalid.Add(1)
		}
		s.countDenied(r, class)
		add = 8
	}
	tier := initial + s.history(r, class, now, add)
	if class == "metered_api" {
		return min(4, tier)
	}
	return min(2, tier)
}

func (s *ShieldHandler) issuePass(r *http.Request, now time.Time, tier int, fp string) *http.Cookie {
	limited := s.history(r, "interactive_app", now, 0) > 0 || requestTier("interactive_app", s.bots.Assess(r), 0) > 0
	s.admission.shortPasses.Add(1)
	return s.cookies.IssueShortGrant(r, tier, fp, limited)
}

func (s *ShieldHandler) admissionReport() map[string]any {
	a := &s.admission
	invalid, stale, replays, denied := a.invalid.Load(), a.stale.Load(), a.replays.Load(), a.aiDenied.Load()
	var cost, estimate any
	if s.cfg.AICostUSD > 0 {
		cost = s.cfg.AICostUSD
		estimate = s.cfg.AICostUSD * float64(denied)
	}
	return map[string]any{
		"verificationFailures": invalid + stale + replays, "invalidProofs": invalid, "staleOffers": stale, "replays": replays,
		"stepUps": a.stepUps.Load(), "browserEscalations": a.browserEscalations.Load(), "apiEscalations": a.apiEscalations.Load(),
		"shortPasses": a.shortPasses.Load(), "earnedRenewals": a.earnedRenewals.Load(),
		"aiDenied": denied, "aiCostUsd": cost, "estimatedAvoidedUsd": estimate, "aiPrefixes": s.cfg.AIPrefixes,
	}
}
