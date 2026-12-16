package proxy

import (
	"encoding/json"
	"math"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"
	"time"

	"github.com/dominant-strategies/hashgate/internal/verifier"
)

func testGateway() *ShieldHandler {
	return NewShieldHandler(Config{
		PayTo:      "0x00112233445566778899aabbccddeeff00112233",
		BaseAmount: 1, PublicStats: true, AICostUSD: 0.025,
	}, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(200) }))
}

func serveTestRequest(s *ShieldHandler, path, sig string, pass *http.Cookie) *httptest.ResponseRecorder {
	req := httptest.NewRequest(http.MethodPost, path, nil)
	req.RemoteAddr = "127.0.0.1:1234"
	req.Header.Set("User-Agent", "ExampleBrowser/1")
	if sig != "" {
		req.Header.Set("Payment-Signature", sig)
	}
	if pass != nil {
		req.AddCookie(pass)
	}
	w := httptest.NewRecorder()
	s.ServeHTTP(w, req)
	return w
}

func firstOffer(t *testing.T, w *httptest.ResponseRecorder) paymentRequirements {
	t.Helper()
	var ch paymentRequired
	if w.Code != 402 || json.Unmarshal(w.Body.Bytes(), &ch) != nil || len(ch.Accepts) == 0 {
		t.Fatalf("wanted JSON challenge, got %d %s", w.Code, w.Body.String())
	}
	return ch.Accepts[0]
}

func signedTestWork(acc paymentRequirements) string {
	p := paymentPayload{X402Version: 2, Accepted: acc}
	p.Payload.Solution = verifier.Solution{ExtraNonce2: "0x01020304", Time: "0x" + acc.Extra.Job.Work.Time, Nonce: "0x0000002a"}
	return encodeB64JSON(p)
}

func TestActivityPricingAndScope(t *testing.T) {
	s := testGateway()
	now := time.Unix(1800000000, 0)
	req := httptest.NewRequest("POST", "/api/ai", nil)
	for i := 0; i < 12; i++ {
		tier := s.offerTier(req, now, "metered_api", "invalid_work_payload", 0)
		want := []int{0, 1, 2, 2, 2, 3, 3, 3, 3, 3, 3, 4}[i]
		if tier != want {
			t.Fatalf("after %d rejections tier %d, want %d", i+1, tier, want)
		}
		if level := s.offerTier(req, now, "interactive_app", "invalid_work_payload", 0); level != min(2, want) {
			t.Fatalf("browser tier %d", level)
		}
	}
	if s.history(req, "metered_api", now.Add(200*time.Second), 0) != 0 {
		t.Fatal("score failed to decay")
	}
	req.RemoteAddr = "192.0.2.5:1212"
	if s.history(req, "interactive_app", now, 0) != 0 {
		t.Fatal("new client inherited activity")
	}
	if s.admission.aiDenied.Load() != 12 {
		t.Fatal("wrong AI count")
	}
	for _, pair := range []struct {
		path string
		cost float64
	}{{"/", 0}, {"/a?b", 0}, {"/ai", math.NaN()}, {"/ai", -1}} {
		if _, err := ParseAIPrefixes(pair.path, pair.cost); err == nil {
			t.Fatalf("invalid options accepted %+v", pair)
		}
	}
}

func TestShortPassAndMetering(t *testing.T) {
	s := testGateway()
	acc := firstOffer(t, serveTestRequest(s, "/docs", "", nil))
	paid := serveTestRequest(s, "/docs", signedTestWork(acc), nil)
	if paid.Code != 200 || len(paid.Result().Cookies()) != 1 {
		t.Fatalf("browser settlement failed %d %s", paid.Code, paid.Body.String())
	}
	pass := paid.Result().Cookies()[0]
	if pass.MaxAge != 120 || !pass.HttpOnly {
		t.Fatalf("pass max age %d", pass.MaxAge)
	}
	for path, want := range map[string]int{"/docs": 200, "/api/chat": 402, "/v1/chat/completions": 402, "/v1/responses": 402, "/v1/responses/stream": 402, "/v1/responses-extra": 200} {
		if got := serveTestRequest(s, path, "", pass).Code; got != want {
			t.Fatalf("%s got %d, want %d", path, got, want)
		}
	}
	if s.admission.aiDenied.Load() != 0 {
		t.Fatal("first challenges counted as savings")
	}
}

func TestPriceChangeAndPrivateEstimate(t *testing.T) {
	s := testGateway()
	post := func(sig string) *httptest.ResponseRecorder { return serveTestRequest(s, "/api/chat", sig, nil) }
	acc := firstOffer(t, post(""))
	first := signedTestWork(acc)
	if post(first).Code != 200 {
		t.Fatal("valid proof rejected")
	}
	if post(first).Code != 402 {
		t.Fatal("repeated proof accepted")
	}
	second := firstOffer(t, post("bad"))
	if second.Amount != "2" {
		t.Fatalf("wanted 2x offer, got %s", second.Amount)
	}
	var step paymentRequired
	if err := json.Unmarshal(post(first).Body.Bytes(), &step); err != nil || step.Error != "work_step_up" {
		t.Fatalf("missing step up %v", err)
	}
	for _, auth := range []bool{false, true} {
		r := httptest.NewRequest("GET", "/__hashgate/stats", nil)
		r.RemoteAddr = "127.0.0.1:9876"
		if auth {
			r.Header.Set("Authorization", "Bearer "+s.AdminToken())
		}
		w := httptest.NewRecorder()
		s.ServeHTTP(w, r)
		var raw map[string]json.RawMessage
		if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &raw) != nil {
			t.Fatalf("stats error %d", w.Code)
		}
		if _, ok := raw["admission"]; ok != auth {
			t.Fatal("incorrect visibility")
		}
		if auth {
			var fields map[string]json.RawMessage
			if err := json.Unmarshal(raw["admission"], &fields); err != nil {
				t.Fatal(err)
			}
			for k, want := range map[string]float64{"verificationFailures": 2, "replays": 1, "invalidProofs": 1, "stepUps": 1, "aiDenied": 2, "estimatedAvoidedUsd": 0.05} {
				if got, err := strconv.ParseFloat(string(fields[k]), 64); err != nil || got != want {
					t.Fatalf("wrong %s = %s", k, fields[k])
				}
			}
		}
	}
}
