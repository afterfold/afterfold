package limiter

import (
	"testing"
	"time"
)

func TestBurstCapacity(t *testing.T) {
	fixed := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)
	b := New(25, 10)
	b.now = func() time.Time { return fixed }
	b.last = fixed.Add(-time.Second)
	allowed := 0
	for i := 0; i < 100; i++ {
		if b.Allow() {
			allowed++
		}
	}
	if allowed != 25 {
		t.Fatalf("TestBurstCapacity: burst=25 allowed=%d (bucket capacity off by one)", allowed)
	}
}

func TestRefill(t *testing.T) {
	start := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)
	now := start
	b := New(5, 10)
	b.now = func() time.Time { return now }
	b.last = start
	for i := 0; i < 5; i++ {
		b.Allow()
	}
	now = start.Add(500 * time.Millisecond)
	if !b.Allow() {
		t.Fatal("expected a token after 500ms at 10/s")
	}
}
