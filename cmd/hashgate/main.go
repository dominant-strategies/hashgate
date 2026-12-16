package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"log"
	"net/http"
	"net/url"
	"os"
	"time"

	"github.com/dominant-strategies/hashgate/internal/proxy"
)

func demoOriginHandler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/api/pay-per-call", func(w http.ResponseWriter, r *http.Request) {
		var input map[string]any
		_ = json.NewDecoder(r.Body).Decode(&input)
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"ok":      true,
			"message": "Paid POST API call unlocked via client-side hashGateFetch() WASM!",
			"echo":    input,
			"time":    time.Now().Format(time.RFC3339),
		})
	})
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		_, _ = fmt.Fprint(w, `<!doctype html><html><head><meta charset="utf-8"><title>Protected by HashGate</title></head><body style="font-family:system-ui,sans-serif;max-width:680px;margin:48px auto;padding:0 24px;"><h1>200 OK · Origin Unlocked</h1><p>Protected by HashGate (<code>x402_access</code> session active). Open <a href="/__hashgate/dashboard">/__hashgate/dashboard</a> for loopback Observe/Enforce controls.</p><form id="f"><script type="module" src="/__hashgate/widget.js"></script><hashgate-verify></hashgate-verify></form></body></html>`)
	})
	return mux
}

func main() {
	sub := "run"
	if len(os.Args) > 1 && (os.Args[1] == "demo" || os.Args[1] == "run" || os.Args[1] == "check") {
		sub = os.Args[1]
		os.Args = append([]string{os.Args[0]}, os.Args[2:]...)
	}

	listen := flag.String("listen", "127.0.0.1:8788", "HTTP listen address")
	origin := flag.String("origin", "", "Upstream origin URL (omit for built-in demo origin)")
	payTo := flag.String("pay-to", "", "Cyprus-1 Quai payTo address (auto-generates spendable Cyprus-1 keypair when omitted)")
	walletFile := flag.String("wallet-file", ".hashgate-wallet.json", "Path to persist auto-generated 0600 Cyprus-1 keypair")
	adminToken := flag.String("admin-token", os.Getenv("HASHGATE_ADMIN_TOKEN"), "Bearer token for /__hashgate/admin and /__hashgate/stats")
	trustProxy := flag.Bool("trust-proxy-headers", false, "Trust upstream X-Forwarded-For, X-JA4-Fingerprint, and X-ASN-Type headers")
	stratum := flag.String("stratum", "", "Optional Quai StratumX TCP endpoint (e.g. mining-us.stratumx.org:3334)")
	profile := flag.String("profile", "quai/scrypt-v1", "Work profile")
	baseAmount := flag.Uint64("base-amount", 1024, "Tier-0 base amount in expected guesses")
	prefixDefault, present := os.LookupEnv("HASHGATE_AI_PREFIXES")
	if !present {
		prefixDefault = proxy.DefaultAIPrefixes
	}
	aiPaths := flag.String("ai-prefixes", prefixDefault, "Comma-separated metered AI endpoint prefixes")
	aiCost := flag.Float64("ai-cost-usd", 0, "Assumed USD cost per denied AI POST for estimates")
	if value := os.Getenv("HASHGATE_AI_COST_USD"); value != "" {
		if err := flag.Set("ai-cost-usd", value); err != nil {
			log.Fatal(err)
		}
	}
	mode := flag.String("mode", "always", "Policy mode: always (Everyone Pays) or adaptive")
	enforcementDefault := os.Getenv("HASHGATE_ENFORCEMENT")
	if enforcementDefault == "" {
		enforcementDefault = "enforce"
	}
	enforcement := flag.String("enforcement", enforcementDefault, "Rollout mode: observe or enforce")
	wafEnabled := flag.Bool("waf", true, "Enable post-gate OWASP pattern inspection")
	maxOrigin := flag.Int64("max-origin-concurrent", 256, "Waiting Room active origin concurrency limit")
	flag.Parse()

	if sub == "check" {
		if *origin == "" {
			log.Fatal("hashgate check requires -origin https://...")
		}
		resp, err := http.Get(*origin)
		if err != nil {
			log.Fatalf("origin probe failed: %v", err)
		}
		_ = resp.Body.Close()
		fmt.Printf("Origin %s reachable (HTTP %d)\n", *origin, resp.StatusCode)
		return
	}

	var upstream http.Handler
	var originURL *url.URL
	if *origin != "" && sub != "demo" {
		var err error
		originURL, err = url.Parse(*origin)
		if err != nil || (originURL.Scheme != "http" && originURL.Scheme != "https") {
			log.Fatalf("invalid -origin URL: %v", err)
		}
	} else {
		upstream = demoOriginHandler()
	}

	prefixes, err := proxy.ParseAIPrefixes(*aiPaths, *aiCost)
	if err != nil {
		log.Fatal(err)
	}
	shield := proxy.NewShieldHandler(proxy.Config{
		OriginURL:           originURL,
		Network:             "quai:9",
		PayTo:               *payTo,
		WalletPath:          *walletFile,
		AdminToken:          *adminToken,
		TrustProxyHeaders:   *trustProxy,
		StratumAddr:         *stratum,
		Profile:             *profile,
		BaseAmount:          *baseAmount,
		AIPrefixes:          prefixes,
		AICostUSD:           *aiCost,
		Mode:                *mode,
		Enforcement:         *enforcement,
		SessionTTL:          10 * time.Minute,
		WAFEnabled:          *wafEnabled,
		MaxOriginConcurrent: *maxOrigin,
	}, upstream)

	log.Printf("HashGate (%s) live at http://%s | dashboard: http://%s/__hashgate/dashboard", *enforcement, *listen, *listen)
	log.Printf("  payTo=%s (autoGenerated=%v) | adminToken=%s", shield.PayTo(), shield.AutoGeneratedKey(), shield.AdminToken())
	if shield.AutoGeneratedKey() && shield.WalletPath() != "" {
		log.Printf("  walletKeyfile=%s (chmod 0600)", shield.WalletPath())
	}
	srv := &http.Server{
		Addr:              *listen,
		Handler:           shield,
		ReadHeaderTimeout: 10 * time.Second,
	}
	log.Fatal(srv.ListenAndServe())
}
