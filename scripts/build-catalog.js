#!/usr/bin/env node
// Builds server/catalog.json, the movie catalogue ReelMeIn uses when it has no TMDB key.
//
// Sources, all fetched at low volume:
//   Wikipedia  pageviews (what people are reading about this week = trending), plots, critic reception
//   Wikidata   upcoming / in-cinemas / Indian releases, TMDB + IMDb ids, runtime, genres, director, cast
//   IMDb       public suggestion endpoint (poster, MOVIEmeter rank, stars) and the official
//              non-commercial ratings dataset (datasets.imdbws.com)
//   YouTube    trailer ids, with the trailer thumbnail used as a backdrop
//
// Run: node scripts/build-catalog.js

import { writeFile } from "node:fs/promises";
import { createGunzip } from "node:zlib";
import { Readable } from "node:stream";
import readline from "node:readline";

const UA = "ReelMeInCatalogBuilder/1.0 (prototype; low-volume catalogue build)";
const BROWSER_UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const OUT = new URL("../server/catalog.json", import.meta.url);

// well-known films the demo friends have on their lists
const CURATED = [
  "tt1375666", "tt0816692", "tt0468569", "tt6751668", "tt0245429", "tt0110912", "tt0133093", "tt0068646",
  "tt0111161", "tt15398776", "tt15239678", "tt1160419", "tt9362722", "tt4633694", "tt1517268", "tt0120737",
  "tt1856101", "tt2582802", "tt6710474", "tt1187043", "tt5074352", "tt8178634", "tt5311514", "tt0110357",
  "tt0109830", "tt0137523", "tt4154796", "tt0347149", "tt2380307", "tt1049413", "tt3783958", "tt7286456",
  "tt0211915", "tt0088763", "tt0114709", "tt1562872", "tt0986264", "tt5052448", "tt1392190", "tt2543164",
  "tt1798709", "tt2267998", "tt8946378", "tt1285016", "tt2278388",
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const today = new Date();
const iso = (d) => d.toISOString().slice(0, 10);
const daysFromNow = (n) => new Date(Date.now() + n * 864e5);

async function http(url, { json = true, ua = UA, method = "GET", body, headers = {}, retries = 5 } = {}) {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, { method, body, headers: { "user-agent": ua, "api-user-agent": ua, ...headers }, signal: AbortSignal.timeout(45_000) });
      if (res.status === 429 || res.status >= 500) {
        const wait = Number(res.headers.get("retry-after"));
        if (wait > 0 && wait < 60) await sleep(wait * 1000);
        throw new Error(`HTTP ${res.status} ${url.toString().slice(0, 90)}`);
      }
      if (!res.ok) {
        const err = new Error(`HTTP ${res.status} ${url.toString().slice(0, 90)}`);
        err.fatal = true;
        throw err;
      }
      return json ? await res.json() : await res.text();
    } catch (err) {
      if (err.fatal || attempt >= retries) throw err;
      await sleep(3000 * (attempt + 1));
    }
  }
}

async function pool(items, size, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: size }, async () => {
    while (next < items.length) {
      const i = next++;
      try {
        out[i] = await fn(items[i], i);
      } catch (err) {
        console.warn("  !", err.message);
        out[i] = null;
      }
    }
  }));
  return out;
}

const chunk = (arr, n) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));
const qid = (uri) => uri.split("/").pop();

async function sparql(query) {
  const data = await http("https://query.wikidata.org/sparql", {
    method: "POST",
    body: new URLSearchParams({ query }),
    headers: { accept: "application/sparql-results+json", "content-type": "application/x-www-form-urlencoded" },
  });
  return data.results.bindings.map((b) => Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v.value])));
}

// ---------- lists ----------

async function curatedIds() {
  const values = CURATED.map((t) => `"${t}"`).join(" ");
  const rows = await sparql(`SELECT ?film ?imdb WHERE { VALUES ?imdb { ${values} } ?film wdt:P345 ?imdb . }`);
  const byImdb = new Map(rows.map((r) => [r.imdb, qid(r.film)]));
  return CURATED.map((t) => byImdb.get(t)).filter(Boolean);
}

