import { html, mount, $, onVisible } from "../lib/dom.js";
import { api } from "../lib/api.js";
import { posterCard } from "../components/card.js";

const SORTS = [["popular", "Popular"], ["top", "Top rated"], ["new", "Newest"]];

export default async function render(main, { query }) {
  let genre = query.genre ? Number(query.genre) : null;
  let sort = SORTS.some(([k]) => k === query.sort) ? query.sort : "popular";
  let page = 1;
  let totalPages = 1;
  let loading = false;
  let stopObserver = null;
  let alive = true;

  const { genres } = await api.get("/genres");
  const name = () => genres.find((g) => g.id === genre)?.name;

  mount(main, html`
    <div class="container browse">
      <header class="page-head">
        <div>
          <p class="eyebrow">Browse</p>
          <h1 data-title>${name() ?? "Every movie"}</h1>
        </div>
        <div class="tabs" role="tablist" aria-label="Sort">
          ${SORTS.map(([k, label]) => html`<button class="tab" type="button" role="tab" data-sort="${k}" aria-selected="${k === sort}">${label}</button>`)}
        </div>
      </header>
      <div class="chip-scroller" role="group" aria-label="Genres">
        <button class="chip" type="button" data-genre="" aria-pressed="${!genre}">All</button>
        ${genres.map((g) => html`<button class="chip" type="button" data-genre="${g.id}" aria-pressed="${g.id === genre}">${g.name}</button>`)}
      </div>
      <div class="poster-grid browse-grid" data-grid aria-live="polite"></div>
      <div class="browse-more" data-more></div>
    </div>`);

  const grid = $("[data-grid]", main);
  const more = $("[data-more]", main);

  function syncUrl() {
    const p = new URLSearchParams();
    if (genre) p.set("genre", genre);
    if (sort !== "popular") p.set("sort", sort);
    history.replaceState(history.state, "", `/browse${p.toString() ? "?" + p : ""}`);
    $("[data-title]", main).textContent = name() ?? "Every movie";
  }

  async function load(reset = false) {
    if (loading) return;
    loading = true;
    if (reset) {
      page = 1;
      mount(grid, html`${Array.from({ length: 12 }, () => html`<div class="skeleton skeleton-poster"></div>`)}`);
    }
    try {
      const data = await api.get(`/discover?sort=${sort}&page=${page}${genre ? `&genre=${genre}` : ""}`);
      if (!alive) return;
      totalPages = data.totalPages;
      const cards = data.results.map((m) => posterCard(m));
      if (reset) mount(grid, html`${cards}`);
      else grid.insertAdjacentHTML("beforeend", String(html`${cards}`));
      if (reset && !data.results.length) mount(grid, html`<div class="empty"><h3>Nothing here yet</h3><p>Try another genre.</p></div>`);
      page++;
      watchMore();
    } catch (err) {
      mount(more, html`<p class="muted">${err.message}</p>`);
    } finally {
      loading = false;
    }
  }

  function watchMore() {
    stopObserver?.();
    if (page > totalPages) {
      mount(more, "");
      return;
    }
    mount(more, html`<span class="spinner"></span>`);
    stopObserver = onVisible(more, () => load(), "600px");
  }

  main.addEventListener("click", (e) => {
    const g = e.target.closest("[data-genre]");
    const s = e.target.closest("[data-sort]");
    if (g) {
      genre = g.dataset.genre ? Number(g.dataset.genre) : null;
      for (const c of main.querySelectorAll("[data-genre]")) c.setAttribute("aria-pressed", String(c === g));
    } else if (s) {
      sort = s.dataset.sort;
      for (const t of main.querySelectorAll("[data-sort]")) t.setAttribute("aria-selected", String(t === s));
    } else return;
    syncUrl();
    load(true);
  });

  await load(true);
  return () => {
    alive = false;
    stopObserver?.();
  };
}
