# Multi-stage ProofPass container (embeds 3.1 KB WASM solver, <24 KB 402 page, <proofpass-verify> widget, and Caddy v2 auto-TLS)
FROM node:22-alpine AS wasm-builder
WORKDIR /src
COPY package.json ./
COPY scripts ./scripts
COPY ui ./ui
COPY internal/dashboard ./internal/dashboard
RUN node ./scripts/build.mjs

FROM caddy:2.9-builder-alpine AS caddy-builder
WORKDIR /src
COPY go.mod ./
COPY caddy ./caddy
COPY cmd ./cmd
COPY internal ./internal
COPY issuer ./issuer
COPY embedded/assets.go ./embedded/assets.go
COPY --from=wasm-builder /src/embedded ./embedded
RUN xcaddy build \
    --with github.com/dominant-strategies/proofpass/caddy=/src/caddy \
    --with github.com/dominant-strategies/proofpass=/src

FROM caddy:2.9-alpine
COPY --from=caddy-builder /usr/bin/caddy /usr/bin/caddy
COPY Caddyfile.example /etc/caddy/Caddyfile
EXPOSE 80 443 443/udp
CMD ["caddy", "run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"]
