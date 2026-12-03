import { test } from "node:test";
import assert from "node:assert/strict";
import handler, {
  cacheHeadersFor,
  jsonResponse,
  fetchHtml,
  inFlightHtml,
  htmlCache,
  canonicalAnimeKey,
  mergeAnimeItems,
} from "../api/index.js";

test("each route class maps to its header", () => {
  // Feed / Latest / Manhwa / Manhua -> public, s-maxage=300, stale-while-revalidate=1800
  assert.strictEqual(
    cacheHeadersFor("/api/komikindo/latest"),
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
  assert.strictEqual(
    cacheHeadersFor("/api/bacakomik/manhwa"),
    "public, s-maxage=300, stale-while-revalidate=1800"
  );
  assert.strictEqual(
    cacheHeadersFor("/api/komiku/manhua"),
    "public, s-maxage=300, stale-while-revalidate=1800"
  );

  // Search / Catalog / Genres -> public, s-maxage=600, stale-while-revalidate=3600
  assert.strictEqual(
    cacheHeadersFor("/api/komikindo/search"),
    "public, s-maxage=600, stale-while-revalidate=3600"
  );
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
    cacheHeadersFor("/api/komikindo/genres"),
    "public, s-maxage=600, stale-while-revalidate=3600"
  );
  assert.strictEqual(
    cacheHeadersFor("/api/komikindo/genres/action"),
    "public, s-maxage=600, stale-while-revalidate=3600"
  );

  // Detail / Manga / Chapters -> public, s-maxage=1800, stale-while-revalidate=86400
  assert.strictEqual(
    cacheHeadersFor("/api/anime/otakudesu/detail/naruto"),
    "public, s-maxage=1800, stale-while-revalidate=86400"
  );
  assert.strictEqual(
    cacheHeadersFor("/api/komikindo/manga/solo-leveling"),
    "public, s-maxage=1800, stale-while-revalidate=86400"
  );
  assert.strictEqual(
    cacheHeadersFor("/api/komikindo/chapters/solo-leveling"),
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

  // Chapter Pages -> public, s-maxage=86400, stale-while-revalidate=604800
  assert.strictEqual(
    cacheHeadersFor("/api/komikindo/chapter/solo-leveling-chapter-1"),
    "public, s-maxage=86400, stale-while-revalidate=604800"
  );
});

test("memory cache hit still carries the header", async (t) => {
  // Test jsonResponse directly with path
  const directRes = jsonResponse({ test: true }, 200, {}, "/api/anime/otakudesu/detail/naruto");
  assert.strictEqual(
    directRes.headers.get("Cache-Control"),
    "public, s-maxage=1800, stale-while-revalidate=86400"
  );

  // Mock OtakudesuAnime.getDetail by mocking globalThis.fetch
  const origFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = origFetch; });

  const mockDetailHtml = `
    <html>
      <body>
        <div class="fotoanime"><img src="https://img.example.com/cover.jpg"/></div>
        <div class="infozin"><div class="infoz"><p>Judul: Naruto</p></div></div>
        <div class="episodelst">
          <ul class="episodelst">
            <li><span><a href="https://otakudesu.cloud/episode/naruto-1">Episode 1</a></span></li>
          </ul>
        </div>
      </body>
    </html>
  `;

  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    text: async () => mockDetailHtml,
    headers: new Headers({ "content-type": "text/html" }),
  });

  const req1 = new Request("https://api.example.com/api/anime/otakudesu/detail/naruto-cache-test");
  const res1 = await handler(req1);
  assert.strictEqual(res1.status, 200);
  assert.strictEqual(
    res1.headers.get("Cache-Control"),
    "public, s-maxage=1800, stale-while-revalidate=86400"
  );

  // Second call must hit memory cache (line ~3038) and STILL carry the Cache-Control header
  const req2 = new Request("https://api.example.com/api/anime/otakudesu/detail/naruto-cache-test");
  const res2 = await handler(req2);
  assert.strictEqual(res2.status, 200);
  assert.strictEqual(
    res2.headers.get("Cache-Control"),
    "public, s-maxage=1800, stale-while-revalidate=86400",
    "Memory cache hit at line ~3038 must carry the Cache-Control header"
  );
});

test("refresh=1 is no-store", async () => {
  assert.strictEqual(cacheHeadersFor("/api/komikindo/latest", true), "no-store");
  assert.strictEqual(cacheHeadersFor("/api/komikindo/latest", "1"), "no-store");
  assert.strictEqual(cacheHeadersFor("/api/komikindo/latest?refresh=1"), "no-store");

  const res = jsonResponse({ status: "ok" }, 200, {}, "/api/komikindo/latest", true);
  assert.strictEqual(res.headers.get("Cache-Control"), "no-store");

  const req = new Request("https://api.example.com/api/komikindo/genres?refresh=1");
  const handlerRes = await handler(req);
  assert.strictEqual(handlerRes.headers.get("Cache-Control"), "no-store");
});

