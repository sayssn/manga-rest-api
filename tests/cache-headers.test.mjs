import { test } from "node:test";
import assert from "node:assert/strict";
import handler, {
  cacheHeadersFor,
  jsonResponse,
  fetchHtml,
  inFlightHtml,
  htmlCache,
  memoryCache,
  canonicalAnimeKey,
  mergeAnimeItems,
  safeDecodeBase64,
  assertAllowedHost,
  isCloudflareChallenge,
} from "../api/index.js";

function clearCaches() {
  memoryCache.clear();
  htmlCache.clear();
  inFlightHtml.clear();
}

test("each pure anime route class maps to its cache header", () => {
  // Feed / Latest -> public, s-maxage=300, stale-while-revalidate=1800
  assert.strictEqual(
    cacheHeadersFor("/api/anime/feed"),
    "public, s-maxage=300, stale-while-revalidate=1800"
  );
  assert.strictEqual(
    cacheHeadersFor("/api/anime/otakudesu/latest"),
    "public, s-maxage=300, stale-while-revalidate=1800"
  );
  assert.strictEqual(
    cacheHeadersFor("/api/anime/animeindo/feed"),
    "public, s-maxage=300, stale-while-revalidate=1800"
  );

  // Search / Catalog -> public, s-maxage=600, stale-while-revalidate=3600
  assert.strictEqual(
    cacheHeadersFor("/api/anime/catalog"),
    "public, s-maxage=600, stale-while-revalidate=3600"
  );
  assert.strictEqual(
    cacheHeadersFor("/api/anime/otakudesu/catalog"),
    "public, s-maxage=600, stale-while-revalidate=3600"
  );
  assert.strictEqual(
    cacheHeadersFor("/api/anime/search"),
    "public, s-maxage=600, stale-while-revalidate=3600"
  );
  assert.strictEqual(
    cacheHeadersFor("/api/anime/oploverz/search"),
    "public, s-maxage=600, stale-while-revalidate=3600"
  );

  // Detail / Schedule -> public, s-maxage=1800, stale-while-revalidate=86400
  assert.strictEqual(
    cacheHeadersFor("/api/anime/otakudesu/detail/naruto"),
    "public, s-maxage=1800, stale-while-revalidate=86400"
  );
  assert.strictEqual(
    cacheHeadersFor("/api/anime/schedule"),
    "public, s-maxage=1800, stale-while-revalidate=86400"
  );

  // Episode -> public, s-maxage=900, stale-while-revalidate=3600
  assert.strictEqual(
    cacheHeadersFor("/api/anime/otakudesu/episode/naruto-1"),
    "public, s-maxage=900, stale-while-revalidate=3600"
  );
  assert.strictEqual(
    cacheHeadersFor("/api/anime/ylnime/episode/ep-1"),
    "public, s-maxage=900, stale-while-revalidate=3600"
  );
});

test("memory cache hit still carries Cache-Control header and refresh=1/true bypasses cache", async (t) => {
  const origFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = origFetch;
    clearCaches();
  });
  clearCaches();

  const directRes = jsonResponse({ test: true }, 200, {}, "/api/anime/otakudesu/detail/naruto");
  assert.strictEqual(
    directRes.headers.get("Cache-Control"),
    "public, s-maxage=1800, stale-while-revalidate=86400"
  );

  let fetchCalls = 0;
  const mockDetailHtml = `
    <html>
      <body>
        <div class="fotoanime"><img src="https://img.example.com/cover.jpg"/></div>
        <div class="infozin"><div class="infoz"><p><b>Judul</b>: Naruto</p></div></div>
        <div class="episodelst">
          <ul>
            <li><a href="https://otakudesu.blog/episode/naruto-1">Episode 1</a></li>
          </ul>
        </div>
      </body>
    </html>
  `;

  globalThis.fetch = async () => {
    fetchCalls++;
    return {
      ok: true,
      status: 200,
      text: async () => mockDetailHtml,
      headers: new Headers({ "content-type": "text/html" }),
    };
  };

  const req1 = new Request("https://api.example.com/api/anime/otakudesu/detail/naruto-cache-test");
  const res1 = await handler(req1);
  assert.strictEqual(res1.status, 200);
  assert.strictEqual(fetchCalls, 1);
  assert.strictEqual(
    res1.headers.get("Cache-Control"),
    "public, s-maxage=1800, stale-while-revalidate=86400"
  );

  // Second call hits memoryCache and still carries Cache-Control
  const req2 = new Request("https://api.example.com/api/anime/otakudesu/detail/naruto-cache-test");
  const res2 = await handler(req2);
  assert.strictEqual(res2.status, 200);
  assert.strictEqual(fetchCalls, 1);
  assert.strictEqual(
    res2.headers.get("Cache-Control"),
    "public, s-maxage=1800, stale-while-revalidate=86400"
  );

  // refresh=1 bypasses both memoryCache and htmlCache and returns no-store
  const req3 = new Request("https://api.example.com/api/anime/otakudesu/detail/naruto-cache-test?refresh=1");
  const res3 = await handler(req3);
  assert.strictEqual(res3.status, 200);
  assert.strictEqual(fetchCalls, 2);
  assert.strictEqual(res3.headers.get("Cache-Control"), "no-store");

  // refresh=true also bypasses both caches and returns no-store
  const req4 = new Request("https://api.example.com/api/anime/otakudesu/detail/naruto-cache-test?refresh=true");
  const res4 = await handler(req4);
  assert.strictEqual(res4.status, 200);
  assert.strictEqual(fetchCalls, 3);
  assert.strictEqual(res4.headers.get("Cache-Control"), "no-store");
});

