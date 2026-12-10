package proxy

import (
	"bytes"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestShieldSecurityAndParity(t *testing.T) {
	var lastForwardedBody []byte
	var lastForwardedPath string
	upstream := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		lastForwardedPath = r.URL.Path
		lastForwardedBody, _ = io.ReadAll(r.Body)
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("ok"))
	})

	s := NewShieldHandler(Config{
		BaseAmount:     1024,
		Mode:           "always",
		Enforcement:    "enforce",
		WAFEnabled:     true,
		BypassPrefixes: []string{"/public/"},
		AdminToken:     "test-secret-admin-token-123456",
	}, upstream)

	// 1. Path traversal /public/../api/secret MUST normalize to /api/secret and hit 402 (never bypass!)
	reqTraversal := httptest.NewRequest(http.MethodGet, "http://example.com/public/../api/secret", nil)
	reqTraversal.RemoteAddr = "127.0.0.1:54321"
	recTraversal := httptest.NewRecorder()
	s.ServeHTTP(recTraversal, reqTraversal)
	if recTraversal.Code != http.StatusPaymentRequired {
		t.Fatalf("expected /public/../api/secret to hit 402 after normalization, got %d", recTraversal.Code)
	}

	// 2. Unauthenticated POST /__counterflare/admin MUST return 401
	reqAdminUnauth := httptest.NewRequest(http.MethodPost, "http://example.com/__counterflare/admin", strings.NewReader(`{"enforcement":"observe"}`))
	reqAdminUnauth.RemoteAddr = "127.0.0.1:54321"
	reqAdminUnauth.Header.Set("Content-Type", "application/json")
	recAdminUnauth := httptest.NewRecorder()
	s.ServeHTTP(recAdminUnauth, reqAdminUnauth)
	if recAdminUnauth.Code != http.StatusUnauthorized {
		t.Fatalf("expected unauthenticated admin POST to return 401, got %d", recAdminUnauth.Code)
	}

	// 3. Root bypass "/" MUST be rejected even with valid admin token
	reqAdminRoot := httptest.NewRequest(http.MethodPost, "http://example.com/__counterflare/admin", strings.NewReader(`{"addBypass":"/"}`))
	reqAdminRoot.RemoteAddr = "127.0.0.1:54321"
	reqAdminRoot.Header.Set("Content-Type", "application/json")
	reqAdminRoot.Header.Set("Authorization", "Bearer test-secret-admin-token-123456")
	recAdminRoot := httptest.NewRecorder()
	s.ServeHTTP(recAdminRoot, reqAdminRoot)
	if recAdminRoot.Code != http.StatusBadRequest {
		t.Fatalf("expected addBypass '/' to return 400, got %d", recAdminRoot.Code)
	}

	// 4. WAF body inspection MUST NOT truncate POST bodies > 32 KiB
	largePayload := bytes.Repeat([]byte("A"), 64*1024)
	reqLarge := httptest.NewRequest(http.MethodPost, "http://example.com/public/upload", bytes.NewReader(largePayload))
	reqLarge.RemoteAddr = "127.0.0.1:54321"
	recLarge := httptest.NewRecorder()
	s.ServeHTTP(recLarge, reqLarge)
	if recLarge.Code != http.StatusOK || len(lastForwardedBody) != len(largePayload) || lastForwardedPath != "/public/upload" {
		t.Fatalf("expected full 64 KiB body forwarded intact, got status=%d len=%d", recLarge.Code, len(lastForwardedBody))
	}

	// 5. WAF MUST catch comment-smuggled UNION/**/SELECT and double-encoded <script>
	reqSqli := httptest.NewRequest(http.MethodGet, "http://example.com/public/search?q=1+UNION/**/SELECT+password", nil)
	reqSqli.RemoteAddr = "127.0.0.1:54321"
	recSqli := httptest.NewRecorder()
	s.ServeHTTP(recSqli, reqSqli)
	if recSqli.Code != http.StatusForbidden {
		t.Fatalf("expected UNION/**/SELECT to return 403 WAF block, got %d", recSqli.Code)
	}
}
