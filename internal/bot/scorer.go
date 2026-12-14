package bot

import (
	"net"
	"net/http"
	"strings"
	"sync"
	"time"
)

type Assessment struct {
	JA4         string   `json:"ja4"`
	ASNClass    string   `json:"asnClass"`
	Signals     []string `json:"signals"`
	TierOffset  int      `json:"tierOffset"`
	VerifiedBot string   `json:"verifiedBot,omitempty"`
}

type Scorer struct {
	VerifyGoodBotsRDNS bool
	TrustProxyHeaders  bool

	mu        sync.Mutex
	rdnsCache map[string]cachedBot
}

type cachedBot struct {
	name string
	exp  int64
}

func NewScorer(verifyGoodBots bool) *Scorer {
	return &Scorer{
		VerifyGoodBotsRDNS: verifyGoodBots,
		TrustProxyHeaders:  false,
		rdnsCache:          make(map[string]cachedBot),
	}
}

var automatedUAMarkers = []string{
	"python-requests", "aiohttp", "curl/", "wget/", "httpx", "scrapy",
	"gptbot", "claudebot", "bytespider", "ccbot", "perplexitybot", "headlesschrome",
}

func (s *Scorer) Assess(r *http.Request) Assessment {
	ua := strings.ToLower(r.UserAgent())
	ja4 := "unverified_direct"
	if s.TrustProxyHeaders {
		trusted := strings.TrimSpace(r.Header.Get("X-JA4-Fingerprint"))
		if trusted != "" {
			ja4 = trusted
		} else if r.ProtoMajor >= 2 {
			ja4 = "t13d_h2_proxy"
		} else {
			ja4 = "t13d_h1_proxy"
		}
	}

	out := Assessment{
		JA4:      ja4,
		ASNClass: "unknown",
		Signals:  []string{},
	}

	if ua == "" {
		out.TierOffset += 2
		out.Signals = append(out.Signals, "missing_user_agent")
	}
	for _, m := range automatedUAMarkers {
		if strings.Contains(ua, m) {
			out.TierOffset += 2
			out.Signals = append(out.Signals, "automated_ua:"+m)
			break
		}
	}
	if s.TrustProxyHeaders {
		rawASN := strings.ToLower(strings.TrimSpace(r.Header.Get("X-ASN-Type")))
		if rawASN == "datacenter" {
			out.ASNClass = "datacenter"
			out.TierOffset += 2
			out.Signals = append(out.Signals, "datacenter_asn")
		} else if rawASN != "" {
			out.ASNClass = rawASN
		}
	}
	if r.Header.Get("Accept-Language") == "" && strings.Contains(r.Header.Get("Accept"), "text/html") {
		out.TierOffset++
		out.Signals = append(out.Signals, "html_without_accept_language")
	}

	if s.VerifyGoodBotsRDNS && (strings.Contains(ua, "googlebot") || strings.Contains(ua, "bingbot")) {
		if botName := s.lookupVerifiedBot(r.RemoteAddr); botName != "" {
			out.VerifiedBot = botName
			out.TierOffset = 0
		}
	}

	if out.TierOffset > 4 {
		out.TierOffset = 4
	}
	return out
}

func (s *Scorer) lookupVerifiedBot(remoteAddr string) string {
	host, _, err := net.SplitHostPort(remoteAddr)
	if err != nil {
		host = remoteAddr
	}
	now := time.Now().Unix()
	s.mu.Lock()
	if hit, ok := s.rdnsCache[host]; ok && hit.exp > now {
		s.mu.Unlock()
		return hit.name
	}
	s.mu.Unlock()

	names, err := net.LookupAddr(host)
	verified := ""
	if err == nil && len(names) > 0 {
		ptr := strings.ToLower(strings.TrimSuffix(names[0], "."))
		if strings.HasSuffix(ptr, ".googlebot.com") || strings.HasSuffix(ptr, ".search.msn.com") {
			ips, fwdErr := net.LookupHost(ptr)
			if fwdErr == nil {
				for _, ip := range ips {
					if ip == host {
						verified = ptr
						break
					}
				}
			}
		}
	}
	s.mu.Lock()
	s.rdnsCache[host] = cachedBot{name: verified, exp: now + 600}
	s.mu.Unlock()
	return verified
}
