import { html, raw, mount, $, $$, prefersReducedMotion, debounce } from "../lib/dom.js";
import { api } from "../lib/api.js";
import { icon } from "../lib/icons.js";
import { state, statusLabel } from "../lib/store.js";
import { ago, releaseDate, daysUntil, plural } from "../lib/format.js";
import { on } from "../lib/live.js";
import { avatar, avatarStack } from "../components/avatar.js";
import { posterCard, remember } from "../components/card.js";
import { row, rowSkeleton, scroller, initRows } from "../components/row.js";
import { renderHero, addButton, syncAddButtons, playTrailer } from "../components/hero.js";

const pad = (n) => String(n).padStart(2, "0");

const MOODS = {
  "Science Fiction": "Mind-bending",
  Animation: "Animated worlds",
  Comedy: "Feel-good laughs",
  Thriller: "Edge of your seat",
  Romance: "Date night",
  Drama: "Big feelings",
  Horror: "Lights off",
  Action: "Pure adrenaline",
  Adventure: "Epic journeys",
  Fantasy: "Other worlds",
  Crime: "Heists & hustles",
  Mystery: "Whodunits",
  Family: "Family night",
  History: "True stories",
  Music: "Turn it up",
  War: "On the front line",
  Documentary: "Real life",
  Western: "Out West",
};

const VERB = {
  watching: "is watching",
  completed: "watched",
  on_hold: "paused",
  dropped: "dropped",
  plan: "wants to watch",
};

// ---------- loading + error ----------

const skeleton = () => html`
  <div class="home-skeleton" aria-busy="true" aria-label="Loading movies">
    <div class="hero-skeleton">
      <div class="hero-skeleton-copy">
        <span class="skeleton" style="width: 9rem; height: 0.9rem"></span>
        <span class="skeleton" style="width: min(28rem, 80%); height: 3.4rem"></span>
        <span class="skeleton" style="width: min(34rem, 90%); height: 3.6rem"></span>
        <span class="skeleton" style="width: 16rem; height: 2.9rem; border-radius: 999px"></span>
      </div>
    </div>
    ${rowSkeleton("wide", 6)}
    ${rowSkeleton("poster", 9)}
  </div>`;

const errorState = (err) => html`
  <div class="error-state">
    ${icon("film", { size: 40 })}
    <h2>Couldn't load movies</h2>
    <p class="muted">${err?.message ?? "Something went wrong."}</p>
    <button class="btn btn-accent" type="button" data-retry>Try again</button>
  </div>`;

// ---------- your circle ----------

function circleShell() {
  if (!state.me) {
    return html`
      <section class="circle-guest" data-tour="friends-row" aria-labelledby="guest-h">
        <div class="guest-card">
          <div class="guest-art" aria-hidden="true">
            <span class="avatar avatar-l" style="--hue: 18">${icon("film")}</span>
            <span class="avatar avatar-l" style="--hue: 200">${icon("vote")}</span>
            <span class="avatar avatar-l" style="--hue: 140">${icon("chat")}</span>
          </div>
          <div class="guest-copy">
            <h2 id="guest-h">Movie night is better together.</h2>
            <p>See what friends are watching, share your list and vote on what to watch next.</p>
          </div>
          <div class="guest-actions">
            <a class="btn btn-accent" href="/login">Sign in</a>
            <a class="btn btn-ghost" href="/signup">Create account</a>
          </div>
        </div>
      </section>`;
  }
  return html`
    <section class="circle" data-tour="friends-row" aria-labelledby="circle-h">
      <header class="row-head">
        <div class="row-heading">
          <p class="eyebrow">Your circle</p>
          <h2 class="row-title" id="circle-h">What friends are watching</h2>
        </div>
        <div class="circle-side">
          <p class="circle-online" hidden></p>
          <a class="link-arrow" href="/friends">Friends${icon("right")}</a>
        </div>
      </header>
      <div class="circle-body">
        <div class="row-track" aria-hidden="true">
          ${Array.from({ length: 4 }, () => html`<div class="activity activity-skel"><div class="skeleton"></div></div>`)}
        </div>
      </div>
    </section>`;
}

