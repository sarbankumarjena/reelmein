import { html, mount, $, $$, prefersReducedMotion } from "../lib/dom.js";
import { icon } from "../lib/icons.js";
import { api } from "../lib/api.js";
import { state, getEntry } from "../lib/store.js";
import { runtime } from "../lib/format.js";
import { remember } from "./card.js";
import { openTrailer } from "./trailer.js";
import { toast } from "./toast.js";

const SETS = {
  trending: { label: "Trending", eyebrow: "trending today" },
  popular: { label: "Popular", eyebrow: "most popular" },
};
const DURATION = 8000;

// ---------- quick-add buttons outside cards (hero, coming soon) ----------

export function addButton(movie, { cls = "" } = {}) {
  remember(movie);
  const entry = state.me ? getEntry(movie.id) : null;
  return html`<button class="icon-btn quick-add ${cls}${entry ? " is-on" : ""}" type="button" data-quick-add="${movie.id}" data-title="${movie.title}" aria-label="${entry ? `Edit ${movie.title} on My List` : `Add ${movie.title} to My List`}" title="${entry ? "On your list: edit" : "Add to My List"}">${icon(entry ? "check" : "plus")}</button>`;
}

export function syncAddButtons(root) {
  for (const btn of $$(".quick-add[data-quick-add]", root)) {
    const on = Boolean(getEntry(btn.dataset.quickAdd));
    if (btn.classList.contains("is-on") === on) continue;
    const title = btn.dataset.title ?? "this movie";
    btn.classList.toggle("is-on", on);
    btn.innerHTML = String(icon(on ? "check" : "plus"));
    btn.setAttribute("aria-label", on ? `Edit ${title} on My List` : `Add ${title} to My List`);
    btn.title = on ? "On your list: edit" : "Add to My List";
  }
}

// ---------- trailers ----------

const trailerCache = new Map();

// plays the movie's trailer, fetching details when the card has no trailer key. Resolves with the dialog (or null).
export async function playTrailer(movie, btn = null) {
  let video = movie.trailerKey ? { key: movie.trailerKey, name: `${movie.title} trailer` } : trailerCache.get(movie.id);
  if (!video) {
    if (btn) btn.setAttribute("aria-busy", "true");
    try {
      const d = await api.get(`/movies/${movie.id}`);
      video = d.trailer ?? d.videos?.[0] ?? null;
      trailerCache.set(movie.id, video);
    } catch {
      video = null;
    } finally {
      btn?.removeAttribute("aria-busy");
    }
  }
  if (!video?.key) {
    toast(`No trailer for ${movie.title} yet`);
    return null;
  }
  openTrailer(video, movie.title);
  const dialogs = $$(".trailer-dialog");
  return dialogs[dialogs.length - 1] ?? null;
}

// ---------- hero carousel ----------

function slideHtml(m, i, setKey) {
  remember(m);
  const meta = [
    m.year && html`<span>${m.year}</span>`,
    m.rating && html`<span class="rating">${icon("star")}${m.rating.toFixed(1)}${m.ratingSource ? html`<span class="hero-src">${m.ratingSource}</span>` : ""}</span>`,
    m.runtime && html`<span>${runtime(m.runtime)}</span>`,
    m.genres?.length && html`<span>${m.genres.slice(0, 3).join(" · ")}</span>`,
  ].filter(Boolean);
  const img = m.backdrop ?? m.posterHi ?? m.poster;
  return html`
    <article class="hero-slide" data-index="${i}" aria-roledescription="slide">
      <div class="hero-media${m.backdrop ? "" : " is-poster"}">
        ${img ? html`<img class="hero-img" src="${img}" alt="" decoding="async" referrerpolicy="no-referrer"${i === 0 ? html` fetchpriority="high"` : ""}>` : ""}
      </div>
      <div class="hero-shade"></div>
      <div class="hero-content">
        <p class="eyebrow hero-eyebrow"><span>#${i + 1}</span>${SETS[setKey].eyebrow}</p>
        <h2 class="hero-title">${m.logo ? html`<img class="hero-logo" src="${m.logo}" alt="${m.title}" referrerpolicy="no-referrer">` : m.title}</h2>
        ${meta.length ? html`<p class="meta-line hero-meta">${meta}</p>` : ""}
        ${m.overview ? html`<p class="hero-overview">${m.overview}</p>` : ""}
        <div class="hero-actions">
          <button class="btn btn-accent" type="button" data-trailer="${m.id}">${icon("play")}Play trailer</button>
          <a class="btn btn-glass" href="/title/${m.id}">${icon("info")}More info</a>
          ${state.me ? addButton(m, { cls: "hero-add" }) : ""}
        </div>
      </div>
    </article>`;
}

