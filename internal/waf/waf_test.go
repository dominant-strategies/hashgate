package waf

import (
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
)

func inspectBody(body string) (bool, string) {
	req := httptest.NewRequest(http.MethodPost, "/comment", strings.NewReader(body))
	return NewEngine(true).Inspect(req)
}

func inspectQuery(value string) (bool, string) {
	req := httptest.NewRequest(http.MethodGet, "/search?q="+url.QueryEscape(value), nil)
	return NewEngine(true).Inspect(req)
}

func TestOrdinaryTextIsForwarded(t *testing.T) {
	bodies := map[string]string{
		"email signature":       "Thanks for the help!\n-- \nSam",
		"markdown rule":         "Intro\n\n---\n\nNext section",
		"command line flags":    "Run npm test -- --watch to keep it open",
		"script property":       "window.onload = function () { start(); };",
		"image error callback":  "img.onerror = () => retry(img);",
		"word starting with on": "The only = sign in this sentence is that one",
	}
	for name, body := range bodies {
		if blocked, rule := inspectBody(body); blocked {
			t.Errorf("%s: forwarded text was blocked by %s", name, rule)
		}
	}
}

func TestAttackPatternsStayBlocked(t *testing.T) {
	cases := []struct {
		name, value, rule string
	}{
		{"quote then comment", "admin'-- ", "OWASP-942100-SQLI"},
		{"numeric then comment", "1 -- ", "OWASP-942100-SQLI"},
		{"closing paren then comment", "1) -- x", "OWASP-942100-SQLI"},
		{"tautology", "1' OR '1'='1", "OWASP-942100-SQLI"},
		{"comment-split union", "1 UNION/**/SELECT password", "OWASP-942100-SQLI"},
		{"image handler", `<img src=x onerror=alert(1)>`, "OWASP-941100-XSS"},
		{"slash-separated handler", `<svg/onload=alert(1)>`, "OWASP-941100-XSS"},
		{"quoted attribute breakout", `" onerror="alert(1)`, "OWASP-941100-XSS"},
		{"unquoted attribute breakout", `x onload=alert(1)`, "OWASP-941100-XSS"},
		{"script tag", `<script>alert(1)</script>`, "OWASP-941100-XSS"},
	}
	for _, c := range cases {
		if blocked, rule := inspectQuery(c.value); !blocked || rule != c.rule {
			t.Errorf("%s in query: blocked=%v rule=%q, want %s", c.name, blocked, rule, c.rule)
		}
		if blocked, rule := inspectBody(c.value); !blocked || rule != c.rule {
			t.Errorf("%s in body: blocked=%v rule=%q, want %s", c.name, blocked, rule, c.rule)
		}
	}
}