function activityCard(item) {
  const m = remember(item.movie);
  const img = m.backdropSm ?? m.backdrop ?? m.posterHi ?? m.poster;
  const first = item.user.name.split(/\s+/)[0];
  return html`
    <article class="activity" data-movie-id="${m.id}">
      <a class="activity-link" href="/title/${m.id}" aria-label="${first} ${VERB[item.status] ?? statusLabel(item.status)} ${m.title}">
        <div class="activity-media${m.backdropSm || m.backdrop ? "" : " is-poster"}">
          ${img ? html`<img src="${img}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : html`<div class="card-art" style="--hue:${(m.id * 47) % 360}"><span>${m.title}</span></div>`}
          <span class="status-pill activity-status" data-status="${item.status}">${statusLabel(item.status)}</span>
        </div>
        <div class="activity-body">
          <p class="activity-who">${avatar(item.user, { size: "s" })}<span><strong>${first}</strong> ${VERB[item.status] ?? ""}</span></p>
          <h3 class="activity-title">${m.title}</h3>
          ${item.note ? html`<p class="activity-note">“${item.note}”</p>` : ""}
          <p class="activity-foot">
            ${item.score ? html`<span class="rating">${icon("star")}${item.score}/10</span>` : ""}
            <span>${ago(item.updatedAt)}</span>
          </p>
        </div>
      </a>
    </article>`;
}

async function loadCircle(root, cleanups) {
  const section = $(".circle", root);
  if (!state.me || !section) return;
  const body = $(".circle-body", section);
  const onlineEl = $(".circle-online", section);
  let rowsCleanup = () => {};

  const paint = async () => {
    let activity;
    let friends;
    try {
      [activity, friends] = await Promise.all([api.get("/friends/activity"), api.get("/friends")]);
    } catch {
      if (section.isConnected) mount(body, html`<p class="circle-empty-line muted">Couldn't load your circle right now.</p>`);
      return;
    }
    if (!section.isConnected) return;

    const list = friends.friends ?? [];
    const online = list.filter((f) => f.user.online).map((f) => f.user);
    onlineEl.hidden = !online.length;
    if (online.length) mount(onlineEl, html`${avatarStack(online, { max: 4 })}<span>${online.length} online</span>`);

    const incoming = friends.incoming?.length ?? 0;
    rowsCleanup();
    if (!list.length) {
      mount(body, html`
        <div class="circle-empty">
          <div>
            <h3>Bring your people.</h3>
            <p>Add friends to see what they're watching, compare tastes and vote on movie night.</p>
          </div>
          <a class="btn btn-accent" href="/friends">${icon("userPlus")}${incoming ? `${plural(incoming, "friend request")} waiting` : "Find friends"}</a>
        </div>`);
    } else if (!activity.items?.length) {
      mount(body, html`
        <div class="circle-empty">
          <div>
            <h3>Quiet in here.</h3>
            <p>Your friends haven't added anything yet. Start a pick and get them going.</p>
          </div>
          <a class="btn btn-ghost" href="/picks">${icon("vote")}Start a pick</a>
        </div>`);
    } else {
      mount(body, scroller(activity.items.slice(0, 20).map(activityCard), { label: "Friends' activity", cls: "activity-track" }));
      rowsCleanup = initRows(body);
    }
  };

  await paint();
  const repaint = debounce(paint, 900);
  cleanups.push(
    on("presence", repaint),
    on("friends", repaint),
    on("list", repaint),
    () => rowsCleanup(),
  );
}

// ---------- top rated: pinned horizontal scroll ----------