// sets: { trending: Card[], popular: Card[] }. Returns a cleanup function.
export function renderHero(host, sets = {}) {
  const available = Object.keys(SETS).filter((k) => sets[k]?.length);
  if (!available.length) {
    host.innerHTML = "";
    return () => {};
  }

  let setKey = available[0];
  let items = [];
  let index = 0;
  const auto = !prefersReducedMotion();
  const reasons = new Set();

  mount(host, html`
    <section class="hero${auto ? "" : " is-static"}" aria-roledescription="carousel" aria-label="Featured movies">
      <div class="hero-slides"></div>
      ${available.length > 1
        ? html`<div class="hero-tabs tabs" role="tablist" aria-label="Featured list" data-tour="hero-tabs">
            ${available.map((k) => html`<button class="tab" type="button" role="tab" data-set="${k}" aria-selected="${String(k === setKey)}">${SETS[k].label}</button>`)}
          </div>`
        : ""}
      <div class="hero-dots" role="group" aria-label="Choose a featured movie"></div>
    </section>`);

  const hero = $(".hero", host);
  const slidesEl = $(".hero-slides", hero);
  const dotsEl = $(".hero-dots", hero);
  hero.style.setProperty("--hero-dur", `${DURATION}ms`);

  const sync = () => hero.classList.toggle("is-paused", reasons.size > 0);
  const pause = (r) => (reasons.add(r), sync());
  const resume = (r) => (reasons.delete(r), sync());

  function activate(i) {
    if (!items.length) return;
    index = (i + items.length) % items.length;
    $$(".hero-slide", slidesEl).forEach((s, k) => {
      const on = k === index;
      s.classList.toggle("is-active", on);
      s.toggleAttribute("inert", !on);
      s.setAttribute("aria-hidden", String(!on));
      s.setAttribute("aria-label", `${k + 1} of ${items.length}: ${items[k].title}`);
      const add = s.querySelector(".quick-add");
      if (add) add.toggleAttribute("data-tour", false);
      if (on && add) add.setAttribute("data-tour", "quick-add");
    });
    const dots = $$(".hero-dot", dotsEl);
    dots.forEach((d) => d.classList.remove("is-active"));
    void dotsEl.offsetWidth; // restart the progress animation
    dots.forEach((d, k) => {
      d.classList.toggle("is-active", k === index);
      d.classList.toggle("is-done", k < index);
      if (k === index) d.setAttribute("aria-current", "true");
      else d.removeAttribute("aria-current");
    });
  }

  function renderSet() {
    items = sets[setKey];
    mount(slidesEl, html`${items.map((m, i) => slideHtml(m, i, setKey))}`);
    mount(dotsEl, html`${items.map((m, i) => html`<button class="hero-dot" type="button" data-go="${i}" aria-label="Show ${m.title}"><span class="hero-bar"></span></button>`)}`);
    $$(".tab", hero).forEach((t) => t.setAttribute("aria-selected", String(t.dataset.set === setKey)));
    activate(0);
  }

  renderSet();

  // ---- events ----
  const onClick = async (e) => {
    const tab = e.target.closest(".hero-tabs .tab");
    if (tab) {
      if (tab.dataset.set !== setKey) {
        setKey = tab.dataset.set;
        renderSet();
      }
      return;
    }
    const dot = e.target.closest(".hero-dot");
    if (dot) return activate(Number(dot.dataset.go));
    const play = e.target.closest("[data-trailer]");
    if (play) {
      const movie = items.find((m) => m.id === Number(play.dataset.trailer));
      if (!movie) return;
      pause("trailer");
      const dlg = await playTrailer(movie, play);
      if (dlg) dlg.addEventListener("close", () => resume("trailer"), { once: true });
      else resume("trailer");
    }
  };

  const onAnimEnd = (e) => {
    if (!auto || e.animationName !== "hero-progress") return;
    if (!e.target.closest(".hero-dot.is-active")) return;
    activate(index + 1);
  };

  const onKey = (e) => {
    if (e.target.closest("input, textarea, select")) return;
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    const dir = e.key === "ArrowRight" ? 1 : -1;
    const tab = e.target.closest(".hero-tabs .tab");
    if (tab) {
      const tabs = $$(".hero-tabs .tab", hero);
      const nextTab = tabs[(tabs.indexOf(tab) + dir + tabs.length) % tabs.length];
      nextTab.focus();
      nextTab.click();
    } else activate(index + dir);
    e.preventDefault();
  };

  let touch = null;
  const onTouchStart = (e) => {
    const t = e.touches[0];
    touch = { x: t.clientX, y: t.clientY };
    pause("touch");
  };
  const onTouchEnd = (e) => {
    resume("touch");
    if (!touch) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - touch.x;
    const dy = t.clientY - touch.y;
    touch = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.3) activate(index + (dx < 0 ? 1 : -1));
  };

  const onEnter = (e) => e.pointerType === "mouse" && pause("hover");
  const onLeave = () => resume("hover");
  const onFocusIn = () => pause("focus");
  const onFocusOut = (e) => {
    if (!hero.contains(e.relatedTarget)) resume("focus");
  };
  const onVisibility = () => (document.hidden ? pause("hidden") : resume("hidden"));
  const onTourStart = () => pause("tour");
  const onTourEnd = () => resume("tour");
  const onList = () => syncAddButtons(hero);

  hero.addEventListener("click", onClick);
  dotsEl.addEventListener("animationend", onAnimEnd);
  hero.addEventListener("keydown", onKey);
  hero.addEventListener("touchstart", onTouchStart, { passive: true });
  hero.addEventListener("touchend", onTouchEnd, { passive: true });
  hero.addEventListener("pointerenter", onEnter);
  hero.addEventListener("pointerleave", onLeave);
  hero.addEventListener("focusin", onFocusIn);
  hero.addEventListener("focusout", onFocusOut);
  document.addEventListener("visibilitychange", onVisibility);
  document.addEventListener("tour:start", onTourStart);
  document.addEventListener("tour:end", onTourEnd);
  document.addEventListener("list:change", onList);

  const io = "IntersectionObserver" in window
    ? new IntersectionObserver(([entry]) => (entry.isIntersecting ? resume("offscreen") : pause("offscreen")), { threshold: 0.15 })
    : null;
  io?.observe(hero);

  return () => {
    io?.disconnect();
    document.removeEventListener("visibilitychange", onVisibility);
    document.removeEventListener("tour:start", onTourStart);
    document.removeEventListener("tour:end", onTourEnd);
    document.removeEventListener("list:change", onList);
  };
}
