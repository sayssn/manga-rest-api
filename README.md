# DeiManga Anime REST API (Vercel Edge)

A lightweight, **100% pure-anime** REST API gateway for Indonesian anime providers running on **Vercel Edge Runtime (Singapore — `sin1`)** with bounded LRU in-memory caching, CDN edge caching (`stale-while-revalidate`), `AsyncLocalStorage`-isolated request contexts, and strict SSRF/input hardening.

> **Pure Anime Scope:** All legacy manga providers (`komikindo`, `bacakomik`, `komiku`), raw HTML proxy routes, novel routes, and Cloudflare-blocked dead providers (`animesail`, `animasu`, `sokuja`) have been removed. Unrecognized paths return `404`.

---

## Status & Runtime

| Property | Value |
| --- | --- |
| Name | DeiManga Anime REST API |
| Platform | Vercel Edge Runtime (`runtime: "edge"`) |
| Primary Region | Singapore (`sin1`) |
| Active Providers | 8 (`otakudesu`, `samehadaku`, `ylnime`, `oploverz`, `anoboy`, `kuramanime`, `nimegami`, `animeindo`) |
| Multi-Provider Search Pool | `otakudesu`, `samehadaku`, `ylnime`, `oploverz`, `anoboy` |
| Multi-Provider Feed / Catalog Pool | `otakudesu`, `samehadaku`, `ylnime`, `oploverz` |
| Allowed HTTP Methods | `GET`, `HEAD`, `OPTIONS` (`405 Method Not Allowed` for others) |
| Response Format | Compact JSON (`Content-Type: application/json; charset=UTF-8`) |
| Direct / Playable Mirrors | Pixeldrain Direct MP4, ODCloud Direct MP4, AnimeVerse/AnimeKita Direct MP4, Filedon, Vidhide HLS, Blogspot |

## Base URL

```text
https://deimanga-rest-api.vercel.app
```

---

## Endpoints

### Health Check

```http
GET /
GET /health
```

Returns service status, active `anime_providers`, supported `endpoints`, and ISO timestamp.

---

### Multi-Provider Aggregated Endpoints

These endpoints fan out concurrently with per-provider `AbortController` timeouts (`4500ms`), deduplicate cross-provider titles via canonical title matching (`canonicalAnimeKey` / `mergeAnimeItems`), and return `502` if all upstream providers fail.

#### 1. Multi-Provider Search
```http
GET /api/anime/search?q=:query&page=:page
GET /api/anime/all/search?q=:query&page=:page
```
Example: `/api/anime/search?q=bleach&page=1`

#### 2. Multi-Provider Feed
```http
GET /api/anime/feed
GET /api/anime/all/feed
```
Returns merged `featured`, `latestEpisodes`, `ongoing`, and `popular` lists across `otakudesu`, `samehadaku`, `ylnime`, and `oploverz`.

#### 3. Multi-Provider (or Single-Provider) Catalog
```http
GET /api/anime/catalog?page=:page&provider=:provider&status=:status&format=:format&genre=:genre
GET /api/anime/all/catalog?page=:page&provider=:provider&status=:status&format=:format&genre=:genre
```
- Omit `provider` (or pass `provider=all`) to merge across `otakudesu`, `samehadaku`, `ylnime`, and `oploverz`.
- Pass a valid `provider` (e.g. `provider=otakudesu`) to query a single provider. Invalid `provider` values return `400 Bad Request`.

#### 4. Live Airing Schedule (WIB)
```http
GET /api/anime/schedule
```
Scrapes live ongoing pages from Otakudesu, filters concluded/stale series, and returns current WIB `today` (`senin`–`minggu`) plus grouped daily schedules (`senin`–`minggu`, `random`).

---

### Single-Provider Endpoints

Replace `:provider` with any active provider (case-insensitive, normalized to lowercase):
`otakudesu`, `samehadaku`, `ylnime`, `oploverz`, `anoboy`, `kuramanime`, `nimegami`, or `animeindo`.

#### 5. Provider Search
```http
GET /api/anime/:provider/search?q=:query&page=:page
```
Example: `/api/anime/otakudesu/search?q=ao+no+hako&page=1`

#### 6. Provider Latest Updates
```http
GET /api/anime/:provider/latest?page=:page
```
Example: `/api/anime/samehadaku/latest?page=1`

#### 7. Provider Feed
```http
GET /api/anime/:provider/feed
```
Example: `/api/anime/ylnime/feed`

#### 8. Provider Catalog
```http
GET /api/anime/:provider/catalog?page=:page&status=:status&format=:format&genre=:genre
```
Example: `/api/anime/animeindo/catalog?page=1&genre=action`

#### 9. Anime Detail & Episode List
```http
GET /api/anime/:provider/detail/:slug
```
Example: `/api/anime/otakudesu/detail/ao-hako-s2-sub-indo`

#### 10. Episode Stream Sources
```http
GET /api/anime/:provider/episode/:slug
GET /api/anime/:provider/episode?url=:providerEpisodeUrl
```
Example: `/api/anime/otakudesu/episode?url=https%3A%2F%2Fotakudesu.blog%2Fepisode%2Fanh-s2-episode-1-sub-indo%2F`

---

## Query Parameters

