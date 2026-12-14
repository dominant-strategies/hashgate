package waitingroom

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

type QueueTicket struct {
	Jti string `json:"jti"`
	Seq int64  `json:"seq"`
	Iat int64  `json:"iat"`
	Exp int64  `json:"exp"`
	Aud string `json:"aud"`
}

type waiterEntry struct {
	jti      string
	lastSeen time.Time
	expUnix  int64
}

type SlotLease struct {
	Admitted         bool
	Priority         string
	BypassedQueue    bool
	ClearQueueCookie bool
	releaseFn        func()
}

func (l *SlotLease) Release() {
	if l != nil && l.releaseFn != nil {
		fn := l.releaseFn
		l.releaseFn = nil
		fn()
	}
}

// Room enforces three separate non-starving capacity budgets ("standard", "express", "trusted")
// with server-expiring, one-time FIFO queue tickets and abandoned head-of-line eviction.
type Room struct {
	MaxConcurrent       int64
	ExpressReserveSlots int64
	TrustedReserveSlots int64
	StandardSlotLimit   int64
	TicketTTL           time.Duration
	AbandonTimeout      time.Duration

	secret          []byte
	queuedTotal     atomic.Int64
	expressBypasses atomic.Int64

	mu                   sync.Mutex
	sharedUsed           int64
	expressDedicatedUsed int64
	trustedDedicatedUsed int64
	surgeStartedAt       int64
	nextSeq              int64
	servingSeq           int64
	activeWaiters        map[int64]*waiterEntry
	consumedJtis         map[string]int64
}

func NewRoom(maxConcurrent int64) *Room {
	return NewRoomWithReserves(maxConcurrent, -1, -1)
}

func NewRoomWithReserves(maxConcurrent, expressReserve, trustedReserve int64) *Room {
	if maxConcurrent <= 0 {
		maxConcurrent = 256
	}
	var tr int64
	if trustedReserve >= 0 {
		tr = trustedReserve
	} else if maxConcurrent >= 6 {
		tr = maxConcurrent * 15 / 100
		if tr < 1 {
			tr = 1
		}
	}
	if tr >= maxConcurrent {
		tr = maxConcurrent - 1
	}

	maxRem := maxConcurrent - 1 - tr
	if maxRem < 0 {
		maxRem = 0
	}
	var er int64
	if expressReserve >= 0 {
		er = expressReserve
	} else if maxConcurrent >= 4 {
		er = maxConcurrent / 4
		if er < 1 {
			er = 1
		}
	}
	if er > maxRem {
		er = maxRem
	}

	stdLimit := maxConcurrent - er - tr
	if stdLimit < 1 {
		stdLimit = 1
	}

	sec := make([]byte, 32)
	_, _ = rand.Read(sec)
	return &Room{
		MaxConcurrent:       maxConcurrent,
		ExpressReserveSlots: er,
		TrustedReserveSlots: tr,
		StandardSlotLimit:   stdLimit,
		TicketTTL:           2 * time.Minute,
		AbandonTimeout:      10 * time.Second,
		secret:              sec,
		nextSeq:             1,
		servingSeq:          1,
		activeWaiters:       make(map[int64]*waiterEntry),
		consumedJtis:        make(map[string]int64),
	}
}

func (rm *Room) Active() int64 {
	rm.mu.Lock()
	defer rm.mu.Unlock()
	return rm.sharedUsed + rm.expressDedicatedUsed + rm.trustedDedicatedUsed
}

func (rm *Room) QueuedTotal() int64     { return rm.queuedTotal.Load() }
func (rm *Room) ExpressBypasses() int64 { return rm.expressBypasses.Load() }

func (rm *Room) SurgeStartedAt() int64 {
	rm.mu.Lock()
	defer rm.mu.Unlock()
	return rm.surgeStartedAt
}