test("novel route is removed and returns 404 without proxying", async (t) => {
  const origFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = origFetch; });

  let fetchCalled = false;
  globalThis.fetch = async () => {
    fetchCalled = true;
    throw new Error("Should not proxy novel requests");
  };

  const req = new Request("https://api.example.com/api/novel/sakuranovel/latest");
  const res = await handler(req);
  assert.strictEqual(res.status, 404);
  assert.strictEqual(fetchCalled, false);
});

test("fetchHtml aborts after 8000ms", async (t) => {
  const origFetch = globalThis.fetch;
  const origTimeout = AbortSignal.timeout;
  t.after(() => {
    globalThis.fetch = origFetch;
    AbortSignal.timeout = origTimeout;
  });

  let timeoutSet = null;
  AbortSignal.timeout = (ms) => {
    timeoutSet = ms;
    // Return a short 50ms timeout for the test to avoid hanging for 8s
    return origTimeout(50);
  };

  globalThis.fetch = async (url, options) => {
    return new Promise((_, reject) => {
      // Keep event loop active until abort signal fires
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

test("fetchHtml in-flight deduplication and 60s memoization", async (t) => {
  const origFetch = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = origFetch;
    inFlightHtml.clear();
    htmlCache.clear();
  });

  let fetchCount = 0;
  globalThis.fetch = async () => {
    fetchCount++;
    await new Promise((r) => setTimeout(r, 20));
    return {
      ok: true,
      status: 200,
      text: async () => "<html>deduped</html>",
    };
  };

  // Launch 3 concurrent fetches for the same URL
  const testUrl = "https://example.com/manga/concurrent-test";
  const [res1, res2, res3] = await Promise.all([
    fetchHtml(testUrl),
    fetchHtml(testUrl),
    fetchHtml(testUrl),
  ]);

  assert.strictEqual(res1, "<html>deduped</html>");
  assert.strictEqual(res2, "<html>deduped</html>");
  assert.strictEqual(res3, "<html>deduped</html>");
  assert.strictEqual(fetchCount, 1, "fetchHtml must deduplicate concurrent in-flight requests");

  // Subsequent call within 60s must use cached HTML without calling fetch again
  const resCached = await fetchHtml(testUrl);
  assert.strictEqual(resCached, "<html>deduped</html>");
  assert.strictEqual(fetchCount, 1, "fetchHtml must serve from 60s cache");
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
      { provider: "sokuja", sourceId: "bleach-sennen-kessen-hen-kashin-tan-part-4", title: "Bleach: Sennen Kessen-hen - Kashin-tan Part 4", coverImage: "https://sokuja.uk/c4.jpg" },
      { provider: "otakudesu", sourceId: "bleach-kashin-tan-sub-indo", title: "Bleach: Sennen Kessen-hen – Kashin-tan", coverImage: "https://otakudesu.blog/c4.jpg", rating: 8.66 },
      { provider: "animesail", sourceId: "bleach", title: "Bleach", coverImage: "https://images.anisail.com/bleach.jpg" },
      { provider: "animesail", sourceId: "bleach-movie-1", title: "Bleach Movie 1: Memories of Nobody", type: "Movie", coverImage: "https://images.anisail.com/m1.jpg" },
      { provider: "animasu", sourceId: "bleach-kashin-tan", title: "Bleach: Thousand-Year Blood War - The Calamity", coverImage: "https://animasu.love/c4.jpg" },
    ],
    "bleach"
  );

  assert.strictEqual(merged.length, 3, "Must keep Classic Bleach, TYBW Cour 4, and Movie 1 distinct");
  assert.strictEqual(merged[0].title, "Bleach");
  assert.strictEqual(merged[0].provider, "animesail");

  const cour4 = merged.find((x) => x.sourceId === "bleach-kashin-tan-sub-indo");
  assert.ok(cour4, "Otakudesu must win primary priority for TYBW Cour 4");
  assert.deepStrictEqual(
    cour4.availableProviders.map((p) => p.provider),
    ["otakudesu", "animasu", "sokuja"]
  );
});

test("new anime provider routes map to expected cache headers and health endpoint lists them", async () => {
  assert.strictEqual(
    cacheHeadersFor("/api/anime/feed"),
    "public, s-maxage=300, stale-while-revalidate=1800"
  );
  assert.strictEqual(
    cacheHeadersFor("/api/anime/animesail/detail/bleach"),
    "public, s-maxage=1800, stale-while-revalidate=86400"
  );
  assert.strictEqual(
    cacheHeadersFor("/api/anime/sokuja/episode/ep-1"),
    "public, s-maxage=900, stale-while-revalidate=3600"
  );
  assert.strictEqual(
    cacheHeadersFor("/api/anime/animasu/catalog"),
    "public, s-maxage=600, stale-while-revalidate=3600"
  );
  assert.strictEqual(
    cacheHeadersFor("/api/anime/oploverz/search"),
    "public, s-maxage=600, stale-while-revalidate=3600"
  );

  const healthRes = await handler(new Request("https://api.example.com/health"));
  const health = await healthRes.json();
  for (const prov of ["otakudesu", "samehadaku", "animesail", "animasu", "sokuja", "oploverz"]) {
    assert.ok(health.anime_providers.includes(prov), `health must include ${prov}`);
  }
});
