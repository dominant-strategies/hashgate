package replay

import (
	"sync"
	"time"
)

type Status string

const (
	Consumed Status = "consumed"
	Settled  Status = "settled"
	Conflict Status = "conflict"
)

type Store interface {
	Consume(fingerprint, binding string, expiresAt time.Time) Status
}

type entry struct {
	binding   string
	expiresAt time.Time
}

type MemoryStore struct {
	mu      sync.Mutex
	entries map[string]entry
	ops     int
}

func NewMemoryStore() *MemoryStore {
	return &MemoryStore{
		entries: make(map[string]entry),
	}
}

func (m *MemoryStore) Consume(fingerprint, binding string, expiresAt time.Time) Status {
	now := time.Now()
	m.mu.Lock()
	defer m.mu.Unlock()

	m.ops++
	if m.ops%256 == 0 {
		for k, v := range m.entries {
			if !v.expiresAt.After(now) {
				delete(m.entries, k)
			}
		}
	}

	if existing, ok := m.entries[fingerprint]; ok && existing.expiresAt.After(now) {
		if existing.binding == binding {
			return Settled
		}
		return Conflict
	}

	m.entries[fingerprint] = entry{
		binding:   binding,
		expiresAt: expiresAt,
	}
	return Consumed
}
