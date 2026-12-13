// One movie source for the whole app. With a TMDB key it serves live TMDB data; without one
// (or when TMDB can't be reached) it serves server/catalog.json, built from Wikipedia,
// Wikidata, IMDb and YouTube by scripts/build-catalog.js. Both produce the same card shape.

import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { saveCards, cachedCards } from "./db.js";

export const GENRES = {
  28: "Action", 12: "Adventure", 16: "Animation", 35: "Comedy", 80: "Crime", 99: "Documentary", 18: "Drama",
  10751: "Family", 14: "Fantasy", 36: "History", 27: "Horror", 10402: "Music", 9648: "Mystery",
  10749: "Romance", 878: "Science Fiction", 53: "Thriller", 10752: "War", 37: "Western",
};
const GENRE_ID = Object.fromEntries(Object.entries(GENRES).map(([id, name]) => [name, Number(id)]));

const region = () => (process.env.REGION || "IN").toUpperCase();
const todayIso = () => new Date().toISOString().slice(0, 10);

// ---------- catalogue ----------

const CATALOG_PATH = fileURLToPath(new URL("./catalog.json", import.meta.url));
let catalog = null;

function loadCatalog() {
  if (catalog) return catalog;
  if (!existsSync(CATALOG_PATH)) {
    console.warn("No server/catalog.json yet. Run `node scripts/build-catalog.js` to build it.");
    catalog = { builtAt: null, lists: {}, movies: {} };
  } else {
    catalog = JSON.parse(readFileSync(CATALOG_PATH, "utf8"));
  }
  catalog.byId = new Map(Object.values(catalog.movies).map((m) => [m.id, m]));
  return catalog;
}

const catalogCard = (m) => ({
  id: m.id,
  title: m.title,
  year: m.year,
  release: m.release,
  releasePrecision: m.releasePrecision,
  poster: m.poster,
  posterHi: m.posterHi,
  backdrop: m.backdrop,
  backdropSm: m.backdrop?.replace("maxresdefault", "hqdefault") ?? null,
  rating: m.rating,
  votes: m.votes,
  ratingSource: m.rating ? "IMDb" : null,
  genres: m.genres,
  overview: m.overview,
  runtime: m.runtime,
  trailerKey: m.trailer?.key ?? null,
});

const catalogList = (key) => (loadCatalog().lists[key] ?? []).map((id) => loadCatalog().byId.get(id)).filter(Boolean).map(catalogCard);

function catalogSimilar(m) {
  const pool = [...loadCatalog().byId.values()].filter((o) => o.id !== m.id && o.release <= todayIso());
  return pool
    .map((o) => ({ o, score: o.genres.filter((g) => m.genres.includes(g)).length * 10 - (o.rank ?? 5000) / 1000 }))
    .filter((x) => x.score > 5)
    .sort((a, b) => b.score - a.score)
    .slice(0, 14)
    .map((x) => catalogCard(x.o));
}

function catalogDetails(m) {
  return {
    ...catalogCard(m),
    tagline: null,
    directors: m.directors,
    cast: m.cast.map((c) => ({ name: c.name, character: null, image: c.image })),
    trailer: m.trailer,
    videos: m.videos,
    reviews: [],
    critics: m.critics,
    providers: null,
    certification: null,
    similar: catalogSimilar(m),
    links: {
      imdb: m.imdb ? `https://www.imdb.com/title/${m.imdb}/` : null,
      wikipedia: m.wiki ? `https://en.wikipedia.org/wiki/${encodeURIComponent(m.wiki.replaceAll(" ", "_"))}` : null,
      tmdb: `https://www.themoviedb.org/movie/${m.id}`,
    },
    source: "catalog",
  };
}

function catalogHome() {
  const c = loadCatalog();
  const all = [...c.byId.values()].filter((m) => m.release && m.release <= todayIso());
  const genreRow = (name) => ({
    id: GENRE_ID[name],
    name,
    items: all.filter((m) => m.genres.includes(name)).sort((a, b) => (a.rank ?? 1e6) - (b.rank ?? 1e6)).slice(0, 18).map(catalogCard),
  });
  const heroPick = (list) => list.filter((m) => m.backdrop).slice(0, 6);
  const trending = catalogList("trending");
  const popular = catalogList("popular");
  return {
    live: false,
    source: "catalog",
    builtAt: c.builtAt,
    hero: { trending: heroPick(trending), popular: heroPick(popular) },
    rows: {
      trending,
      top10: [...trending].filter((m) => m.release <= todayIso()).slice(0, 10),
      popular,
      india: catalogList("india"),
      nowPlaying: catalogList("nowPlaying"),
      topRated: catalogList("topRated"),
      upcoming: catalogList("upcoming"),
      genres: ["Science Fiction", "Animation", "Comedy", "Thriller", "Romance", "Drama"].map(genreRow).filter((g) => g.items.length >= 5),
    },
  };
}

