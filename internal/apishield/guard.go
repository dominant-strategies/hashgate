package apishield

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"strings"
)

type RouteSchema struct {
	MaxBodyBytes   int64
	RequireJSON    bool
	RequiredFields []string
	RequireMTLS    bool
}

// ValidateRequest enforces API gate payload size, JSON syntax, required fields, and optional client mTLS.
func ValidateRequest(r *http.Request, schema RouteSchema) (ok bool, reason string) {
	if schema.RequireMTLS && (r.TLS == nil || len(r.TLS.PeerCertificates) == 0) {
		return false, "mtls_client_certificate_required"
	}
	maxBytes := schema.MaxBodyBytes
	if maxBytes <= 0 {
		maxBytes = 1 << 20 // 1 MiB default
	}
	if r.ContentLength > maxBytes {
		return false, "payload_too_large"
	}
	if !schema.RequireJSON || r.Method == http.MethodGet || r.Method == http.MethodHead {
		return true, ""
	}
	body, err := io.ReadAll(io.LimitReader(r.Body, maxBytes+1))
	_ = r.Body.Close()
	if err != nil || int64(len(body)) > maxBytes {
		return false, "payload_too_large"
	}
	r.Body = io.NopCloser(bytes.NewReader(body))
	if len(body) == 0 {
		return true, ""
	}

	var obj any
	if json.Unmarshal(body, &obj) != nil {
		return false, "invalid_json_body"
	}
	if len(schema.RequiredFields) > 0 {
		m, isMap := obj.(map[string]any)
		if !isMap {
			return false, "invalid_json_object"
		}
		for _, field := range schema.RequiredFields {
			if _, exists := m[field]; !exists {
				return false, "missing_required_field:" + field
			}
		}
	}
	return true, ""
}

// MintFastLaneVoucher signs a local HMAC prepaid voucher bound to ownerID and payTo.
func MintFastLaneVoucher(secret []byte, ownerID, payTo, channelID, cumAmount string) string {
	mac := hmac.New(sha256.New, secret)
	mac.Write([]byte(ownerID + "|" + strings.ToLower(payTo) + "|" + channelID + "|" + cumAmount))
	return hex.EncodeToString(mac.Sum(nil))
}

// VerifyFastLaneVoucher validates an HMAC-authenticated prepaid Qi/QUAI fast-lane voucher.
func VerifyFastLaneVoucher(secret []byte, ownerID, payTo, channelID, cumAmount, sigHex string) bool {
	if len(secret) == 0 || channelID == "" || cumAmount == "" || sigHex == "" {
		return false
	}
	expected := MintFastLaneVoucher(secret, ownerID, payTo, channelID, cumAmount)
	return hmac.Equal([]byte(expected), []byte(sigHex))
}
