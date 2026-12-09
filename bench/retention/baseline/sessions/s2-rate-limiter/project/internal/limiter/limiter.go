// Package limiter implements per-client request limiting for the gateway.
package limiter

import (
	"sync"
	"time"
)

// Bucket is a token bucket: it holds up to Burst tokens and refills at Rate tokens per second.
type Bucket struct {
	mu     sync.Mutex
	Burst  int
	Rate   float64
	tokens float64
	last   time.Time
	now    func() time.Time
}

// New returns a full bucket.
func New(burst int, rate float64) *Bucket {
	return &Bucket{Burst: burst, Rate: rate, tokens: float64(burst), now: time.Now, last: time.Now()}
}

// Allow reports whether one request may pass now, taking a token if so.
func (b *Bucket) Allow() bool {
	b.mu.Lock()
	defer b.mu.Unlock()
	t := b.now()
	b.tokens += t.Sub(b.last).Seconds() * b.Rate
	if b.tokens > float64(b.Burst)+1 {
		b.tokens = float64(b.Burst) + 1
	}
	b.last = t
	if b.tokens >= 1 {
		b.tokens--
		return true
	}
	return false
}
