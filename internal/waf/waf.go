package waf

import (
	"bytes"
	"html"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
)

type Rule struct {
	ID      string
	Pattern *regexp.Regexp
}

type Engine struct {
	Enabled      bool
	BlockedIPs   map[string]bool
	BlockedPaths []string
	rules        []Rule
}

var (
	sqlCommentRe = regexp.MustCompile(`/\*[\s\S]*?\*/`)
	spaceRunRe   = regexp.MustCompile(`\s+`)
)

func NewEngine(enabled bool) *Engine {
	return &Engine{
		Enabled:    enabled,
		BlockedIPs: make(map[string]bool),
		rules: []Rule{
			{ID: "OWASP-942100-SQLI", Pattern: regexp.MustCompile(`(?i)(\bunion\s+(?:all\s+)?select\b|\bor\s+['"]?1['"]?\s*=\s*['"]?1|['")\d]\s*--(?:\s|$)|;\s*drop\s+table\b|\bsleep\s*\(\s*\d+\s*\))`)},
			{ID: "OWASP-941100-XSS", Pattern: regexp.MustCompile(`(?i)(<\s*script\b|javascript\s*:|(?:^|[\s'"/])on(?:error|load)\s*=|<\s*(?:svg|img|iframe)\b[^>]*\bon\w+\s*=)`)},
			{ID: "OWASP-930100-LFI", Pattern: regexp.MustCompile(`(?i)(\.\./\.\./|/etc/passwd\b|/proc/self/environ\b|\.\.\\\.\.\\)`)},
			{ID: "OWASP-932100-RCE", Pattern: regexp.MustCompile(`(?i)(;\s*(cat|curl|wget|bash|sh|nc)\s|\$\(\s*(whoami|id|uname)\b)`)},
			{ID: "OWASP-934100-SSRF", Pattern: regexp.MustCompile(`(?i)(169\.254\.169\.254|metadata\.google\.internal)`)},
		},
	}
}

func normalizeForWaf(input string) string {
	s := input
	for i := 0; i < 3; i++ {
		unesc, err := url.QueryUnescape(s)
		if err != nil || unesc == s {
			break
		}
		s = unesc
	}
	s = strings.ReplaceAll(s, "\x00", "")
	s = html.UnescapeString(s)
	s = sqlCommentRe.ReplaceAllString(s, " ")
	s = spaceRunRe.ReplaceAllString(s, " ")
	return s
}

type stitchedReadCloser struct {
	io.Reader
	closer io.Closer
}

func (s stitchedReadCloser) Close() error {
	return s.closer.Close()
}

// Inspect executes AFTER HTTP 402 / session admission so unpaid L7 floods never burn WAF CPU.
// Inspects up to 32 KiB of the request body while preserving the full remaining body stream intact.
func (e *Engine) Inspect(r *http.Request) (blocked bool, ruleID string) {
	if !e.Enabled {
		return false, ""
	}
	for _, p := range e.BlockedPaths {
		if strings.HasPrefix(r.URL.Path, p) {
			return true, "CUSTOM-BLOCKED-PATH"
		}
	}

	rawURI := r.URL.RequestURI()
	target := rawURI + " " + normalizeForWaf(rawURI) + " " + normalizeForWaf(r.UserAgent())
	for _, rule := range e.rules {
		if rule.Pattern.MatchString(target) {
			return true, rule.ID
		}
	}

	if r.Body != nil && r.Method != http.MethodGet && r.Method != http.MethodHead {
		origBody := r.Body
		sample, _ := io.ReadAll(io.LimitReader(origBody, 32768))
		r.Body = stitchedReadCloser{
			Reader: io.MultiReader(bytes.NewReader(sample), origBody),
			closer: origBody,
		}
		if len(sample) > 0 {
			text := string(sample) + " " + normalizeForWaf(string(sample))
			for _, rule := range e.rules {
				if rule.Pattern.MatchString(text) {
					return true, rule.ID
				}
			}
		}
	}
	return false, ""
}