function pinnedSection(items) {
  if (!items?.length) return "";
  const src = items.find((m) => m.ratingSource)?.ratingSource;
  return html`
    <section class="pinned" aria-labelledby="pinned-h">
      <div class="pinned-sticky">
        <header class="pinned-head">
          <div class="row-heading">
            <p class="eyebrow">All-time greats</p>
            <h2 class="pinned-title" id="pinned-h">Top rated of all time</h2>
          </div>
          <div class="pinned-side">
            ${src ? html`<p class="tag">By ${src} rating</p>` : ""}
            <div class="pinned-progress" aria-hidden="true"><span></span></div>
            <p class="pinned-count mono" aria-hidden="true"><span class="pinned-now">01</span> / ${pad(items.length)}</p>
          </div>
        </header>
        <div class="pinned-viewport">
          <div class="pinned-track" role="group" aria-label="Top rated of all time">
            ${items.map((m, i) =>
              posterCard(m, {
                sub: [
                  html`<span class="pin-num">${pad(i + 1)}</span>`,
                  m.year ? html`<span>${m.year}</span>` : "",
                  m.rating ? html`<span class="rating">${icon("star")}${m.rating.toFixed(1)}</span>` : "",
                ],
              }),
            )}
          </div>
        </div>
      </div>
    </section>`;
}

function initPinned(root) {
  const section = $(".pinned", root);
  if (!section) return () => {};
  const vp = $(".pinned-viewport", section);
  const track = $(".pinned-track", section);
  const bar = $(".pinned-progress span", section);
  const now = $(".pinned-now", section);
  const cards = $$(".card", track);
  const mq = matchMedia("(min-width: 761px) and (prefers-reduced-motion: no-preference)");
  let distance = 0;
  let enabled = false;
  let raf = 0;

  const tick = () => {
    raf = 0;
    if (!enabled) return;
    const rect = section.getBoundingClientRect();
    const total = rect.height - innerHeight;
    const p = total > 0 ? Math.min(1, Math.max(0, -rect.top / total)) : 0;
    track.style.transform = `translate3d(${(-p * distance).toFixed(1)}px, 0, 0)`;
    bar.style.transform = `scaleX(${p.toFixed(4)})`;
    now.textContent = pad(Math.min(cards.length, Math.round(p * (cards.length - 1)) + 1));
  };
  const onScroll = () => {
    if (!raf) raf = requestAnimationFrame(tick);
  };
  const measure = () => {
    enabled = mq.matches && cards.length > 3;
    section.classList.toggle("is-pinned", enabled);
    if (!enabled) {
      section.style.height = "";
      track.style.transform = "";
      return;
    }
    distance = Math.max(0, track.scrollWidth - vp.clientWidth);
    section.style.height = `${Math.round(innerHeight + distance)}px`;
    tick();
  };

  // keyboard users: bring a focused card into view by scrolling the page to it
  const onFocus = (e) => {
    if (!enabled || !distance) return;
    const card = e.target.closest(".card");
    if (!card) return;
    vp.scrollLeft = 0;
    const target = Math.min(1, Math.max(0, (card.offsetLeft - vp.clientWidth * 0.35) / distance));
    const top = section.getBoundingClientRect().top + scrollY + target * (section.offsetHeight - innerHeight);
    window.scrollTo({ top, behavior: "auto" });
  };

  addEventListener("scroll", onScroll, { passive: true });
  addEventListener("resize", measure);
  mq.addEventListener("change", measure);
  track.addEventListener("focusin", onFocus);
  requestAnimationFrame(measure);

  return () => {
    cancelAnimationFrame(raf);
    removeEventListener("scroll", onScroll);
    removeEventListener("resize", measure);
    mq.removeEventListener("change", measure);
  };
}

// ---------- browse by mood: two marquees ----------

