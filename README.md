# DeiManga REST API (Manga & Anime)

A high-performance, lightweight REST API gateway for Indonesian **Manga** and **Anime** providers running on **Vercel Edge (Singapore - `sin1`)** with in-memory + CDN edge caching (`stale-while-revalidate`) and `AsyncLocalStorage`-isolated request contexts.

## Status

| Property | Value |
| --- | --- |
| Name | DeiManga REST API |
| Platform | Vercel Edge / Serverless Runtime |
| Primary Region | Singapore (`sin1`) |
| Status | Operational |
| Manga Providers | 3 (`komikindo`, `bacakomik`, `komiku`) |
| Anime Providers | 5 (`samehadaku`, `otakudesu`, `animeindo`, `kuramanime`, `nimegami`) |
| API Format | JSON |
| Direct Streaming | Pixeldrain MP4, ODCloud MP4, Filedon Cloudflare R2, Vidhide HLS |

## Base URL

```text
https://deimanga-rest-api.vercel.app
```

### Health Check

```http
GET /
GET /health
```

---

## Manga Endpoints

Replace `:provider` with `komikindo`, `bacakomik`, or `komiku`.

### Search
```http
GET /api/:provider/search?q=:query
```
Example: `/api/komikindo/search?q=solo`

### Latest Updates
```http
GET /api/:provider/latest?page=:page
```

### Manhwa & Manhua
```http
GET /api/:provider/manhwa?page=:page
GET /api/:provider/manhua?page=:page
```

### Genres & Filter
```http
GET /api/:provider/genres
GET /api/:provider/genres/:genre?page=:page
```

### Manga Detail
```http
GET /api/:provider/manga/:slug
```

### Chapters
```http
GET /api/:provider/chapters/:slug
```

### Chapter Pages (Reader)
```http
GET /api/:provider/chapter/:chapterSlug
```

### Raw Scraper Proxy Fallback
```http
GET /:provider/*
```
Supports `/komikindo/*`, `/bacakomik/*`, and `/komiku/*`.

---

## Anime Endpoints

Replace `:provider` with `samehadaku`, `otakudesu`, `animeindo`, `kuramanime`, or `nimegami`.
Pass `?refresh=1` (or `?refresh=true`) on supported endpoints to bypass cache.

### 1. Multi-Provider Anime Search
Concurrent search across `otakudesu`, `animeindo`, and `samehadaku`:
```http
GET /api/anime/search?q=:query
GET /api/anime/all/search?q=:query
```

### 2. Anime Catalog (Single & Multi-Provider)
```http
GET /api/anime/catalog?page=:page&provider=:provider&status=:status&format=:format&genre=:genre
GET /api/anime/all/catalog?page=:page&provider=:provider&status=:status&format=:format&genre=:genre
GET /api/anime/:provider/catalog?page=:page&status=:status&format=:format&genre=:genre
```

### 3. Live Airing Schedule
Scrapes live ongoing pages from Otakudesu, filters concluded series, and returns WIB `today` + grouped day schedules (`senin`–`minggu`, `random`):
```http
GET /api/anime/schedule
```

### 4. Latest Anime Updates
```http
GET /api/anime/:provider/latest?page=:page
```
Example: `/api/anime/otakudesu/latest?page=1`

### 5. Anime Feed (Featured, Latest, Ongoing, Popular)
```http
GET /api/anime/:provider/feed
```
Example: `/api/anime/animeindo/feed`

### 6. Provider Search
```http
GET /api/anime/:provider/search?q=:query
```
Example: `/api/anime/otakudesu/search?q=ao+no+hako`

### 7. Anime Detail & Episode List
```http
GET /api/anime/:provider/detail/:slug
```
Example: `/api/anime/otakudesu/detail/ao-hako-s2-sub-indo`

### 8. Episode Stream Sources
```http
GET /api/anime/:provider/episode/:slug
GET /api/anime/:provider/episode?url=:providerEpisodeUrl
```
Example: `/api/anime/otakudesu/episode?url=https%3A%2F%2Fotakudesu.blog%2Fepisode%2Fanh-s2-episode-1-sub-indo%2F`

---

## Supported Provider Matrix

| Feature | KomikIndo | BacaKomik | Komiku | Samehadaku | Otakudesu | AnimeIndo | Kuramanime | Nimegami |
| --- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| Category | Manga | Manga | Manga | Anime | Anime | Anime | Anime | Anime |
| Search | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Feed / Latest | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Catalog / Schedule | - | - | - | - | ✓ (Schedule & Catalog) | ✓ (Catalog) | - | - |
| Detail & List | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Reader / Streams | ✓ | ✓ | ✓ | ✓ (Direct MP4) | ✓ (Direct MP4) | ✓ (HLS / MP4) | ✓ | ✓ |

---

## Reliability & Fallback Strategy

```text
Client Application / Mobile App
             │
             ▼
  DeiManga REST API (Vercel Edge Singapore)
             │
     ┌───────┴───────┐
  Success          Failure
     │               │
     ▼               ▼
Return JSON     Internal Backend Scraper Fallback
```

## Deployment

Pushes to the `main` branch automatically trigger Vercel deployment:

```bash
git add .
git commit -m "feat: update manga and anime endpoints"
git push origin main
```
