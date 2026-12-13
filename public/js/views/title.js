import { html, mount, $, $$ } from "../lib/dom.js";
import { icon } from "../lib/icons.js";
import { api } from "../lib/api.js";
import { state, getEntry, statusLabel } from "../lib/store.js";
import { runtime, releaseDate, daysUntil, compact, ago } from "../lib/format.js";
import { navigate } from "../lib/router.js";
import { remember, art } from "../components/card.js";
import { openListEditor } from "../components/list-editor.js";
import { openTrailer } from "../components/trailer.js";
import { avatar } from "../components/avatar.js";
import { toast, toastError } from "../components/toast.js";
import { row, initRows } from "../components/row.js";

const initials = (name) => name.split(/\s+/).slice(0, 2).map((w) => w[0]).join("");

function listButton(movie) {
  const entry = state.me ? getEntry(movie.id) : null;
  if (!entry) return html`<button class="btn btn-glass" type="button" data-list>${icon("plus")}My List</button>`;
  return html`<button class="btn btn-glass title-entry" type="button" data-list data-status="${entry.status}"><span class="status-dot"></span>${statusLabel(entry.status)}${entry.score ? html` · <span class="mono">${entry.score}/10</span>` : ""}</button>`;
}

function critics(c, links) {
  if (!c) return "";
  const hasScores = c.rt != null || c.metacritic != null;
  return html`
    <section class="title-section reveal" aria-labelledby="t-critics">
      <div class="section-head"><h2 id="t-critics">What critics said</h2>${links.wikipedia ? html`<a class="link-arrow" href="${links.wikipedia}#Reception" target="_blank" rel="noopener">via Wikipedia ${icon("external")}</a>` : ""}</div>
      <div class="critics">
        ${hasScores ? html`
          <div class="critic-scores">
            ${c.rt != null ? html`<div class="critic-score"><span class="critic-num">${c.rt}<small>%</small></span><span class="tag">Rotten Tomatoes</span>${c.rtCount ? html`<span class="muted">${c.rtCount} reviews</span>` : ""}</div>` : ""}
            ${c.metacritic != null ? html`<div class="critic-score"><span class="critic-num">${c.metacritic}</span><span class="tag">Metacritic</span><span class="muted">out of 100</span></div>` : ""}
          </div>` : ""}
        <div class="critic-quotes">
          ${c.consensus ? html`<blockquote class="consensus"><p>${c.consensus}</p><footer class="tag">Critics consensus</footer></blockquote>` : ""}
          ${(c.quotes ?? []).map((q) => html`<blockquote class="critic-quote"><p>${q}</p></blockquote>`)}
        </div>
      </div>
    </section>`;
}

function reviews(list, links) {
  if (!list?.length) return "";
  return html`
    <section class="title-section reveal" aria-labelledby="t-reviews">
      <div class="section-head"><h2 id="t-reviews">Reviews</h2>${links.tmdb ? html`<a class="link-arrow" href="${links.tmdb}/reviews" target="_blank" rel="noopener">All on TMDB ${icon("external")}</a>` : ""}</div>
      <div class="reviews">
        ${list.map((r) => html`
          <article class="review">
            <header>
              <span class="review-avatar" aria-hidden="true">${initials(r.author || "?")}</span>
              <div><strong>${r.author}</strong><span class="muted">${r.date ? ago(Date.parse(r.date)) : ""}</span></div>
              ${r.rating ? html`<span class="rating">${icon("star")}${r.rating}/10</span>` : ""}
            </header>
            <p class="review-body">${r.content}</p>
            <button class="link-arrow review-more" type="button" data-expand>Read more</button>
          </article>`)}
      </div>
    </section>`;
}

function providers(p) {
  if (!p || !(p.stream.length || p.rent.length || p.buy.length)) return "";
  const group = (label, list) => (list.length ? html`<div class="prov-group"><span class="tag">${label}</span><div class="prov-list">${list.map((x) => html`<img src="${x.logo}" alt="${x.name}" title="${x.name}" loading="lazy">`)}</div></div>` : "");
  return html`
    <section class="title-section reveal" aria-labelledby="t-where">
      <div class="section-head"><h2 id="t-where">Where to watch</h2>${p.link ? html`<a class="link-arrow" href="${p.link}" target="_blank" rel="noopener">JustWatch ${icon("external")}</a>` : ""}</div>
      <div class="providers">${group("Stream", p.stream)}${group("Rent", p.rent)}${group("Buy", p.buy)}</div>
    </section>`;
}