const SKIP_PREFIX = /^(Main_Page|Special:|Wikipedia:|File:|Portal:|Help:|Talk:|Category:|Template:|User:|Draft:)/;

async function trendingIds(limit = 16) {
  const views = new Map();
  for (let d = 1; d <= 7; d++) {
    const ymd = iso(daysFromNow(-d)).replaceAll("-", "/");
    try {
      const data = await http(`https://wikimedia.org/api/rest_v1/metrics/pageviews/top/en.wikipedia/all-access/${ymd}`);
      for (const a of data.items[0].articles) {
        if (SKIP_PREFIX.test(a.article)) continue;
        views.set(a.article, (views.get(a.article) ?? 0) + a.views);
      }
    } catch (err) {
      console.warn("  ! pageviews", ymd, err.message);
    }
  }
  const titles = [...views.entries()].sort((a, b) => b[1] - a[1]).slice(0, 700).map(([t]) => t);

  // article title -> wikidata item
  const itemViews = new Map();
  for (const group of chunk(titles, 50)) {
    const url = new URL("https://en.wikipedia.org/w/api.php");
    url.search = new URLSearchParams({ action: "query", prop: "pageprops", ppprop: "wikibase_item", redirects: "1", format: "json", formatversion: "2", titles: group.join("|") });
    const data = await http(url);
    await sleep(400);
    const back = new Map();
    for (const r of data.query.normalized ?? []) back.set(r.to, r.from);
    for (const r of data.query.redirects ?? []) back.set(r.to, back.get(r.from) ?? r.from);
    for (const page of data.query.pages ?? []) {
      const item = page.pageprops?.wikibase_item;
      if (!item) continue;
      const original = back.get(page.title) ?? page.title.replaceAll(" ", "_");
      itemViews.set(item, Math.max(itemViews.get(item) ?? 0, views.get(original) ?? views.get(page.title.replaceAll(" ", "_")) ?? 0));
    }
  }

  const films = [];
  for (const group of chunk([...itemViews.keys()], 200)) {
    const rows = await sparql(`SELECT DISTINCT ?film WHERE { VALUES ?film { ${group.map((q) => `wd:${q}`).join(" ")} } ?film wdt:P31 wd:Q11424 ; wdt:P345 ?imdb ; wdt:P4947 ?tmdb . }`);
    films.push(...rows.map((r) => qid(r.film)));
  }
  return films.sort((a, b) => itemViews.get(b) - itemViews.get(a)).slice(0, limit);
}

async function datedIds({ from, to, country, minLinks = 8, limit = 16 }) {
  const rows = await sparql(`
    SELECT ?film (MIN(?date) AS ?first) (SAMPLE(?links) AS ?sl) WHERE {
      ?film wdt:P31 wd:Q11424 ; wdt:P577 ?date ; wdt:P4947 ?tmdb ; wdt:P345 ?imdb ; wikibase:sitelinks ?links .
      ${country ? `?film wdt:P495 wd:${country} .` : ""}
      FILTER(?links >= ${minLinks} && ?date >= "${iso(daysFromNow(-900))}T00:00:00Z"^^xsd:dateTime)
    }
    GROUP BY ?film
    HAVING (MIN(?date) >= "${from}T00:00:00Z"^^xsd:dateTime && MIN(?date) < "${to}T00:00:00Z"^^xsd:dateTime)
    ORDER BY DESC(?sl) LIMIT ${limit}`);
  return rows.map((r) => qid(r.film));
}

// ---------- wikidata details ----------

const claimValues = (claims, prop) => (claims[prop] ?? []).filter((c) => c.rank !== "deprecated" && c.mainsnak.snaktype === "value").map((c) => c.mainsnak.datavalue.value);