test("refresh=1 and refresh=true map to no-store", () => {
  assert.strictEqual(cacheHeadersFor("/api/anime/otakudesu/latest", true), "no-store");
  assert.strictEqual(cacheHeadersFor("/api/anime/otakudesu/latest", "1"), "no-store");
  assert.strictEqual(cacheHeadersFor("/api/anime/otakudesu/latest", "true"), "no-store");
  assert.strictEqual(cacheHeadersFor("/api/anime/otakudesu/latest?refresh=1"), "no-store");
  assert.strictEqual(cacheHeadersFor("/api/anime/otakudesu/latest?refresh=true"), "no-store");

  const res = jsonResponse({ status: "ok" }, 200, {}, "/api/anime/otakudesu/latest", true);
  assert.strictEqual(res.headers.get("Cache-Control"), "no-store");
});

test("removed manga, novel, and raw proxy routes return 404 without calling fetch", async (t) => {
  const origFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = origFetch; });

  let fetchCalled = false;
  globalThis.fetch = async () => {
    fetchCalled = true;
    throw new Error("Should not call fetch for removed routes");
  };

  const removedPaths = [
    "/komiku",
    "/komiku@evil.com",
    "/komikindo/daftar-komik",
    "/bacakomik/latest",
    "/api/komikindo/latest",
    "/api/komikindo/search?q=solo",
    "/api/komikindo/genres",
    "/api/bacakomik/manhwa",
    "/api/komiku/manga/naruto",
    "/api/komiku/chapters/naruto",
    "/api/komiku/chapter/naruto-1",
    "/api/novel/sakuranovel/latest",
  ];

  for (const p of removedPaths) {
    const res = await handler(new Request(`https://api.example.com${p}`));
    assert.strictEqual(res.status, 404, `Expected 404 for ${p}, got ${res.status}`);
  }
  assert.strictEqual(fetchCalled, false, "fetch must never be invoked for removed routes");
});

