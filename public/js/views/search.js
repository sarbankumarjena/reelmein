import { html, mount, $, debounce } from "../lib/dom.js";
import { icon } from "../lib/icons.js";
import { api } from "../lib/api.js";
import { posterCard } from "../components/card.js";

export default async function render(main, { query }) {
  const q = (query.q ?? "").trim();
  let token = 0;

  mount(main, html`
    <div class="container search-page">
      <header class="page-head">
        <div class="search-big">
          <p class="eyebrow">Search</p>
          <label class="search-field">
            ${icon("search")}
            <input class="search-field-input" type="search" value="${q}" placeholder="Search for a movie" aria-label="Search for a movie" autocomplete="off">
          </label>
        </div>
      </header>
      <p class="search-count muted" data-count aria-live="polite"></p>
      <div class="poster-grid" data-results></div>
    </div>`);

  const input = $(".search-field-input", main);
  const results = $("[data-results]", main);
  const count = $("[data-count]", main);

  async function run(value) {
    const t = ++token;
    const v = value.trim();
    history.replaceState(history.state, "", v ? `/search?q=${encodeURIComponent(v)}` : "/search");
    const headerInput = document.querySelector(".header-search-input");
    if (headerInput && document.activeElement !== headerInput) headerInput.value = v;
    if (!v) {
      count.textContent = "";
      mount(results, html`<div class="empty">${icon("film")}<h3>What are we watching?</h3><p>Search by title, or try an actor or director.</p></div>`);
      return;
    }
    mount(results, html`${Array.from({ length: 8 }, () => html`<div class="skeleton skeleton-poster"></div>`)}`);
    try {
      const data = await api.get(`/search?q=${encodeURIComponent(v)}`);
      if (t !== token) return;
      count.textContent = data.results.length ? `${data.results.length} result${data.results.length === 1 ? "" : "s"} for “${v}”` : "";
      mount(results, data.results.length
        ? html`${data.results.map((m) => posterCard(m))}`
        : html`<div class="empty">${icon("search")}<h3>No matches for “${v}”</h3><p>Check the spelling, or try a shorter title.</p></div>`);
    } catch (err) {
      mount(results, html`<div class="empty"><h3>Search failed</h3><p>${err.message}</p></div>`);
    }
  }

  input.addEventListener("input", debounce(() => run(input.value), 250));
  if (!q) input.focus({ preventScroll: true });
  await run(q);
}