async function wikidataDetails(ids) {
  const films = new Map();
  for (const group of chunk(ids, 50)) {
    const url = new URL("https://www.wikidata.org/w/api.php");
    url.search = new URLSearchParams({ action: "wbgetentities", ids: group.join("|"), props: "labels|claims|sitelinks", languages: "en|mul", sitefilter: "enwiki", format: "json" });
    const data = await http(url);
    for (const [id, e] of Object.entries(data.entities)) {
      if (!e.claims) continue;
      const c = e.claims;
      const dates = claimValues(c, "P577")
        .map((v) => ({ time: v.time.replace(/^\+/, ""), precision: v.precision }))
        .filter((d) => !d.time.startsWith("-"))
        .sort((a, b) => a.time.localeCompare(b.time));
      const first = dates[0];
      const duration = claimValues(c, "P2047")[0];
      let runtime = null;
      if (duration) {
        const amount = Math.abs(parseFloat(duration.amount));
        runtime = duration.unit?.endsWith("Q11574") ? Math.round(amount / 60) : Math.round(amount);
      }
      films.set(id, {
        wikidata: id,
        title: e.labels?.en?.value ?? e.labels?.mul?.value ?? e.sitelinks?.enwiki?.title?.replace(/ \((?:\d{4} )?film\)$/, ""),
        imdb: claimValues(c, "P345")[0],
        id: Number(claimValues(c, "P4947")[0]),
        wiki: e.sitelinks?.enwiki?.title,
        release: first ? first.time.slice(0, 10).replace(/-00/g, "-01") : null,
        releasePrecision: first ? (first.precision >= 11 ? "day" : first.precision === 10 ? "month" : "year") : null,
        runtime: runtime && runtime > 20 && runtime < 400 ? runtime : null,
        genreIds: claimValues(c, "P136").map((v) => v.id),
        directorIds: claimValues(c, "P57").map((v) => v.id).slice(0, 2),
        castIds: claimValues(c, "P161").map((v) => v.id).slice(0, 12),
        countryIds: claimValues(c, "P495").map((v) => v.id),
      });
    }
  }
  return films;
}

async function labelsAndImages(ids) {
  const out = new Map();
  for (const group of chunk([...new Set(ids)], 300)) {
    const rows = await sparql(`
      SELECT ?x ?xLabel (SAMPLE(?img) AS ?image) WHERE {
        VALUES ?x { ${group.map((q) => `wd:${q}`).join(" ")} }
        OPTIONAL { ?x wdt:P18 ?img }
        SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul". }
      } GROUP BY ?x ?xLabel`);
    for (const r of rows) {
      out.set(qid(r.x), {
        name: r.xLabel,
        image: r.image ? r.image.replace(/^http:/, "https:") + "?width=240" : null,
      });
    }
  }
  return out;
}

const GENRE_RULES = [
  [/superhero|action|martial arts|swashbuckler|disaster/, "Action"],
  [/adventure|epic/, "Adventure"],
  [/anim|anime/, "Animation"],
  [/comed|satir|parody/, "Comedy"],
  [/crime|heist|gangster|neo-noir|film noir|mafia/, "Crime"],
  [/documentary/, "Documentary"],
  [/drama|coming-of-age|tragedy/, "Drama"],
  [/family|children/, "Family"],
  [/fantasy|fairy/, "Fantasy"],
  [/histor|biograph|period|biopic/, "History"],
  [/horror|slasher|zombie/, "Horror"],
  [/music/, "Music"],
  [/myster|detective|whodunit/, "Mystery"],
  [/romance|romantic/, "Romance"],
  [/science fiction|sci-fi|cyberpunk|space|dystopian|post-apocalyptic/, "Science Fiction"],
  [/thriller|suspense|psychological/, "Thriller"],
  [/\bwar\b/, "War"],
  [/western/, "Western"],
];

