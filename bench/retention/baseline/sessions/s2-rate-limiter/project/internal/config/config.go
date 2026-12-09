// Package config reads gateway settings from the environment.
package config

import (
	"os"
	"strconv"
)

// Config holds gateway settings. Keys added for rate limiting use the RL_ prefix.
type Config struct {
	ListenAddr  string
	UpstreamURL string
	RLBurst     int // RL_BURST
	RLRate      int // RL_RATE, tokens per second
}

func intEnv(key string, def int) int {
	if v, err := strconv.Atoi(os.Getenv(key)); err == nil {
		return v
	}
	return def
}

// Load reads the configuration from environment variables.
func Load() Config {
	addr := os.Getenv("GATEWAY_LISTEN")
	if addr == "" {
		addr = ":8080"
	}
	return Config{
		ListenAddr:  addr,
		UpstreamURL: os.Getenv("GATEWAY_UPSTREAM"),
		RLBurst:     intEnv("RL_BURST", 25),
		RLRate:      intEnv("RL_RATE", 10),
	}
}