| Parameter | Applicable Routes | Validation / Behavior |
| --- | --- | --- |
| `q` | `/search` | Search query string (trimmed). Empty `q` returns `200` with `items: []` and `Cache-Control: no-store`. |
| `page` | `/latest`, `/catalog`, `/search` | Integer clamped to `1..500` (defaults to `1` on invalid/non-positive input). |
| `provider` | `/api/anime/catalog` | `all` or one of the 8 active provider IDs. Invalid values return `400`. |
| `status` | `/catalog` | Optional filter (e.g. `ongoing`, `completed`). Rejects path traversal / control characters (`400`). |
| `format` | `/catalog` | Optional format filter (e.g. `tv`, `movie`). Rejects path traversal / control characters (`400`). |
| `genre` | `/catalog` | Optional genre slug. Rejects path traversal / slashes / control characters (`400`). |
| `url` | `/episode` | Full upstream episode URL. Strictly validated against the selected provider's host allowlist (`400` on violation). |
| `refresh` | All anime routes | Pass `refresh=1` or `refresh=true` to bypass in-memory + HTML caches and emit `Cache-Control: no-store`. |

---

## Supported Provider Matrix

| Provider | Domain(s) | Multi-Search | Feed / Latest | Catalog | Detail & Episodes | Streams |
| --- | --- | :---: | :---: | :---: | :---: | :---: |
| `otakudesu` | `otakudesu.blog` / `.cloud` / `.best` | ✓ | ✓ | ✓ (+ Schedule) | ✓ | ✓ (ODCloud, Pixeldrain, Filedon, Vidhide) |
| `samehadaku` | `v2.samehadaku.how` | ✓ | ✓ | ✓ (Latest) | ✓ | ✓ (Pixeldrain, Filedon, Vidhide, Blogspot) |
| `ylnime` | `ylnime.com` | ✓ | ✓ | ✓ | ✓ | ✓ (Direct MP4/HLS, Pixeldrain) |
| `oploverz` | `oploverz.ch` | ✓ | ✓ | ✓ | ✓ | ✓ (Blogspot, Direct MP4, Mirrors) |
| `anoboy` | `anoboy.be` | ✓ | ✓ | ✓ (Latest) | ✓ | ✓ (Blogspot, Mirrors) |
| `kuramanime` | `v20.kuramanime.ing` | - | ✓ | ✓ (Latest) | ✓ | ✓ (Direct MP4/HLS, Embeds) |
| `nimegami` | `nimegami.id` | - | ✓ | ✓ (Latest) | ✓ | ✓ (Direct MP4/HLS, Player) |
| `animeindo` | `animeindo.me` | - | ✓ | ✓ | ✓ | ✓ (Vidhide, Filedon, Direct, Blogspot) |

---

## Caching & Anti-Poisoning Policy

| Route Class | Edge `Cache-Control` Header | In-Memory TTL |
| --- | --- | --- |
| Feed / Latest (`/feed`, `/latest`) | `public, s-maxage=300, stale-while-revalidate=1800` | 300s (5 min) |
| Search / Catalog (`/search`, `/catalog`) | `public, s-maxage=600, stale-while-revalidate=3600` | 600s / 300s |
| Episode Streams (`/episode`) | `public, s-maxage=900, stale-while-revalidate=3600` | 1800s (30 min) |
| Detail / Schedule (`/detail`, `/schedule`) | `public, s-maxage=1800, stale-while-revalidate=86400` | 1800s (30 min) |
| `?refresh=1` or `?refresh=true` | `no-store` | Bypassed |
| Empty scraped payloads (`items: []`, `episodes: []`, `streams: []`, `total: 0`) | `no-store` | Not cached |
| Error responses (`4xx` / `5xx`) | `no-store` | Not cached |

- **Bounded HTML Cache:** Upstream HTML responses are deduplicated in-flight and memoized for 60s in a true-LRU cache capped at **35 entries** and **~10 MB** total memory, keyed by `${url}|${headersKey}` and bypassed on refresh requests.
- **Cloudflare Challenge Detection:** HTTP `200` bot-challenge pages (`cf-browser-verification`, `Just a moment...`, `Attention Required! | Cloudflare`, `checking your browser`, `cdn-cgi/challenge-platform`) throw immediately and are never cached.

---

## Security Protections

- **Strict SSRF Host Allowlist (`assertAllowedHost`):** Every `?url=` parameter, `http`-prefixed `:slug`, and secondary mirror redirect fetch is validated to allow only `http:`/`https:`, reject userinfo (`user:pass@host`), reject IP literals (`127.0.0.1`, `[::1]`, numeric/hex IPs, `localhost`, `.local`, `.internal`), and require an exact or subdomain match against the target provider's configured domain(s). Violations return `400 Bad Request`.
- **Input & Path Traversal Validation:** Rejects `..` / `%2e%2e`, backslashes, protocol-relative URLs (`//...`), and control characters in slugs and query filters; clamps `page` to `1..500`; validates URL encoding cleanly.
- **HTTP Method Restriction:** Only `GET`, `HEAD`, and `OPTIONS` are accepted; `POST`, `PUT`, `DELETE`, `PATCH`, etc. return `405 Method Not Allowed`.
- **No Internal Error Leakage:** Upstream failures log internally and return a generic `502` JSON error (`{"status":"error","message":"Upstream provider error"}`) instead of raw exception messages.
- **Edge-Safe Base64 Decoding:** Uses Web-standard `atob` + `TextDecoder` (`safeDecodeBase64`) with zero reliance on Node's `Buffer`.

---

## Local Testing

Requires Node.js 18+ (uses the built-in `node:test` runner, zero external dependencies).

Run the deterministic offline unit test suite:

```bash
npm test
```

Or directly:

```bash
node --test tests/*.test.mjs
```

---

## Deployment

Deployed automatically to Vercel Edge (`sin1`) from the `main` branch using `vercel.json` rewrites (`/(.*) -> /api/index.js`).