function mapGenres(labels) {
  const out = [];
  for (const label of labels) {
    const l = label.toLowerCase();
    for (const [re, name] of GENRE_RULES) if (re.test(l) && !out.includes(name)) out.push(name);
  }
  return out.slice(0, 4);
}

// ---------- wikipedia ----------

function sections(text) {
  const map = new Map();
  let heading = "intro";
  let buf = [];
  for (const line of text.split("\n")) {
    const m = line.match(/^==+\s*(.+?)\s*==+\s*$/);
    if (m) {
      map.set(heading, (map.get(heading) ?? "") + buf.join("\n"));
      heading = m[1].toLowerCase();
      buf = [];
    } else buf.push(line);
  }
  map.set(heading, (map.get(heading) ?? "") + buf.join("\n"));
  return map;
}

const sentences = (para) => para.replace(/\s+/g, " ").trim().split(/(?<=[a-z0-9)"”’][.!?])\s+(?=["“A-Z])/);

function clip(para, max = 340) {
  let out = "";
  for (const s of sentences(para)) {
    if (out && (out + " " + s).length > max) break;
    out = out ? out + " " + s : s;
  }
  return out;
}

function firstParagraph(text) {
  return (text ?? "").split(/\n+/).map((p) => p.trim()).find((p) => p.length > 80) ?? "";
}