test("SSRF and path traversal inputs return 400 without calling fetch", async (t) => {
  const origFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = origFetch; });

  let fetchCalled = false;
  globalThis.fetch = async () => {
    fetchCalled = true;
    throw new Error("Should not fetch disallowed URLs");
  };

  const badRequests = [
    "/api/anime/otakudesu/episode?url=https://evil.com/x",
    "/api/anime/otakudesu/episode?url=https://otakudesu.blog@evil.com/x",
    "/api/anime/otakudesu/episode?url=http://127.0.0.1/admin",
    "/api/anime/otakudesu/episode?url=http://[::1]/secret",
    "/api/anime/otakudesu/episode?url=file:///etc/passwd",
    "/api/anime/samehadaku/episode?url=https://evil-samehadaku.how/ep-1",
    "/api/anime/kuramanime/episode?url=https://evil.com/ep",
    "/api/anime/nimegami/episode?url=https://evil.com/ep",
    "/api/anime/otakudesu/detail/https%3A%2F%2Fevil.com%2Fx",
    "/api/anime/otakudesu/detail/..%2F..%2Fetc%2Fpasswd",
    "/api/anime/animeindo/catalog?genre=../admin",
    "/api/anime/catalog?provider=nonexistent",
    "/api/anime/animesail/latest",
    "/api/anime/animasu/search?q=bleach",
    "/api/anime/sokuja/feed",
  ];

  for (const p of badRequests) {
    const res = await handler(new Request(`https://api.example.com${p}`));
    assert.strictEqual(res.status, 400, `Expected 400 for ${p}, got ${res.status}`);
  }
  assert.strictEqual(fetchCalled, false, "fetch must never be invoked for invalid/SSRF requests");

  // Direct assertAllowedHost checks
  assert.strictEqual(
    assertAllowedHost("https://v2.samehadaku.how/anime/bleach/", ["samehadaku.how"]),
    "https://v2.samehadaku.how/anime/bleach/"
  );
  assert.throws(() => assertAllowedHost("https://samehadaku.how.evil.com/x", ["samehadaku.how"]));
  assert.throws(() => assertAllowedHost("https://user:pass@v2.samehadaku.how/x", ["samehadaku.how"]));
});

test("safeDecodeBase64 works even when globalThis.Buffer is undefined", (t) => {
  const origBuffer = globalThis.Buffer;
  t.after(() => { globalThis.Buffer = origBuffer; });

  globalThis.Buffer = undefined;
  assert.strictEqual(typeof globalThis.Buffer, "undefined");

  // ASCII iframe snippet
  const encodedIframe = btoa('<iframe src="https://callistanise.com/embed/abc123"></iframe>');
  assert.strictEqual(
    safeDecodeBase64(encodedIframe),
    '<iframe src="https://callistanise.com/embed/abc123"></iframe>'
  );

  // UTF-8 multi-byte characters ("Anime • 日本語")
  const utf8Bytes = new TextEncoder().encode("Anime • 日本語");
  let bin = "";
  for (const b of utf8Bytes) bin += String.fromCharCode(b);
  const encodedUtf8 = btoa(bin);
  assert.strictEqual(safeDecodeBase64(encodedUtf8), "Anime • 日本語");

  // Unpadded URL-safe base64
  assert.strictEqual(safeDecodeBase64("aGVsbG8"), "hello");
});

test("empty scraped responses get Cache-Control: no-store and are never cached", async (t) => {
  const origFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = origFetch;
    clearCaches();
  });
  clearCaches();

  // Direct jsonResponse checks
  assert.strictEqual(
    jsonResponse({ status: "success", total: 0, items: [] }, 200, {}, "/api/anime/otakudesu/latest").headers.get("Cache-Control"),
    "no-store"
  );
  assert.strictEqual(
    jsonResponse({ status: "success", total: 0, streams: [] }, 200, {}, "/api/anime/otakudesu/episode/ep-1").headers.get("Cache-Control"),
    "no-store"
  );
  assert.strictEqual(
    jsonResponse({ status: "success", data: { episodes: [] } }, 200, {}, "/api/anime/otakudesu/detail/foo").headers.get("Cache-Control"),
    "no-store"
  );

  // Handler check with empty HTML response
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    text: async () => "<html><body><div>No items here</div></body></html>",
  });

  const res = await handler(new Request("https://api.example.com/api/anime/otakudesu/latest?page=1"));
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.headers.get("Cache-Control"), "no-store");
  assert.strictEqual(memoryCache.size, 0, "Empty response must not be stored in memoryCache");
});

test("compact JSON output has no pretty-print newlines", async () => {
  const res = await handler(new Request("https://api.example.com/health"));
  assert.strictEqual(res.status, 200);
  const text = await res.text();
  assert.strictEqual(text.includes("\n"), false, "JSON response must be compact with no pretty-print newlines");
  const parsed = JSON.parse(text);
  assert.strictEqual(parsed.name, "DeiManga Anime REST API");
});