const fold = (s) => String(s ?? "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();

function catalogSearch(q) {
  const needle = fold(q);
  if (!needle) return [];
  return [...loadCatalog().byId.values()]
    .map((m) => {
      const t = fold(m.title);
      const people = fold([...m.directors, ...m.cast.map((c) => c.name)].join(" "));
      const score = t === needle ? 100 : t.startsWith(needle) ? 80 : t.includes(needle) ? 60 : people.includes(needle) ? 30 : needle.split(" ").every((w) => t.includes(w)) ? 40 : 0;
      return { m, score };
    })
    .filter((x) => x.score)
    .sort((a, b) => b.score - a.score || (a.m.rank ?? 1e6) - (b.m.rank ?? 1e6))
    .slice(0, 40)
    .map((x) => catalogCard(x.m));
}

function catalogDiscover({ genre, sort }) {
  let list = [...loadCatalog().byId.values()].filter((m) => m.release && m.release <= todayIso());
  if (genre) list = list.filter((m) => m.genres.includes(GENRES[genre]));
  if (sort === "top") list.sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
  else if (sort === "new") list.sort((a, b) => b.release.localeCompare(a.release));
  else list.sort((a, b) => (a.rank ?? 1e6) - (b.rank ?? 1e6));
  return { page: 1, totalPages: 1, results: list.map(catalogCard) };
}

// ---------- TMDB ----------

const API = "https://api.themoviedb.org/3";
const IMG = "https://image.tmdb.org/t/p/";
const memo = new Map();
let keyRejected = false;
let offlineUntil = 0;

const credential = () => (process.env.TMDB_API_KEY || process.env.TMDB_TOKEN || "").trim();
export const isLive = () => Boolean(credential()) && !keyRejected && Date.now() > offlineUntil;

async function tmdb(path, params = {}, ttl = 20 * 60_000) {
  const url = new URL(API + path);
  for (const [k, v] of Object.entries(params)) if (v != null && v !== "") url.searchParams.set(k, String(v));
  const cacheKey = url.toString();
  const hit = memo.get(cacheKey);
  if (hit && Date.now() - hit.at < ttl) return hit.data;

  const key = credential();
  const headers = { accept: "application/json" };
  if (key.startsWith("eyJ")) headers.authorization = `Bearer ${key}`;
  else url.searchParams.set("api_key", key);

  let res;
  try {
    res = await fetch(url, { headers, signal: AbortSignal.timeout(9000) });
  } catch (err) {
    offlineUntil = Date.now() + 60_000;
    console.warn(`TMDB unreachable (${err.message}); using the catalogue for a minute`);
    throw err;
  }
  if (res.status === 401) {
    keyRejected = true;
    console.warn("TMDB rejected the API key in .env; using the catalogue instead");
    throw new Error("TMDB key rejected");
  }
  if (!res.ok) {
    const err = new Error(`TMDB ${res.status}`);
    err.status = res.status;
    throw err;
  }
  const data = await res.json();
  memo.set(cacheKey, { at: Date.now(), data });
  if (memo.size > 1000) memo.delete(memo.keys().next().value);
  return data;
}

const tmdbCard = (m) => ({
  id: m.id,
  title: m.title ?? m.name,
  year: (m.release_date ?? "").slice(0, 4) || null,
  release: m.release_date || null,
  releasePrecision: "day",
  poster: m.poster_path ? `${IMG}w342${m.poster_path}` : null,
  posterHi: m.poster_path ? `${IMG}w780${m.poster_path}` : null,
  backdrop: m.backdrop_path ? `${IMG}w1280${m.backdrop_path}` : null,
  backdropSm: m.backdrop_path ? `${IMG}w780${m.backdrop_path}` : null,
  rating: m.vote_average ? Math.round(m.vote_average * 10) / 10 : null,
  votes: m.vote_count ?? null,
  ratingSource: m.vote_average ? "TMDB" : null,
  genres: m.genres ? m.genres.map((g) => g.name) : (m.genre_ids ?? []).map((id) => GENRES[id]).filter(Boolean),
  overview: m.overview ?? "",
  runtime: m.runtime ?? null,
});

const listOf = (data) => (data?.results ?? []).filter((m) => m.poster_path && !m.adult).map(tmdbCard);

async function withLogos(cards) {
  return Promise.all(cards.map(async (c) => {
    try {
      const img = await tmdb(`/movie/${c.id}/images`, { include_image_language: "en,null" }, 6 * 3600_000);
      const logo = (img.logos ?? []).find((l) => l.iso_639_1 === "en") ?? img.logos?.[0];
      return logo ? { ...c, logo: `${IMG}w500${logo.file_path}` } : c;
    } catch {
      return c;
    }
  }));
}

async function liveHome() {
  const safe = (p) => p.catch((err) => (console.warn("TMDB row failed:", err.message), null));
  const discover = (params) => safe(tmdb("/discover/movie", { include_adult: false, sort_by: "popularity.desc", "vote_count.gte": 150, ...params }));
  const genreIds = [878, 16, 35, 53, 10749, 18];
  const [trending, week, popular, topRated, nowPlaying, upcoming, india, ...genreData] = await Promise.all([
    safe(tmdb("/trending/movie/day")),
    safe(tmdb("/trending/movie/week")),
    safe(tmdb("/movie/popular", { region: region() })),
    safe(tmdb("/movie/top_rated")),
    safe(tmdb("/movie/now_playing", { region: region() })),
    safe(tmdb("/movie/upcoming", { region: region() })),
    discover({ with_origin_country: "IN", "vote_count.gte": 20 }),
    ...genreIds.map((g) => discover({ with_genres: g })),
  ]);
  if (!trending && !popular) throw new Error("TMDB home failed");

  const upcomingList = listOf(upcoming).filter((m) => m.release > todayIso()).sort((a, b) => a.release.localeCompare(b.release));
  const heroFrom = (list) => withLogos(list.filter((m) => m.backdrop).slice(0, 6));
  const rows = {
    trending: listOf(trending),
    top10: listOf(week).slice(0, 10),
    popular: listOf(popular),
    india: listOf(india),
    nowPlaying: listOf(nowPlaying),
    topRated: listOf(topRated),
    upcoming: upcomingList,
    genres: genreIds.map((id, i) => ({ id, name: GENRES[id], items: listOf(genreData[i]) })).filter((g) => g.items.length >= 5),
  };
  saveCards([...rows.trending, ...rows.popular, ...rows.india, ...rows.topRated, ...rows.nowPlaying, ...rows.top10], true);
  return {
    live: true,
    source: "tmdb",
    hero: { trending: await heroFrom(rows.trending), popular: await heroFrom(rows.popular) },
    rows,
  };
}

async function liveDetails(id) {
  const m = await tmdb(`/movie/${id}`, {
    append_to_response: "videos,credits,reviews,recommendations,similar,watch/providers,release_dates,images",
    include_image_language: "en,null",
  });
  const card = tmdbCard(m);
  saveCards([card], true);

  const videos = (m.videos?.results ?? [])
    .filter((v) => v.site === "YouTube" && ["Trailer", "Teaser", "Clip", "Featurette"].includes(v.type))
    .sort((a, b) => Number(b.official) - Number(a.official) || ["Trailer", "Teaser", "Clip", "Featurette"].indexOf(a.type) - ["Trailer", "Teaser", "Clip", "Featurette"].indexOf(b.type))
    .slice(0, 8)
    .map((v) => ({ key: v.key, name: v.name, type: v.type }));

  const providersFor = m["watch/providers"]?.results?.[region()] ?? m["watch/providers"]?.results?.US;
  const toProv = (list) => (list ?? []).slice(0, 8).map((p) => ({ name: p.provider_name, logo: `${IMG}w92${p.logo_path}` }));
  const cert = (m.release_dates?.results ?? []).find((r) => r.iso_3166_1 === region()) ?? m.release_dates?.results?.find((r) => r.iso_3166_1 === "US");
  const logo = (m.images?.logos ?? []).find((l) => l.iso_639_1 === "en") ?? m.images?.logos?.[0];
  const similar = listOf(m.recommendations).length ? listOf(m.recommendations) : listOf(m.similar);
  saveCards(similar, true);

  const fromCatalog = loadCatalog().byId.get(Number(id));

  return {
    ...card,
    tagline: m.tagline || null,
    logo: logo ? `${IMG}w500${logo.file_path}` : null,
    directors: (m.credits?.crew ?? []).filter((c) => c.job === "Director").map((c) => c.name).slice(0, 2),
    cast: (m.credits?.cast ?? []).slice(0, 14).map((c) => ({ name: c.name, character: c.character, image: c.profile_path ? `${IMG}w185${c.profile_path}` : null })),
    trailer: videos.find((v) => v.type === "Trailer") ?? videos[0] ?? null,
    videos,
    reviews: (m.reviews?.results ?? []).slice(0, 6).map((r) => ({
      author: r.author_details?.name || r.author,
      handle: r.author_details?.username ?? null,
      rating: r.author_details?.rating ?? null,
      content: r.content.length > 1600 ? r.content.slice(0, 1600).replace(/\s+\S*$/, "") + "…" : r.content,
      date: r.created_at,
      url: r.url,
    })),
    critics: fromCatalog?.critics ?? null,
    providers: providersFor ? { link: providersFor.link, stream: toProv(providersFor.flatrate), rent: toProv(providersFor.rent), buy: toProv(providersFor.buy) } : null,
    certification: cert?.release_dates?.find((d) => d.certification)?.certification ?? null,
    similar,
    links: {
      imdb: m.imdb_id ? `https://www.imdb.com/title/${m.imdb_id}/` : null,
      wikipedia: fromCatalog?.wiki ? `https://en.wikipedia.org/wiki/${encodeURIComponent(fromCatalog.wiki.replaceAll(" ", "_"))}` : null,
      tmdb: `https://www.themoviedb.org/movie/${m.id}`,
    },
    source: "tmdb",
  };
}

// ---------- public API ----------

async function liveOr(liveFn, catalogFn) {
  if (isLive()) {
    try {
      return await liveFn();
    } catch (err) {
      if (err.status === 404) throw err;
      console.warn("Falling back to the catalogue:", err.message);
    }
  }
  return catalogFn();
}

export function home() {
  return liveOr(liveHome, catalogHome);
}

export async function details(id) {
  id = Number(id);
  return liveOr(
    () => liveDetails(id),
    () => {
      const m = loadCatalog().byId.get(id);
      if (!m) {
        const err = new Error("That movie isn't in the offline catalogue. Add a TMDB key for the full library.");
        err.status = 404;
        throw err;
      }
      return catalogDetails(m);
    },
  );
}

export function search(q) {
  return liveOr(async () => {
    const data = await tmdb("/search/movie", { query: q, include_adult: false }, 10 * 60_000);
    const cards = listOf(data);
    saveCards(cards, true);
    return cards;
  }, () => catalogSearch(q));
}

export function discover({ genre, sort = "popular", page = 1 }) {
  return liveOr(async () => {
    const sortBy = { popular: "popularity.desc", top: "vote_average.desc", new: "primary_release_date.desc" }[sort] ?? "popularity.desc";
    const data = await tmdb("/discover/movie", {
      include_adult: false,
      sort_by: sortBy,
      with_genres: genre || null,
      page,
      "vote_count.gte": sort === "top" ? 1500 : sort === "new" ? 40 : 100,
      "primary_release_date.lte": todayIso(),
    });
    const results = listOf(data);
    saveCards(results, true);
    return { page: data.page, totalPages: Math.min(data.total_pages, 50), results };
  }, () => catalogDiscover({ genre, sort }));
}

// cards for movie ids on people's lists, picks and rooms
export async function cards(ids) {
  ids = [...new Set(ids.map(Number).filter(Boolean))];
  const out = new Map();
  const cached = cachedCards(ids);
  const missing = [];
  const stale = [];
  for (const id of ids) {
    const hit = cached.get(id);
    const fromCatalog = loadCatalog().byId.get(id);
    if (hit) {
      out.set(id, hit.card);
      if (!hit.live && isLive()) stale.push(id);
    } else if (fromCatalog) {
      out.set(id, catalogCard(fromCatalog));
      if (isLive()) stale.push(id);
    } else missing.push(id);
  }

  const fetchOne = async (id) => {
    const m = await tmdb(`/movie/${id}`, {}, 6 * 3600_000);
    const card = tmdbCard(m);
    saveCards([card], true);
    return card;
  };

  if (missing.length && isLive()) {
    const got = await Promise.all(missing.map((id) => fetchOne(id).catch(() => null)));
    got.forEach((c, i) => c && out.set(missing[i], c));
  }
  // upgrade catalogue cards to live ones in the background
  if (stale.length) Promise.all(stale.slice(0, 20).map((id) => fetchOne(id).catch(() => null)));

  for (const id of ids) if (!out.has(id)) out.set(id, { id, title: "Unknown title", year: null, poster: null, genres: [] });
  return out;
}

export function catalogIdForImdb(imdb) {
  return [...loadCatalog().byId.values()].find((m) => m.imdb === imdb)?.id ?? null;
}

export function status() {
  const c = loadCatalog();
  return {
    live: isLive(),
    keyConfigured: Boolean(credential()),
    keyRejected,
    catalog: { builtAt: c.builtAt, count: c.byId.size },
    region: region(),
  };
}

// ids from a catalogue list (trending, nowPlaying, india, upcoming…), for seeding
export const catalogIds = (key) => loadCatalog().lists[key] ?? [];