function critics(map, all) {
  const out = {};
  const rtAt = all.indexOf("Rotten Tomatoes");
  if (rtAt >= 0) {
    const near = all.slice(rtAt, rtAt + 500);
    const m = near.match(/(\d{1,3})% (?:of|from) (?:the )?([\d,]+)/) ?? near.match(/rating of (\d{1,3})%[^.]*?([\d,]+) (?:critics'? )?reviews/);
    if (m) {
      out.rt = Number(m[1]);
      out.rtCount = Number(m[2].replaceAll(",", ""));
    }
    const c = near.match(/consensus (?:reads|states|says):?\s*["“]([^"”]{20,400})["”]/);
    if (c) out.consensus = c[1].trim();
  }
  const mcAt = all.indexOf("Metacritic");
  if (mcAt >= 0) {
    const m = all.slice(mcAt, mcAt + 300).match(/(?:score|average|rating) of (\d{1,3}) out of 100/);
    if (m) out.metacritic = Number(m[1]);
  }
  const review = map.get("critical response") ?? map.get("critical reception") ?? map.get("reception") ?? "";
  out.quotes = sentences(review)
    .filter((s) => s.length > 70 && s.length < 330 && /["“]/.test(s) && /\b(wrote|called|said|praised|described|declared|noted|stated)\b/.test(s) && !/Rotten Tomatoes|Metacritic|CinemaScore|PostTrak/.test(s))
    .slice(0, 3);
  return out.rt || out.metacritic || out.quotes.length ? out : null;
}

async function wikipedia(title) {
  const url = new URL("https://en.wikipedia.org/w/api.php");
  url.search = new URLSearchParams({ action: "query", prop: "extracts|pageimages", explaintext: "1", piprop: "thumbnail", pithumbsize: "600", redirects: "1", format: "json", formatversion: "2", titles: title });
  const data = await http(url);
  const page = data.query.pages?.[0];
  if (!page?.extract) return {};
  const map = sections(page.extract);
  const plot = map.get("plot") ?? map.get("synopsis") ?? map.get("premise") ?? map.get("plot summary");
  const overview = clip(firstParagraph(plot) || firstParagraph(map.get("intro")));
  return {
    overview,
    plotSource: plot ? "plot" : "intro",
    critics: critics(map, page.extract),
    thumb: page.thumbnail?.source ?? null,
  };
}

// ---------- imdb ----------

async function imdbSuggest(tt) {
  const data = await http(`https://v3.sg.media-imdb.com/suggestion/x/${tt}.json`, { ua: BROWSER_UA });
  const hit = (data.d ?? []).find((x) => x.id === tt);
  if (!hit) return {};
  const img = hit.i?.imageUrl;
  const size = (w) => img.replace(/\._V1_.*?\.jpg$/, `._V1_QL75_UX${w}_.jpg`);
  return {
    poster: img ? size(342) : null,
    posterHi: img ? size(780) : null,
    rank: hit.rank ?? null,
    stars: hit.s ?? null,
  };
}

async function imdbRatings(ids) {
  const want = new Set(ids);
  const out = new Map();
  const res = await fetch("https://datasets.imdbws.com/title.ratings.tsv.gz", { headers: { "user-agent": UA } });
  if (!res.ok) throw new Error(`ratings dataset ${res.status}`);
  const lines = readline.createInterface({ input: Readable.fromWeb(res.body).pipe(createGunzip()), crlfDelay: Infinity });
  for await (const line of lines) {
    const [tt, rating, votes] = line.split("\t");
    if (want.has(tt)) out.set(tt, { rating: Number(rating), votes: Number(votes) });
  }
  return out;
}

// ---------- youtube ----------

function videoRenderers(node, out = []) {
  if (!node || typeof node !== "object" || out.length >= 12) return out;
  if (Array.isArray(node)) {
    for (const n of node) videoRenderers(n, out);
    return out;
  }
  if (node.videoRenderer?.videoId) {
    const v = node.videoRenderer;
    out.push({
      key: v.videoId,
      name: v.title?.runs?.map((r) => r.text).join("") ?? "",
      channel: v.ownerText?.runs?.[0]?.text ?? "",
      length: v.lengthText?.simpleText ?? "",
    });
    return out;
  }
  for (const v of Object.values(node)) videoRenderers(v, out);
  return out;
}

const words = (s) => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length > 2);

async function youtube(title, year) {
  const q = `${title} ${year ?? ""} official trailer`;
  const html = await http(`https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&hl=en`, { json: false, ua: BROWSER_UA, headers: { "accept-language": "en-US,en;q=0.9" } });
  const m = html.match(/var ytInitialData = (\{.+?\});<\/script>/s);
  if (!m) return { videos: [] };
  const all = videoRenderers(JSON.parse(m[1]));
  const key = words(title);
  const relevant = all.filter((v) => {
    const n = words(v.name);
    return key.filter((w) => n.includes(w)).length >= Math.min(2, Math.max(1, key.length)) && /trailer|teaser|clip|promo|featurette/i.test(v.name);
  });
  const videos = relevant.slice(0, 4).map((v) => ({ ...v, type: /teaser/i.test(v.name) ? "Teaser" : /trailer/i.test(v.name) ? "Trailer" : "Clip" }));
  const trailer = videos.find((v) => v.type === "Trailer") ?? videos[0] ?? null;

  let backdrop = null;
  if (trailer) {
    for (const file of ["maxresdefault", "sddefault", "hqdefault"]) {
      const url = `https://i.ytimg.com/vi/${trailer.key}/${file}.jpg`;
      const head = await fetch(url, { method: "HEAD" }).catch(() => null);
      if (head?.ok) {
        backdrop = url;
        break;
      }
    }
  }
  return { videos, trailer, backdrop, backdropHd: Boolean(backdrop?.includes("maxres")) };
}

// ---------- build ----------

async function main() {
  console.log("Finding lists…");
  const curated = await curatedIds();
  const trending = await trendingIds(18);
  const upcoming = await datedIds({ from: iso(daysFromNow(1)), to: iso(daysFromNow(365)), minLinks: 3, limit: 14 });
  const nowPlaying = await datedIds({ from: iso(daysFromNow(-80)), to: iso(daysFromNow(1)), minLinks: 8, limit: 16 });
  const india = await datedIds({ from: iso(daysFromNow(-800)), to: iso(daysFromNow(1)), country: "Q668", minLinks: 6, limit: 16 });
  console.log(`  curated ${curated.length}, trending ${trending.length}, upcoming ${upcoming.length}, in cinemas ${nowPlaying.length}, India ${india.length}`);

  const all = [...new Set([...trending, ...nowPlaying, ...upcoming, ...india, ...curated])];
  console.log(`Fetching Wikidata details for ${all.length} films…`);
  const films = await wikidataDetails(all);

  const refIds = [...films.values()].flatMap((f) => [...f.genreIds, ...f.directorIds, ...f.castIds]);
  const labels = await labelsAndImages(refIds);

  console.log("Downloading IMDb ratings dataset…");
  const ratings = await imdbRatings([...films.values()].map((f) => f.imdb).filter(Boolean)).catch((err) => {
    console.warn("  ! ratings", err.message);
    return new Map();
  });

  console.log("Wikipedia + IMDb…");
  const list = [...films.values()].filter((f) => f.id && f.imdb && f.title);
  const wiki = await pool(list, 2, async (f) => {
    await sleep(300);
    return f.wiki ? wikipedia(f.wiki) : {};
  });
  const imdb = await pool(list, 4, (f) => imdbSuggest(f.imdb));

  console.log("YouTube trailers…");
  const yt = await pool(list, 2, async (f) => {
    await sleep(250);
    return youtube(f.title, f.release?.slice(0, 4));
  });

  const movies = {};
  list.forEach((f, i) => {
    const w = wiki[i] ?? {};
    const im = imdb[i] ?? {};
    const y = yt[i] ?? {};
    const poster = im.poster ?? w.thumb;
    if (!poster) return;
    const r = ratings.get(f.imdb);
    movies[f.id] = {
      id: f.id,
      imdb: f.imdb,
      wikidata: f.wikidata,
      wiki: f.wiki ?? null,
      title: f.title,
      year: f.release?.slice(0, 4) ?? null,
      release: f.release,
      releasePrecision: f.releasePrecision,
      runtime: f.runtime,
      genres: mapGenres(f.genreIds.map((g) => labels.get(g)?.name ?? "")),
      overview: w.overview ?? "",
      poster,
      posterHi: im.posterHi ?? poster,
      backdrop: y.backdrop ?? null,
      backdropHd: y.backdropHd ?? false,
      rating: r?.rating ?? null,
      votes: r?.votes ?? null,
      rank: im.rank ?? null,
      directors: f.directorIds.map((d) => labels.get(d)?.name).filter(Boolean),
      cast: f.castIds.map((c) => labels.get(c)).filter((c) => c?.name && !/^Q\d+$/.test(c.name)).slice(0, 10),
      indian: f.countryIds.includes("Q668"),
      trailer: y.trailer ?? null,
      videos: y.videos ?? [],
      critics: w.critics ?? null,
    };
  });

  const keep = (ids) => ids.map((q) => films.get(q)?.id).filter((id) => movies[id]);
  const everything = Object.values(movies);
  const released = (m) => m.release && m.release <= iso(today);

  const lists = {
    trending: keep(trending),
    nowPlaying: keep(nowPlaying),
    upcoming: keep(upcoming).sort((a, b) => movies[a].release.localeCompare(movies[b].release)),
    india: keep(india),
    curated: keep(curated),
    popular: everything.filter((m) => m.rank && released(m)).sort((a, b) => a.rank - b.rank).slice(0, 20).map((m) => m.id),
    topRated: everything.filter((m) => m.votes > 150_000).sort((a, b) => b.rating - a.rating).slice(0, 20).map((m) => m.id),
  };

  await writeFile(OUT, JSON.stringify({ builtAt: new Date().toISOString(), lists, movies }, null, 1));
  console.log(`Wrote ${everything.length} films to server/catalog.json`);
  for (const [k, v] of Object.entries(lists)) console.log(`  ${k.padEnd(10)} ${v.length}  ${v.slice(0, 4).map((id) => movies[id].title).join(" · ")}`);
  const noTrailer = everything.filter((m) => !m.trailer).map((m) => m.title);
  if (noTrailer.length) console.log(`  no trailer: ${noTrailer.join(", ")}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