test("anime search cache key includes page and normalizes provider case", async (t) => {
  const origFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = origFetch;
    clearCaches();
  });
  clearCaches();

  const fetchedUrls = [];
  globalThis.fetch = async (targetUrl) => {
    const u = String(targetUrl);
    fetchedUrls.push(u);
    if (u.includes("/wp-json/")) {
      return { ok: false, status: 404, statusText: "Not Found", text: async () => "" };
    }
    const pageTag = u.includes("/page/2/") ? "Page2" : "Page1";
    return {
      ok: true,
      status: 200,
      text: async () => `
        <article class="animepost">
          <a href="https://v2.samehadaku.how/anime/bleach-${pageTag.toLowerCase()}/" title="Bleach ${pageTag}">
            <h2>Bleach ${pageTag}</h2>
            <img src="https://v2.samehadaku.how/img.jpg"/>
          </a>
        </article>
      `,
    };
  };

  const res1 = await handler(new Request("https://api.example.com/api/anime/Samehadaku/search?q=bleach&page=1"));
  const data1 = await res1.json();
  assert.strictEqual(res1.status, 200);
  assert.strictEqual(data1.provider, "samehadaku");
  assert.strictEqual(data1.items[0].title, "Bleach Page1");

  const res2 = await handler(new Request("https://api.example.com/api/anime/samehadaku/search?q=bleach&page=2"));
  const data2 = await res2.json();
  assert.strictEqual(res2.status, 200);
  assert.strictEqual(data2.items[0].title, "Bleach Page2");
  assert.ok(memoryCache.has("anime:search:samehadaku:bleach:p1"));
  assert.ok(memoryCache.has("anime:search:samehadaku:bleach:p2"));
});

test("HTTP methods: POST/PUT/DELETE return 405, HEAD returns empty body, OPTIONS returns 204", async () => {
  for (const method of ["POST", "PUT", "DELETE", "PATCH"]) {
    const res = await handler(new Request("https://api.example.com/health", { method }));
    assert.strictEqual(res.status, 405, `Expected 405 for ${method}`);
    assert.strictEqual(res.headers.get("Allow"), "GET, HEAD, OPTIONS");
    assert.strictEqual(res.headers.get("Cache-Control"), "no-store");
  }

  const headRes = await handler(new Request("https://api.example.com/health", { method: "HEAD" }));
  assert.strictEqual(headRes.status, 200);
  assert.strictEqual(await headRes.text(), "");

  const optRes = await handler(new Request("https://api.example.com/health", { method: "OPTIONS" }));
  assert.strictEqual(optRes.status, 204);
});

test("Cloudflare challenge HTML throws in fetchHtml and is not cached, and 502 hides raw errors", async (t) => {
  const origFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = origFetch;
    clearCaches();
  });
  clearCaches();

  assert.strictEqual(isCloudflareChallenge("<html><title>Just a moment...</title></html>"), true);
  assert.strictEqual(isCloudflareChallenge("<div id='cf-browser-verification'></div>"), true);
  assert.strictEqual(isCloudflareChallenge("<title>Attention Required! | Cloudflare</title>"), true);
  assert.strictEqual(isCloudflareChallenge("Checking your browser before accessing"), true);
  assert.strictEqual(isCloudflareChallenge("<html><title>Normal Anime Page</title></html>"), false);

  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    text: async () => "<html><head><title>Just a moment...</title></head><body>Checking your browser</body></html>",
  });

  await assert.rejects(fetchHtml("https://otakudesu.blog/ongoing-anime/"), /challenge/i);
  assert.strictEqual(htmlCache.size, 0, "Cloudflare challenge page must never be cached");

  // Route returns 502 with generic message (does not leak internal exception text)
  globalThis.fetch = async () => {
    throw new Error("SECRET_INTERNAL_SOCKET_TOKEN_12345");
  };
  const errRes = await handler(new Request("https://api.example.com/api/anime/otakudesu/latest"));
  assert.strictEqual(errRes.status, 502);
  assert.strictEqual(errRes.headers.get("Cache-Control"), "no-store");
  const errBody = await errRes.json();
  assert.strictEqual(errBody.message, "Upstream provider error");
  assert.strictEqual(JSON.stringify(errBody).includes("SECRET_INTERNAL"), false);
});