function friendTakes(items) {
  if (!items?.length) return "";
  return html`
    <section class="title-section reveal" aria-labelledby="t-friends">
      <div class="section-head"><h2 id="t-friends">Your circle</h2></div>
      <div class="takes">
        ${items.map((t) => html`
          <a class="take" href="/u/${t.user.handle}">
            ${avatar(t.user)}
            <div class="take-body">
              <strong class="take-name">${t.user.name.split(" ")[0]}</strong>
              <p class="take-meta"><span class="status-pill" data-status="${t.status}">${statusLabel(t.status)}</span><span>${ago(t.updatedAt)}</span></p>
              ${t.note ? html`<p class="take-note">“${t.note}”</p>` : ""}
            </div>
            ${t.score ? html`<span class="take-score" aria-label="Scored ${t.score} out of 10"><b>${t.score}</b>/10</span>` : ""}
          </a>`)}
      </div>
    </section>`;
}

export default async function render(main, { params }) {
  mount(main, html`<div class="title-loading"><div class="skeleton title-skel-hero"></div><div class="container"><div class="skeleton title-skel-line"></div><div class="skeleton title-skel-line short"></div></div></div>`);

  const m = await api.get(`/movies/${params.id}`);
  remember(m);
  document.title = `${m.title}${m.year ? ` (${m.year})` : ""} · ReelMeIn`;
  const days = daysUntil(m.release);
  const upcoming = days != null && days > 0;
  const backdrop = m.backdrop ?? m.posterHi;

  mount(main, html`
    <article class="title-page">
      <header class="title-hero">
        <div class="title-backdrop${m.backdrop ? "" : " is-poster"}" aria-hidden="true">
          ${backdrop ? html`<img src="${backdrop}" alt="" referrerpolicy="no-referrer">` : ""}
        </div>
        <div class="container title-hero-inner">
          <div class="title-poster">${art(m, { hi: true })}</div>
          <div class="title-main">
            <p class="eyebrow"><span>${upcoming ? "Coming soon" : m.genres?.[0] ?? "Movie"}</span>${m.genres?.slice(upcoming ? 0 : 1, 3).join(" · ") || ""}</p>
            ${m.logo ? html`<h1 class="title-logo"><img src="${m.logo}" alt="${m.title}"></h1>` : html`<h1 class="title-name">${m.title}</h1>`}
            <div class="meta-line title-meta">
              ${m.year ? html`<span>${upcoming ? releaseDate(m.release, m.releasePrecision) : m.year}</span>` : ""}
              ${m.runtime ? html`<span>${runtime(m.runtime)}</span>` : ""}
              ${m.certification ? html`<span class="cert">${m.certification}</span>` : ""}
              ${m.rating ? html`<span class="rating">${icon("star")}${m.rating.toFixed(1)}<span class="muted">${m.ratingSource}${m.votes ? ` · ${compact(m.votes)}` : ""}</span></span>` : ""}
              ${upcoming ? html`<span class="countdown-pill">in ${days} day${days === 1 ? "" : "s"}</span>` : ""}
            </div>
            ${m.tagline ? html`<p class="title-tagline">${m.tagline}</p>` : ""}
            <p class="title-overview">${m.overview || "No synopsis yet."}</p>
            ${m.directors?.length ? html`<p class="title-credit"><span class="tag">Directed by</span> ${m.directors.join(", ")}</p>` : ""}
            <div class="title-actions">
              ${m.trailer ? html`<button class="btn btn-accent" type="button" data-trailer>${icon("play")}Play trailer</button>` : ""}
              <span data-list-slot>${listButton(m)}</span>
              <button class="btn btn-glass" type="button" data-pick title="Add to a group vote">${icon("vote")}Suggest</button>
              <button class="btn btn-glass" type="button" data-room title="Start a chat about this movie">${icon("chat")}Room</button>
              <button class="icon-btn" type="button" data-share aria-label="Share">${icon("share")}</button>
            </div>
          </div>
        </div>
      </header>

      <div class="container title-body">
        <div data-friends></div>
        ${providers(m.providers)}
        ${m.videos?.length ? html`
          <section class="title-section reveal" aria-labelledby="t-videos">
            <div class="section-head"><h2 id="t-videos">Trailers & clips</h2></div>
            <div class="video-row">
              ${m.videos.map((v, i) => html`
                <button class="video-card" type="button" data-video="${i}">
                  <span class="video-thumb"><img src="https://i.ytimg.com/vi/${v.key}/hqdefault.jpg" alt="" loading="lazy" referrerpolicy="no-referrer"><span class="video-play">${icon("play")}</span></span>
                  <span class="video-name">${v.name}</span>
                  <span class="tag">${v.type}${v.length ? ` · ${v.length}` : ""}</span>
                </button>`)}
            </div>
          </section>` : ""}
        ${m.cast?.length ? html`
          <section class="title-section reveal" aria-labelledby="t-cast">
            <div class="section-head"><h2 id="t-cast">Cast</h2></div>
            <ul class="cast-row" role="list">
              ${m.cast.map((c) => html`
                <li class="cast">
                  <span class="cast-photo">${c.image ? html`<img src="${c.image}" alt="" loading="lazy" referrerpolicy="no-referrer">` : html`<span>${initials(c.name)}</span>`}</span>
                  <a class="cast-name" href="/search?q=${encodeURIComponent(c.name)}">${c.name}</a>
                  ${c.character ? html`<span class="muted">${c.character}</span>` : ""}
                </li>`)}
            </ul>
          </section>` : ""}
        ${critics(m.critics, m.links)}
        ${reviews(m.reviews, m.links)}
        ${m.similar?.length ? html`<div class="title-similar">${row({ title: "More like this", items: m.similar, kind: "poster", id: "similar" })}</div>` : ""}
        <nav class="title-links" aria-label="Elsewhere">
          ${m.links.imdb ? html`<a class="chip" href="${m.links.imdb}" target="_blank" rel="noopener">IMDb ${icon("external")}</a>` : ""}
          ${m.links.wikipedia ? html`<a class="chip" href="${m.links.wikipedia}" target="_blank" rel="noopener">Wikipedia ${icon("external")}</a>` : ""}
          ${m.links.tmdb ? html`<a class="chip" href="${m.links.tmdb}" target="_blank" rel="noopener">TMDB ${icon("external")}</a>` : ""}
        </nav>
      </div>
    </article>`);

  initRows(main);

  const needSignIn = () => {
    if (state.me) return false;
    navigate(`/login?next=${encodeURIComponent(location.pathname)}`);
    return true;
  };

  const onClick = async (e) => {
    const t = e.target;
    if (t.closest("[data-trailer]")) return openTrailer(m.trailer, m.title);
    const v = t.closest("[data-video]");
    if (v) return openTrailer(m.videos[Number(v.dataset.video)], m.title);
    if (t.closest("[data-list]")) return needSignIn() || openListEditor(m);
    if (t.closest("[data-pick]")) {
      if (needSignIn()) return;
      const { openAddToPick } = await import("../components/add-to-pick.js");
      return openAddToPick(m);
    }
    if (t.closest("[data-room]")) {
      if (needSignIn()) return;
      const { openNewRoom } = await import("../components/new-room.js");
      return openNewRoom({ movie: m });
    }
    if (t.closest("[data-share]")) {
      const url = location.origin + `/title/${m.id}`;
      try {
        if (navigator.share) await navigator.share({ title: m.title, text: `${m.title} on ReelMeIn`, url });
        else {
          await navigator.clipboard.writeText(url);
          toast("Link copied");
        }
      } catch (err) {
        if (err.name !== "AbortError") toastError(err);
      }
      return;
    }
    const more = t.closest("[data-expand]");
    if (more) {
      const r = more.closest(".review");
      r.classList.toggle("is-open");
      more.textContent = r.classList.contains("is-open") ? "Show less" : "Read more";
    }
  };
  main.addEventListener("click", onClick);

  // hide "read more" on reviews that already fit
  requestAnimationFrame(() => {
    for (const r of $$(".review", main)) {
      const body = $(".review-body", r);
      if (body.scrollHeight <= body.clientHeight + 4) $(".review-more", r).hidden = true;
    }
  });

  const onList = (e) => {
    if (e.detail?.all || e.detail?.movieId === m.id) mount($("[data-list-slot]", main), listButton(m));
  };
  document.addEventListener("list:change", onList);

  if (state.me) {
    api.get(`/movies/${m.id}/friends`).then(({ items }) => mount($("[data-friends]", main), friendTakes(items))).catch(() => {});
  }

  return () => {
    document.removeEventListener("list:change", onList);
    document.title = "ReelMeIn · Pick a movie together";
  };
}
