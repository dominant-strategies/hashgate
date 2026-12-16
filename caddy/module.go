package caddyhashgate

import (
	"context"
	"net/http"
	"strconv"
	"time"

	"github.com/caddyserver/caddy/v2"
	"github.com/caddyserver/caddy/v2/caddyconfig/caddyfile"
	"github.com/caddyserver/caddy/v2/caddyconfig/httpcaddyfile"
	"github.com/caddyserver/caddy/v2/modules/caddyhttp"
	"github.com/dominant-strategies/hashgate/internal/proxy"
)

type nextCtxKey struct{}

func init() {
	caddy.RegisterModule(Middleware{})
	httpcaddyfile.RegisterHandlerDirective("hashgate", parseCaddyfile)
}

// Middleware implements HashGate's HTTP 402 proof-of-work gate, pattern filter, and concurrency hold for Caddy v2.
type Middleware struct {
	OwnerID           string  `json:"owner_id,omitempty"`
	Network           string  `json:"network,omitempty"`
	PayTo             string  `json:"pay_to,omitempty"`
	WalletFile        string  `json:"wallet_file,omitempty"`
	AdminToken        string  `json:"admin_token,omitempty"`
	TrustProxyHeaders bool    `json:"trust_proxy_headers,omitempty"`
	StratumAddr       string  `json:"stratum_addr,omitempty"`
	Profile           string  `json:"profile,omitempty"`
	BaseAmount        uint64  `json:"base_amount,omitempty"`
	AIPrefixes        string  `json:"ai_prefixes,omitempty"`
	AICostUSD         float64 `json:"ai_cost_usd,omitempty"`
	Mode              string  `json:"mode,omitempty"`
	Enforcement       string  `json:"enforcement,omitempty"`
	SessionTTL        string  `json:"session_ttl,omitempty"`
	WAF               bool    `json:"waf,omitempty"`
	MaxOrigin         int64   `json:"max_origin_concurrent,omitempty"`

	shield *proxy.ShieldHandler
}

func (Middleware) CaddyModule() caddy.ModuleInfo {
	return caddy.ModuleInfo{
		ID:  "http.handlers.hashgate",
		New: func() caddy.Module { return new(Middleware) },
	}
}

func (m *Middleware) Provision(_ caddy.Context) error {
	ttl, _ := time.ParseDuration(m.SessionTTL)
	if ttl <= 0 {
		ttl = 10 * time.Minute
	}
	if m.BaseAmount == 0 {
		m.BaseAmount = 1024
	}
	if m.AIPrefixes == "" {
		m.AIPrefixes = proxy.DefaultAIPrefixes
	}
	prefixes, err := proxy.ParseAIPrefixes(m.AIPrefixes, m.AICostUSD)
	if err != nil {
		return err
	}
	m.shield = proxy.NewShieldHandler(proxy.Config{
		OwnerID:             m.OwnerID,
		Network:             m.Network,
		PayTo:               m.PayTo,
		WalletPath:          m.WalletFile,
		AdminToken:          m.AdminToken,
		TrustProxyHeaders:   m.TrustProxyHeaders,
		StratumAddr:         m.StratumAddr,
		Profile:             m.Profile,
		BaseAmount:          m.BaseAmount,
		AIPrefixes:          prefixes,
		AICostUSD:           m.AICostUSD,
		Mode:                m.Mode,
		Enforcement:         m.Enforcement,
		SessionTTL:          ttl,
		WAFEnabled:          m.WAF,
		MaxOriginConcurrent: m.MaxOrigin,
	}, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if fn, ok := r.Context().Value(nextCtxKey{}).(func(http.ResponseWriter, *http.Request)); ok {
			fn(w, r)
		}
	}))
	return nil
}

func (m Middleware) ServeHTTP(w http.ResponseWriter, r *http.Request, next caddyhttp.Handler) error {
	var nextErr error
	ctx := context.WithValue(r.Context(), nextCtxKey{}, func(rw http.ResponseWriter, req *http.Request) {
		nextErr = next.ServeHTTP(rw, req)
	})
	m.shield.ServeHTTP(w, r.WithContext(ctx))
	return nextErr
}

func parseCaddyfile(h httpcaddyfile.Helper) (caddyhttp.MiddlewareHandler, error) {
	var m Middleware
	err := m.UnmarshalCaddyfile(h.Dispenser)
	return m, err
}

func (m *Middleware) UnmarshalCaddyfile(d *caddyfile.Dispenser) error {
	m.WAF = true
	for d.Next() {
		for d.NextBlock(0) {
			switch d.Val() {
			case "owner_id":
				if !d.NextArg() {
					return d.ArgErr()
				}
				m.OwnerID = d.Val()
			case "network":
				if !d.NextArg() {
					return d.ArgErr()
				}
				m.Network = d.Val()
			case "pay_to":
				if !d.NextArg() {
					return d.ArgErr()
				}
				m.PayTo = d.Val()
			case "wallet_file":
				if !d.NextArg() {
					return d.ArgErr()
				}
				m.WalletFile = d.Val()
			case "admin_token":
				if !d.NextArg() {
					return d.ArgErr()
				}
				m.AdminToken = d.Val()
			case "trust_proxy_headers":
				m.TrustProxyHeaders = true
			case "stratum":
				if !d.NextArg() {
					return d.ArgErr()
				}
				m.StratumAddr = d.Val()
			case "profile":
				if !d.NextArg() {
					return d.ArgErr()
				}
				m.Profile = d.Val()
			case "base_amount":
				if !d.NextArg() {
					return d.ArgErr()
				}
				v, err := strconv.ParseUint(d.Val(), 10, 64)
				if err != nil {
					return err
				}
				m.BaseAmount = v
			case "ai_prefixes":
				if !d.NextArg() {
					return d.ArgErr()
				}
				m.AIPrefixes = d.Val()
			case "ai_cost_usd":
				if !d.NextArg() {
					return d.ArgErr()
				}
				cost, err := strconv.ParseFloat(d.Val(), 64)
				if err != nil {
					return err
				}
				m.AICostUSD = cost
			case "mode":
				if !d.NextArg() {
					return d.ArgErr()
				}
				m.Mode = d.Val()
			case "enforcement":
				if !d.NextArg() {
					return d.ArgErr()
				}
				m.Enforcement = d.Val()
			case "session_ttl":
				if !d.NextArg() {
					return d.ArgErr()
				}
				m.SessionTTL = d.Val()
			case "max_origin_concurrent":
				if !d.NextArg() {
					return d.ArgErr()
				}
				v, err := strconv.ParseInt(d.Val(), 10, 64)
				if err != nil {
					return err
				}
				m.MaxOrigin = v
			}
		}
	}
	return nil
}
