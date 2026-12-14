package proxy

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestInteractiveProfile(t *testing.T) {
	s := NewShieldHandler(Config{BaseAmount: 64, Mode: "always", Enforcement: "enforce",
		PayTo: "0x00112233445566778899aabbccddeeff00112233"}, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))
	for _, ua := range []string{"Mozilla/5.0", "ExampleClient"} {
		r := httptest.NewRequest(http.MethodGet, "/docs", nil)
		r.Header.Set("User-Agent", ua)
		r.Header.Set("Accept", "application/json")
		res := httptest.NewRecorder()
		s.ServeHTTP(res, r)
		if res.Code != http.StatusPaymentRequired || res.Header().Get("Cache-Control") != "private, no-store" {
			t.Fatalf("expected private challenge, got %d %v", res.Code, res.Header())
		}
		var c paymentRequired
		if err := json.Unmarshal(res.Body.Bytes(), &c); err != nil || len(c.Accepts) == 0 || c.Accepts[0].Amount != "64" {
			t.Fatalf("expected a fixed interactive price, got %+v, %v", c.Accepts, err)
		}
	}
	r := httptest.NewRequest(http.MethodGet, "/docs", nil)
	s.cookies.MaxTotalGrantRequests = 1
	r.AddCookie(s.cookies.IssueGrant(r, 0, "local-profile-test"))
	for _, want := range []int{http.StatusOK, http.StatusTooManyRequests} {
		res := httptest.NewRecorder()
		s.ServeHTTP(res, r)
		if res.Code != want {
			t.Fatalf("grant request got %d, want %d", res.Code, want)
		}
	}
}