test("fetchHtml aborts after 8000ms", async (t) => {
  const origFetch = globalThis.fetch;
  const origTimeout = AbortSignal.timeout;
  t.after(() => {
    globalThis.fetch = origFetch;
    AbortSignal.timeout = origTimeout;
    clearCaches();
  });
  clearCaches();

  let timeoutSet = null;
  AbortSignal.timeout = (ms) => {
    timeoutSet = ms;
    return origTimeout(50);
  };

  globalThis.fetch = async (url, options) => {
    return new Promise((_, reject) => {
      const keepAlive = setTimeout(() => {}, 5000);
      if (options?.signal) {
        options.signal.addEventListener("abort", () => {
          clearTimeout(keepAlive);
          const err = new Error("The operation was aborted");
          err.name = "TimeoutError";
          reject(err);
        });
      }
    });
  };

  await assert.rejects(
    fetchHtml("https://slow.example.com/hang"),
    (err) => err.name === "TimeoutError"
  );
  assert.strictEqual(timeoutSet, 8000, "fetchHtml must configure AbortSignal.timeout(8000)");
});

test("fetchHtml in-flight dedup, 60s memoization, header-aware keys, and 35-entry LRU cap", async (t) => {
  const origFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = origFetch;
    clearCaches();
  });
  clearCaches();

  let fetchCount = 0;
  globalThis.fetch = async (url, opts) => {
    fetchCount++;
    await new Promise((r) => setTimeout(r, 10));
    const tag = opts?.headers?.["X-Test"] || "default";
    return {
      ok: true,
      status: 200,
      text: async () => `<html>${url}:${tag}</html>`,
    };
  };

  const testUrl = "https://example.com/anime/concurrent-test";
  const [res1, res2, res3] = await Promise.all([
    fetchHtml(testUrl),
    fetchHtml(testUrl),
    fetchHtml(testUrl),
  ]);
  assert.strictEqual(res1, `<html>${testUrl}:default</html>`);
  assert.strictEqual(res2, res1);
  assert.strictEqual(res3, res1);
  assert.strictEqual(fetchCount, 1);

  // Subsequent call uses cached HTML
  const resCached = await fetchHtml(testUrl);
  assert.strictEqual(resCached, res1);
  assert.strictEqual(fetchCount, 1);

  // Different customHeaders uses distinct cache key
  const resCustom = await fetchHtml(testUrl, { "X-Test": "custom" });
  assert.strictEqual(resCustom, `<html>${testUrl}:custom</html>`);
  assert.strictEqual(fetchCount, 2);

  // Enforce 35-entry LRU cap
  clearCaches();
  for (let i = 0; i < 40; i++) {
    await fetchHtml(`https://example.com/anime/page-${i}`);
  }
  assert.strictEqual(htmlCache.size, 35, "htmlCache must be capped at 35 entries");
});

test("canonicalAnimeKey & mergeAnimeItems merge cross-provider duplicates without collapsing distinct entries", () => {
  assert.strictEqual(
    canonicalAnimeKey("Bleach: Thousand-Year Blood War - The Calamity"),
    canonicalAnimeKey("Bleach: Sennen Kessen-hen - Kashin-tan Part 4")
  );
  assert.strictEqual(
    canonicalAnimeKey("Dan Da Dan 2nd Season"),
    canonicalAnimeKey("Dandadan Season 2")
  );
  assert.notStrictEqual(
    canonicalAnimeKey("Bleach"),
    canonicalAnimeKey("Bleach: Sennen Kessen-hen")
  );
  assert.notStrictEqual(
    canonicalAnimeKey("Bleach"),
    canonicalAnimeKey("Bleach Movie 1: Memories of Nobody")
  );

  const merged = mergeAnimeItems(
    [
      { provider: "oploverz", sourceId: "bleach-sennen-kessen-hen-kashin-tan", title: "Bleach: Sennen Kessen-hen - Kashin-tan Part 4", coverImage: "https://oploverz.ch/c4.jpg" },
      { provider: "otakudesu", sourceId: "bleach-kashin-tan-sub-indo", title: "Bleach: Sennen Kessen-hen – Kashin-tan", coverImage: "https://otakudesu.blog/c4.jpg", rating: 8.66 },
      { provider: "ylnime", sourceId: "bleach", title: "Bleach", coverImage: "https://ylnime.com/bleach.jpg" },
      { provider: "ylnime", sourceId: "bleach-movie-1", title: "Bleach Movie 1: Memories of Nobody", type: "Movie", coverImage: "https://ylnime.com/m1.jpg" },
      { provider: "ylnime", sourceId: "bleach-kashin-tan-sub-indo", title: "Bleach: Thousand-Year Blood War - The Calamity", coverImage: "https://ylnime.com/c4.jpg" },
    ],
    "bleach"
  );

  assert.strictEqual(merged.length, 3, "Must keep Classic Bleach, TYBW Cour 4, and Movie 1 distinct");
  assert.strictEqual(merged[0].title, "Bleach");
  assert.strictEqual(merged[0].provider, "ylnime");

  const cour4 = merged.find((x) => x.sourceId === "bleach-kashin-tan-sub-indo");
  assert.ok(cour4, "Otakudesu must win primary priority for TYBW Cour 4");
  assert.deepStrictEqual(
    cour4.availableProviders.map((p) => p.provider),
    ["otakudesu", "ylnime", "oploverz"]
  );
});

