package adaptive

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"fmt"
	"strconv"
	"sync"
	"time"
)

type OfferFields struct {
	Lane      string
	Scheme    string
	RouteKey  string
	Method    string
	Epoch     int64
	Amount    string
	JobID     string
	ExpiresAt int64
}

type Controller struct {
	OwnerID               string
	BaseAmount            uint64
	ExpressBaseAmount     uint64
	MaxExpressTier        int
	MaxStandardTier       int
	EpochSeconds          int64
	TargetExpressPerEpoch int64
	PassThroughLimit      int64
	Mode                  string // "always" or "adaptive"
	PolicyVersion         int
	offerSecret           []byte

	mu                  sync.Mutex
	storeGeneration     uint64
	activeEpoch         int64
	expressTier         int
	epochExpressSettled int64
	epochStandardArrs   int64
}

func NewController(ownerID string, baseAmount uint64, epochSeconds int64, mode string) *Controller {
	if ownerID == "" {
		ownerID = "pop-local-01"
	}
	if baseAmount == 0 {
		baseAmount = 1024
	}
	if epochSeconds <= 0 {
		epochSeconds = 15
	}
	if mode == "" {
		mode = "always"
	}
	secret := make([]byte, 32)
	_, _ = rand.Read(secret)
	return &Controller{
		OwnerID:               ownerID,
		BaseAmount:            baseAmount,
		ExpressBaseAmount:     65536,
		MaxExpressTier:        8,
		MaxStandardTier:       4, // API ceiling. Browser offers are capped separately at tier 2.
		EpochSeconds:          epochSeconds,
		TargetExpressPerEpoch: 32,
		PassThroughLimit:      25,
		Mode:                  mode,
		PolicyVersion:         1,
		offerSecret:           secret,
		storeGeneration:       1,
	}
}

func (c *Controller) StoreGeneration() uint64 {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.storeGeneration
}

// InvalidateOnStateLoss rotates storeGeneration and offerSecret so pre-failover
// stateless HMAC offers cannot be replayed after replay-store loss.
func (c *Controller) InvalidateOnStateLoss() uint64 {
	var nextSecret [32]byte
	_, _ = rand.Read(nextSecret[:])
	c.mu.Lock()
	defer c.mu.Unlock()
	c.storeGeneration++
	c.offerSecret = nextSecret[:]
	return c.storeGeneration
}

func (c *Controller) CurrentEpoch(now time.Time) int64 {
	return now.Unix() / c.EpochSeconds
}

func (c *Controller) advanceEpochLocked(epoch int64) {
	if c.activeEpoch == 0 {
		c.activeEpoch = epoch
		return
	}
	if epoch <= c.activeEpoch {
		return
	}
	// EIP-1559 utilization update on Express Lane ONLY (no -2*settled downward steering!)
	if c.epochExpressSettled > c.TargetExpressPerEpoch {
		if c.expressTier < c.MaxExpressTier {
			c.expressTier++
		}
	} else if c.expressTier > 0 {
		delta := int(epoch - c.activeEpoch)
		c.expressTier -= delta
		if c.expressTier < 0 {
			c.expressTier = 0
		}
	}
	c.epochExpressSettled = 0
	c.epochStandardArrs = 0
	c.activeEpoch = epoch
}

// ObserveStandardIngress records an unauthenticated arrival and returns true if peacetime
// adaptive pass-through applies, without ever escalating global browser difficulty.
func (c *Controller) ObserveStandardIngress(now time.Time) (allowPassThrough bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.advanceEpochLocked(c.CurrentEpoch(now))
	c.epochStandardArrs++
	return c.Mode == "adaptive" && c.epochStandardArrs <= c.PassThroughLimit
}

func (c *Controller) RecordExpressSettlement(now time.Time) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.advanceEpochLocked(c.CurrentEpoch(now))
	c.epochExpressSettled++
}

func (c *Controller) CurrentExpressTier(now time.Time) int {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.advanceEpochLocked(c.CurrentEpoch(now))
	return c.expressTier
}

func (c *Controller) StandardAmountForTier(tier int) string {
	if tier < 0 {
		tier = 0
	}
	if tier > c.MaxStandardTier {
		tier = c.MaxStandardTier
	}
	if c.BaseAmount > ^uint64(0)>>uint(tier) {
		return strconv.FormatUint(^uint64(0), 10)
	}
	return strconv.FormatUint(c.BaseAmount<<uint(tier), 10)
}

func (c *Controller) ExpressAmountForTier(liveStratumFloor uint64, tier int) string {
	if tier < 0 {
		tier = 0
	}
	if tier > c.MaxExpressTier {
		tier = c.MaxExpressTier
	}
	floor := c.ExpressBaseAmount
	if liveStratumFloor > floor {
		floor = liveStratumFloor
	}
	return strconv.FormatUint(floor<<uint(tier), 10)
}

func (c *Controller) signFieldsLocked(f OfferFields) string {
	msg := fmt.Sprintf("%s|%d|%d|%s|%s|%s|%s|%d|%s|%s|%d",
		c.OwnerID, c.storeGeneration, c.PolicyVersion,
		f.Lane, f.Scheme, f.RouteKey, f.Method, f.Epoch, f.Amount, f.JobID, f.ExpiresAt)
	mac := hmac.New(sha256.New, c.offerSecret)
	mac.Write([]byte(msg))
	return base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

// SignOfferToken produces a stateless HMAC offer token (0 bytes stored per unpaid 402).
func (c *Controller) SignOfferToken(f OfferFields) string {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.signFieldsLocked(f)
}

// VerifyOfferToken validates a stateless HMAC offer token within the 1-epoch grace window.
func (c *Controller) VerifyOfferToken(token string, f OfferFields, now time.Time) (storeGen uint64, ok bool) {
	if token == "" || f.ExpiresAt <= now.Unix() {
		return 0, false
	}
	curEpoch := c.CurrentEpoch(now)
	if f.Epoch != curEpoch && f.Epoch != curEpoch-1 {
		return 0, false
	}
	c.mu.Lock()
	expected := c.signFieldsLocked(f)
	gen := c.storeGeneration
	c.mu.Unlock()
	if !hmac.Equal([]byte(token), []byte(expected)) {
		return 0, false
	}
	return gen, true
}
