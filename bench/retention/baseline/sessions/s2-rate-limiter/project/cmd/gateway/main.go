package main

import (
	"log"
	"net/http"
	"net/http/httputil"
	"net/url"

	"example.com/gateway/internal/config"
)

func main() {
	cfg := config.Load()
	up, err := url.Parse(cfg.UpstreamURL)
	if err != nil || cfg.UpstreamURL == "" {
		log.Fatal("GATEWAY_UPSTREAM must be a URL")
	}
	proxy := httputil.NewSingleHostReverseProxy(up)
	log.Printf("gateway listening on %s", cfg.ListenAddr)
	log.Fatal(http.ListenAndServe(cfg.ListenAddr, proxy))
}