test("health endpoint lists only active pure-anime providers and excludes dead/manga providers", async () => {
  const healthRes = await handler(new Request("https://api.example.com/health"));
  assert.strictEqual(healthRes.status, 200);
  const health = await healthRes.json();

  assert.strictEqual(health.manga_providers, undefined, "health must not list manga_providers");
  assert.deepStrictEqual(health.anime_providers, [
    "otakudesu",
    "samehadaku",
    "ylnime",
    "oploverz",
    "anoboy",
    "kuramanime",
    "nimegami",
    "animeindo",
  ]);
  for (const dead of ["animesail", "animasu", "sokuja"]) {
    assert.strictEqual(health.anime_providers.includes(dead), false, `health must exclude dead provider ${dead}`);
  }
});

test("Otakudesu parses episodes and genres across otakudesu.show and rotated TLDs", async (t) => {
  const origFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = origFetch;
    clearCaches();
  });
  clearCaches();

  const fetchedUrls = [];
  const mockShowHtml = `
    <html>
      <body>
        <div class="fotoanime"><img src="https://otakudesu.show/wp-content/uploads/2026/10/Black-Clover-Season-2-Sub.jpg"/></div>
        <div class="infozingle">
          <p><b>Judul</b>: Black Clover Season 2</p>
          <p><b>Status</b>: Ongoing</p>
          <p><b>Skor</b>: 8.40</p>
          <p><b>Genre</b>: <a href="https://otakudesu.show/genres/action/">Action</a>, <a href="https://otakudesu.xyz/genres/fantasy/">Fantasy</a></p>
        </div>
        <div class="episodelist">
          <ul>
            <li><span><a href="https://otakudesu.show/episode/blkclv-s2-episode-11-sub-indo/">Black Clover Season 2 Episode 11 Subtitle Indonesia</a></span><span class="zeebr">11 Desember,2026</span></li>
            <li><span><a href="https://otakudesu.xyz/episode/blkclv-s2-episode-10-sub-indo/">Black Clover Season 2 Episode 10 Subtitle Indonesia</a></span><span class="zeebr">4 Desember,2026</span></li>
          </ul>
        </div>
      </body>
    </html>
  `;

  globalThis.fetch = async (targetUrl) => {
    fetchedUrls.push(String(targetUrl));
    return {
      ok: true,
      status: 200,
      text: async () => mockShowHtml,
      headers: new Headers({ "content-type": "text/html" }),
    };
  };

  const res = await handler(new Request("https://api.example.com/api/anime/otakudesu/detail/blk-clver-s2-sub-indo"));
  assert.strictEqual(res.status, 200);
  const body = await res.json();
  assert.strictEqual(fetchedUrls[0], "https://otakudesu.show/anime/blk-clver-s2-sub-indo/");
  assert.deepStrictEqual(body.data.genres, ["Action", "Fantasy"]);
  assert.strictEqual(body.data.episodes.length, 2);
  assert.strictEqual(body.data.episodes[0].episodeNumber, 10);
  assert.strictEqual(body.data.episodes[1].episodeNumber, 11);
  assert.strictEqual(body.data.episodes[1].providerEpisodeUrl, "https://otakudesu.show/episode/blkclv-s2-episode-11-sub-indo/");

  // Legacy otakudesu.blog episode URL is accepted and normalized to otakudesu.show
  const epRes = await handler(
    new Request("https://api.example.com/api/anime/otakudesu/episode?url=https%3A%2F%2Fotakudesu.blog%2Fepisode%2Fblkclv-s2-episode-11-sub-indo%2F")
  );
  assert.strictEqual(epRes.status, 200);
  assert.strictEqual(fetchedUrls[1], "https://otakudesu.show/episode/blkclv-s2-episode-11-sub-indo/");
});