function moodsSection(genres) {
  const usable = (genres ?? []).filter((g) => g.items?.length);
  if (!usable.length) return "";
  const used = new Set();
  // next image for a genre, avoiding films already shown on another tile
  const pick = (g) => {
    const m = g.items.find((x) => !used.has(x.id) && (x.backdropSm || x.backdrop)) ?? g.items.find((x) => !used.has(x.id)) ?? g.items[0];
    used.add(m.id);
    return m;
  };
  const tile = (g, m, focusable) => {
    const img = m.backdropSm ?? m.backdrop ?? m.posterHi ?? m.poster;
    return html`
      <a class="mood-tile" href="/browse?genre=${g.id}"${focusable ? "" : raw(' tabindex="-1" aria-hidden="true"')}>
        <span class="mood-media">${img ? html`<img src="${img}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : ""}</span>
        <span class="mood-shade"></span>
        <span class="mood-text">
          <span class="mood-name">${MOODS[g.name] ?? g.name}</span>
          <span class="mood-genre">${g.name}</span>
        </span>
      </a>`;
  };
  const track = (list, focusable) => {
    let set = [];
    let first = true;
    while (set.length < 8) {
      set = set.concat(list.map((g) => ({ g, m: pick(g), focus: focusable && first })));
      first = false;
    }
    const half = set.map(({ g, m, focus }) => tile(g, m, focus));
    const copy = set.map(({ g, m }) => tile(g, m, false));
    return html`<div class="marquee-track" style="--dur:${set.length * 7}s">${half}${copy}</div>`;
  };
  return html`
    <section class="moods" aria-labelledby="moods-h">
      <header class="row-head">
        <div class="row-heading">
          <p class="eyebrow">Browse by mood</p>
          <h2 class="row-title" id="moods-h">What are you in the mood for?</h2>
        </div>
        <a class="link-arrow" href="/browse">All genres${icon("right")}</a>
      </header>
      <div class="marquee">${track(usable, true)}</div>
      <div class="marquee marquee-reverse">${track([...usable].reverse(), false)}</div>
    </section>`;
}

// ---------- coming soon: stacked sticky cards ----------

function calendar(m) {
  if (!m.release) return null;
  const d = new Date(m.release + "T00:00:00");
  if (m.releasePrecision === "year") return { top: "Year", big: String(d.getFullYear()) };
  if (m.releasePrecision === "month") return { top: String(d.getFullYear()), big: d.toLocaleDateString("en-GB", { month: "short" }) };
  return { top: d.toLocaleDateString("en-GB", { month: "short" }), big: String(d.getDate()) };
}

function soonCard(m, i) {
  remember(m);
  const d = daysUntil(m.release);
  const when =
    d == null ? "" : d <= 0 ? "Out now" : d === 1 ? "Tomorrow" : m.releasePrecision === "day" || !m.releasePrecision ? `in ${d} days` : "";
  const cal = calendar(m);
  const img = m.backdrop ?? m.posterHi ?? m.poster;
  return html`
    <li class="soon-card" style="--i:${i}" data-movie-id="${m.id}">
      <div class="soon-media${m.backdrop ? "" : " is-poster"}">
        ${img ? html`<img src="${img}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : ""}
      </div>
      <div class="soon-shade"></div>
      ${cal ? html`<div class="soon-cal" aria-hidden="true"><span class="soon-cal-top">${cal.top}</span><span class="soon-cal-big">${cal.big}</span></div>` : ""}
      <div class="soon-body">
        <p class="soon-date"><span>${releaseDate(m.release, m.releasePrecision ?? "day")}</span>${when ? html`<span class="soon-when">${when}</span>` : ""}</p>
        <h3 class="soon-name"><a href="/title/${m.id}">${m.title}</a></h3>
        ${m.genres?.length ? html`<p class="soon-genres">${m.genres.slice(0, 3).join(" · ")}</p>` : ""}
        ${m.overview ? html`<p class="soon-overview">${m.overview}</p>` : ""}
        <div class="soon-actions">
          <button class="btn btn-accent btn-small" type="button" data-soon-trailer="${m.id}">${icon("play")}Trailer</button>
          <a class="btn btn-glass btn-small" href="/title/${m.id}">${icon("info")}Details</a>
          ${state.me ? addButton(m) : ""}
        </div>
      </div>
    </li>`;
}

function soonSection(items) {
  const list = (items ?? []).filter((m) => m.backdrop || m.posterHi || m.poster).slice(0, 6);
  if (!list.length) return "";
  return html`
    <section class="soon" aria-labelledby="soon-h">
      <header class="row-head">
        <div class="row-heading">
          <p class="eyebrow">Coming soon</p>
          <h2 class="row-title" id="soon-h">Mark your calendar</h2>
        </div>
      </header>
      <ol class="soon-stack" role="list">${list.map(soonCard)}</ol>
    </section>`;
}

function initSoon(root, movies) {
  const cards = $$(".soon-card", root);
  const onClick = async (e) => {
    const b = e.target.closest("[data-soon-trailer]");
    if (!b) return;
    const m = movies.find((x) => x.id === Number(b.dataset.soonTrailer));
    if (m) playTrailer(m, b);
  };
  root.addEventListener("click", onClick);
  if (cards.length < 2 || prefersReducedMotion()) return () => root.removeEventListener("click", onClick);

  let raf = 0;
  const tick = () => {
    raf = 0;
    for (let i = 0; i < cards.length - 1; i++) {
      const a = cards[i].getBoundingClientRect();
      const b = cards[i + 1].getBoundingClientRect();
      const overlap = Math.min(1, Math.max(0, (a.bottom - b.top) / a.height));
      cards[i].style.setProperty("--shrink", overlap.toFixed(3));
    }
  };
  const onScroll = () => {
    if (!raf) raf = requestAnimationFrame(tick);
  };
  addEventListener("scroll", onScroll, { passive: true });
  tick();
  return () => {
    cancelAnimationFrame(raf);
    removeEventListener("scroll", onScroll);
    root.removeEventListener("click", onClick);
  };
}

// ---------- page ----------

function page(data) {
  const { hero, rows } = data;
  return html`
    <h1 class="visually-hidden">ReelMeIn: pick a movie with your friends</h1>
    <div class="home-hero"></div>
    <div class="home-sections">
      ${circleShell()}
      ${row({ title: "Trending now", items: rows.trending, kind: "wide", id: "trending" })}
      ${row({ title: "Top 10 this week", items: rows.top10, kind: "top10", id: "top10" })}
      ${row({ title: "Popular in India", items: rows.india, id: "india" })}
      ${pinnedSection(rows.topRated)}
      ${row({ title: "In cinemas now", items: rows.nowPlaying, id: "cinemas" })}
      ${moodsSection(rows.genres)}
      ${soonSection(rows.upcoming)}
      ${(rows.genres ?? []).map((g) => row({ title: g.name, items: g.items, href: `/browse?genre=${g.id}`, id: `genre-${g.id}` }))}
    </div>`;
}

export default async function render(main) {
  const root = document.createElement("div");
  root.className = "home";
  main.replaceChildren(root);
  const cleanups = [];
  const cleanup = () => {
    for (const fn of cleanups.splice(0)) {
      try {
        fn();
      } catch {}
    }
  };

  const load = async () => {
    cleanup();
    mount(root, skeleton());
    let data;
    try {
      data = await api.get("/home");
    } catch (err) {
      if (!root.isConnected) return;
      mount(root, errorState(err));
      $("[data-retry]", root).addEventListener("click", load, { once: true });
      return;
    }
    if (!root.isConnected) return;

    mount(root, page(data));
    cleanups.push(renderHero($(".home-hero", root), data.hero ?? {}));
    cleanups.push(initRows(root));
    cleanups.push(initPinned(root));
    const soon = $(".soon", root);
    if (soon) cleanups.push(initSoon(soon, data.rows.upcoming ?? []));
    const onList = () => soon && syncAddButtons(soon);
    document.addEventListener("list:change", onList);
    cleanups.push(() => document.removeEventListener("list:change", onList));

    loadCircle(root, cleanups);

    if (state.me && !state.me.toured) {
      const t = setTimeout(() => {
        if (root.isConnected) import("../components/tutorial.js").then((m) => m.startTour());
      }, 700);
      cleanups.push(() => clearTimeout(t));
    }
  };

  await load();
  return cleanup;
}
