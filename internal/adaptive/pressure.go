package adaptive

import (
	"container/list"
	"hash/maphash"
	"sync"
	"time"
)

// Pressure is short-lived, per gateway and independent of global traffic.
// Match the points and thresholds in src/admission.mjs.
type Pressure struct {
	mu      sync.Mutex
	seed    maphash.Seed
	records map[uint64]*list.Element
	lru     list.List
}

type activity struct {
	key    uint64
	points int
	tick   int64
}

func NewPressure() *Pressure {
	return &Pressure{seed: maphash.MakeSeed(), records: make(map[uint64]*list.Element)}
}

func (p *Pressure) Tier(host, ip, class string, now time.Time, add int) int {
	key := maphash.String(p.seed, host+"\x00"+ip+"\x00"+class)
	tick := now.Unix() / 2
	p.mu.Lock()
	defer p.mu.Unlock()
	points := min(96, add)
	if prev := p.records[key]; prev != nil {
		entry := prev.Value.(*activity)
		remaining := max(0, entry.points-int(max(0, tick-entry.tick)))
		points = min(96, remaining+add)
		if points == 0 {
			p.lru.Remove(prev)
			delete(p.records, key)
			return 0
		}
		entry.points, entry.tick = points, tick
		p.lru.MoveToFront(prev)
	} else if points > 0 {
		if p.lru.Len() >= 8192 {
			evicted := p.lru.Remove(p.lru.Back()).(*activity)
			delete(p.records, evicted.key)
		}
		p.records[key] = p.lru.PushFront(&activity{key, points, tick})
	}
	tier := 0
	for _, threshold := range [...]int{12, 24, 48, 96} {
		if points >= threshold {
			tier++
		}
	}
	return tier
}
