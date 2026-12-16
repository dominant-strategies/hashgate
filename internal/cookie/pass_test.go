package cookie

import (
	"net/http/httptest"
	"testing"
	"time"
)

func TestRenewalRequiresUseAndPreservesQuota(t *testing.T) {
	m := NewManager(nil, 10*time.Minute, 4)
	r := httptest.NewRequest("GET", "https://example.org/docs", nil)
	limited := m.IssueShortGrant(r, 0, "limited", true)
	if limited.MaxAge != 60 || !limited.Secure {
		t.Fatal("unexpected elevated risk pass")
	}
	now := time.Now().Unix()
	c := Claims{Aud: r.Host, UA: uaHash(r.UserAgent()), GrantID: "series", Iat: now - 100, Exp: now + 20, GrantExp: now + 400}
	r.AddCookie(m.encodeCookie(r, c, now))
	for i := 1; i <= 3; i++ {
		valid, refresh, over, _ := m.Validate(r)
		if !valid || over || refresh != (i == 3) {
			t.Fatalf("unexpected pass at use %d", i)
		}
	}
	renewed, ok := m.Renew(r, c)
	if !ok || renewed.MaxAge > 400 {
		t.Fatal("renewal exceeded hard expiry")
	}
	r.Header.Del("Cookie")
	r.AddCookie(renewed)
	if valid, _, _, claims := m.Validate(r); !valid || claims.GrantID != c.GrantID {
		t.Fatal("renewal changed identity")
	}
	if valid, _, over, _ := m.Validate(r); valid || !over {
		t.Fatal("renewal reset quota")
	}
}