func (rm *Room) signB64(b64 string) string {
	mac := hmac.New(sha256.New, rm.secret)
	mac.Write([]byte(b64))
	return base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

func (rm *Room) pruneLocked(now time.Time) {
	nowUnix := now.Unix()
	for jti, exp := range rm.consumedJtis {
		if exp <= nowUnix {
			delete(rm.consumedJtis, jti)
		}
	}
	for seq, w := range rm.activeWaiters {
		if _, spent := rm.consumedJtis[w.jti]; spent || w.expUnix <= nowUnix || now.Sub(w.lastSeen) > rm.AbandonTimeout {
			delete(rm.activeWaiters, seq)
		}
	}
	for rm.servingSeq < rm.nextSeq {
		if _, alive := rm.activeWaiters[rm.servingSeq]; alive {
			break
		}
		rm.servingSeq++
	}
	if len(rm.activeWaiters) == 0 && rm.sharedUsed == 0 {
		rm.surgeStartedAt = 0
	}
}

func (rm *Room) readValidTicketLocked(r *http.Request, now time.Time) (QueueTicket, bool) {
	c, err := r.Cookie("x402_queue")
	if err != nil || c.Value == "" {
		return QueueTicket{}, false
	}
	parts := strings.Split(c.Value, ".")
	if len(parts) != 2 || !hmac.Equal([]byte(parts[1]), []byte(rm.signB64(parts[0]))) {
		return QueueTicket{}, false
	}
	raw, err := base64.RawURLEncoding.DecodeString(parts[0])
	var t QueueTicket
	if err != nil || json.Unmarshal(raw, &t) != nil {
		return QueueTicket{}, false
	}
	nowUnix := now.Unix()
	if len(t.Jti) < 8 || t.Seq <= 0 || !strings.EqualFold(t.Aud, r.Host) || t.Iat > nowUnix+5 || t.Exp <= nowUnix {
		return QueueTicket{}, false
	}
	if _, spent := rm.consumedJtis[t.Jti]; spent {
		return QueueTicket{}, false
	}
	live, ok := rm.activeWaiters[t.Seq]
	if !ok || live.jti != t.Jti {
		return QueueTicket{}, false
	}
	live.lastSeen = now
	return t, true
}

func (rm *Room) IssueOrRefreshTicket(w http.ResponseWriter, r *http.Request, now time.Time) (pos int64) {
	rm.mu.Lock()
	defer rm.mu.Unlock()
	rm.pruneLocked(now)
	nowUnix := now.Unix()
	if rm.surgeStartedAt == 0 {
		rm.surgeStartedAt = nowUnix
	}
	ticket, ok := rm.readValidTicketLocked(r, now)
	if !ok {
		seq := rm.nextSeq
		rm.nextSeq++
		var jb [8]byte
		_, _ = rand.Read(jb[:])
		jti := hex.EncodeToString(jb[:])
		ttlSec := int64(rm.TicketTTL.Seconds())
		if ttlSec <= 0 {
			ttlSec = 120
		}
		exp := nowUnix + ttlSec
		ticket = QueueTicket{Jti: jti, Seq: seq, Iat: nowUnix, Exp: exp, Aud: strings.ToLower(r.Host)}
		rm.activeWaiters[seq] = &waiterEntry{jti: jti, lastSeen: now, expUnix: exp}
		raw, _ := json.Marshal(ticket)
		b64 := base64.RawURLEncoding.EncodeToString(raw)
		http.SetCookie(w, &http.Cookie{
			Name:     "x402_queue",
			Value:    b64 + "." + rm.signB64(b64),
			Path:     "/",
			HttpOnly: true,
			Secure:   r.TLS != nil,
			SameSite: http.SameSiteLaxMode,
			MaxAge:   int(ttlSec),
		})
		rm.pruneLocked(now)
	}
	pos = 1
	for seq := range rm.activeWaiters {
		if seq < ticket.Seq {
			pos++
		}
	}
	return pos
}

// AcquireAtomically reserves an origin slot BEFORE settlement across separate standard, express, and trusted pools.
func (rm *Room) AcquireAtomically(r *http.Request, priority string, now time.Time) *SlotLease {
	rm.mu.Lock()
	defer rm.mu.Unlock()
	rm.pruneLocked(now)

	if priority == "trusted" {
		pool := ""
		if rm.sharedUsed < rm.StandardSlotLimit {
			rm.sharedUsed++
			pool = "shared"
		} else if rm.trustedDedicatedUsed < rm.TrustedReserveSlots {
			rm.trustedDedicatedUsed++
			pool = "trusted"
		} else {
			rm.queuedTotal.Add(1)
			return &SlotLease{Admitted: false}
		}
		return &SlotLease{
			Admitted: true,
			Priority: "trusted",
			releaseFn: func() {
				rm.mu.Lock()
				if pool == "shared" {
					rm.sharedUsed--
				} else {
					rm.trustedDedicatedUsed--
				}
				rm.pruneLocked(time.Now())
				rm.mu.Unlock()
			},
		}
	}

	if priority == "express" {
		pool := ""
		if rm.sharedUsed < rm.StandardSlotLimit && len(rm.activeWaiters) == 0 {
			rm.sharedUsed++
			pool = "shared"
		} else if rm.expressDedicatedUsed < rm.ExpressReserveSlots {
			rm.expressDedicatedUsed++
			pool = "express"
		} else if rm.sharedUsed < rm.StandardSlotLimit {
			rm.sharedUsed++
			pool = "shared"
		} else {
			rm.queuedTotal.Add(1)
			return &SlotLease{Admitted: false}
		}
		bypassed := pool == "express" || len(rm.activeWaiters) > 0
		if bypassed {
			rm.expressBypasses.Add(1)
		}
		_, hasQueueCk := r.Cookie("x402_queue")
		return &SlotLease{
			Admitted:         true,
			Priority:         "express",
			BypassedQueue:    bypassed,
			ClearQueueCookie: hasQueueCk == nil,
			releaseFn: func() {
				rm.mu.Lock()
				if pool == "shared" {
					rm.sharedUsed--
				} else {
					rm.expressDedicatedUsed--
				}
				rm.pruneLocked(time.Now())
				rm.mu.Unlock()
			},
		}
	}

	// Standard lane: strictly bounded by StandardSlotLimit AND exact FIFO head-of-line with one-time consumption
	if rm.sharedUsed >= rm.StandardSlotLimit {
		rm.queuedTotal.Add(1)
		return &SlotLease{Admitted: false}
	}
	ticket, hasTicket := rm.readValidTicketLocked(r, now)
	if len(rm.activeWaiters) > 0 {
		if !hasTicket || ticket.Seq != rm.servingSeq {
			rm.queuedTotal.Add(1)
			return &SlotLease{Admitted: false}
		}
		rm.sharedUsed++
		rm.consumedJtis[ticket.Jti] = ticket.Exp + 60
		delete(rm.activeWaiters, ticket.Seq)
		rm.pruneLocked(now)
	} else {
		rm.sharedUsed++
		if hasTicket {
			rm.consumedJtis[ticket.Jti] = ticket.Exp + 60
			delete(rm.activeWaiters, ticket.Seq)
		}
	}

	return &SlotLease{
		Admitted:         true,
		Priority:         "standard",
		ClearQueueCookie: hasTicket,
		releaseFn: func() {
			rm.mu.Lock()
			rm.sharedUsed--
			rm.pruneLocked(time.Now())
			rm.mu.Unlock()
		},
	}
}

func (rm *Room) ExpressBypassAvailable() bool {
	rm.mu.Lock()
	defer rm.mu.Unlock()
	return rm.expressDedicatedUsed < rm.ExpressReserveSlots || rm.sharedUsed < rm.StandardSlotLimit
}

func ServeHoldPage(w http.ResponseWriter, r *http.Request, queuePos, active, stdLimit, capLimit int64, expressAvailable bool, expressOfferB64, expressOfferJSON string) {
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("Retry-After", "3")
	w.Header().Set("Permissions-Policy", "local-network-access=(self), loopback-network=(self), local-network=(self)")
	if expressOfferB64 != "" {
		w.Header().Set("Payment-Required", expressOfferB64)
	}
	if strings.Contains(r.Header.Get("Accept"), "application/json") {
		w.Header().Set("Content-Type", "application/json; charset=utf-8")
		w.WriteHeader(http.StatusServiceUnavailable)
		_, _ = fmt.Fprintf(w, `{"error":"waiting_room_active","queuePosition":%d,"retryAfterSeconds":3,"activeSlots":%d,"standardSlotLimit":%d,"maxSlots":%d,"expressBypassAvailable":%v}`,
			queuePos, active, stdLimit, capLimit, expressAvailable)
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.WriteHeader(http.StatusServiceUnavailable)
	_, _ = fmt.Fprintf(w, `<!doctype html><html lang="en"><head><meta charset="utf-8"/><meta http-equiv="refresh" content="3"/><title>High Traffic Waiting Room · ProofPass</title><style>body{font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#061711;color:#f8fafc;padding:24px}.box{max-width:450px;padding:26px;border-radius:16px;background:#0b221a;border:1px solid #173b2e}.pill{display:inline-block;padding:3px 10px;border-radius:999px;font-size:11.5px;font-weight:700;background:rgba(34,214,138,.14);color:#22d68a;margin-bottom:12px}h1{margin:0 0 8px;font-size:20px}p{margin:0 0 14px;color:#94a3b8;font-size:13.5px;line-height:1.55}.exp{margin-top:16px;padding:14px;border-radius:12px;background:rgba(59,130,246,.09);border:1px solid rgba(59,130,246,.3)}input{width:100%%;margin-top:8px;padding:8px 10px;border-radius:8px;border:1px solid #173b2e;background:#061711;color:#f8fafc;font:12.5px ui-monospace,monospace}button{cursor:pointer;width:100%%;padding:10px 14px;border-radius:9px;border:none;background:#22d68a;color:#04150e;font:700 13px inherit;margin-top:8px}</style></head><body><main class="box"><span class="pill">Position #%d in FIFO Queue</span><h1>High traffic — holding your spot</h1><p>Origin capacity is busy (%d/%d slots). Your verified ticket refreshes automatically in 3 seconds.</p><div class="exp"><strong style="font-size:13px;color:#93c5fd;display:block;margin-bottom:4px;">⚡ Opt-In Hardware Pass (Express Lane)</strong><p style="margin:0;font-size:12.5px;">Running <code>node bin/proofpass.mjs miner</code> locally? Pair once via Local Network Access to skip the queue.</p><input id="mp-tok" type="password" placeholder="Miner pairing token (from terminal)" autocomplete="off"/><button id="cut-btn" type="button">⚡ Pair &amp; Skip Queue (127.0.0.1:8402)</button><div id="cut-st" style="margin-top:8px;font:11.5px ui-monospace,monospace;color:#94a3b8;"></div></div></main><script id="x402-exp" type="application/json">%s</script><script type="module">const b=document.getElementById("cut-btn"),inp=document.getElementById("mp-tok"),s=document.getElementById("cut-st");b.onclick=async()=>{b.disabled=true;try{let g=sessionStorage.getItem("x402_miner_grant")||"";if(!g){const c=inp.value.trim();if(!c)throw new Error("Enter pairing token from node bin/proofpass.mjs miner");const pr=await fetch("http://127.0.0.1:8402/pair",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({pairingToken:c}),targetAddressSpace:"loopback"});const pd=await pr.json();if(!pr.ok||!pd.originToken)throw new Error(pd.error||"Pairing failed");g=pd.originToken;sessionStorage.setItem("x402_miner_grant",g);}const req=JSON.parse(document.getElementById("x402-exp").textContent);const off=req.accepts.find(a=>a.scheme==="work"&&a.extra&&a.extra.lane==="express")||req.accepts[0];const r=await fetch("http://127.0.0.1:8402/solve",{method:"POST",headers:{"content-type":"application/json",authorization:"Bearer "+g},body:JSON.stringify({offer:off}),targetAddressSpace:"loopback"});const d=await r.json();if(!r.ok||!d.solution)throw new Error(d.error||"Solve failed");const sig=btoa(JSON.stringify({x402Version:2,resource:req.resource,accepted:off,payload:{solution:d.solution}}));const p=await fetch(location.href,{headers:{"PAYMENT-SIGNATURE":sig,accept:"text/html"},credentials:"same-origin"});if(p.ok){document.open();document.write(await p.text());document.close();return;}throw new Error("HTTP "+p.status);}catch(e){s.textContent=e.message||String(e);b.disabled=false;}};</script></body></html>`,
		queuePos, active, capLimit, expressOfferJSON)
}
