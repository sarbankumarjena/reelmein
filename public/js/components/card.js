import { html, $$ } from "../lib/dom.js";
import { icon } from "../lib/icons.js";
import { state, getEntry, setEntry, statusLabel } from "../lib/store.js";
import { openListEditor } from "./list-editor.js";
import { toast, toastError } from "./toast.js";
import { navigate } from "../lib/router.js";

// every card rendered is remembered so quick actions have the movie without a refetch
const registry = new Map();
export const remember = (movie) => {
  if (movie?.id) registry.set(Number(movie.id), { ...registry.get(Number(movie.id)), ...movie });
  return movie;
};
export const known = (id) => registry.get(Number(id)) ?? null;

const hueOf = (id) => (Number(id) * 47) % 360;

export function art(movie, { hi = false, wide = false } = {}) {
  const src = wide ? movie.backdropSm ?? movie.backdrop : hi ? movie.posterHi ?? movie.poster : movie.poster;
  if (src) return html`<img src="${src}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">`;
  return html`<div class="card-art" style="--hue:${hueOf(movie.id)}"><span>${movie.title}</span></div>`;
}

export function cardMeta(movie) {
  const bits = [];
  if (movie.year) bits.push(html`<span>${movie.year}</span>`);
  if (movie.rating) bits.push(html`<span class="rating">${icon("star")}${movie.rating.toFixed(1)}</span>`);
  if (movie.genres?.[0]) bits.push(html`<span>${movie.genres[0]}</span>`);
  return bits;
}

function statusBadge(entry) {
  if (!entry) return "";
  return html`<span class="card-status status-pill" data-status="${entry.status}">${statusLabel(entry.status)}${entry.score ? html`<span class="status-score">${entry.score}</span>` : ""}</span>`;
}

function addButton(movie, entry) {
  return html`<button class="card-add icon-btn icon-btn-small${entry ? " is-on" : ""}" type="button" data-quick-add="${movie.id}" aria-label="${entry ? `Edit ${movie.title} on My List` : `Add ${movie.title} to My List`}" title="${entry ? "On your list: edit" : "Add to My List"}">${icon(entry ? "check" : "plus")}</button>`;
}

// Poster card. options: wide (landscape backdrop card), rank (Top 10 number), sub (custom line under the title)
export function posterCard(movie, { wide = false, rank = null, sub = null, compact = false } = {}) {
  remember(movie);
  const entry = state.me ? getEntry(movie.id) : null;
  return html`
    <article class="card${wide ? " card-wide" : ""}${rank ? " card-ranked" : ""}${compact ? " card-compact" : ""}" data-movie-id="${movie.id}">
      ${rank ? html`<span class="card-rank" aria-hidden="true">${rank}</span>` : ""}
      <a class="card-link" href="/title/${movie.id}" aria-label="${movie.title}${movie.year ? ` (${movie.year})` : ""}">
        <div class="card-media">${art(movie, { wide })}</div>
      </a>
      ${statusBadge(entry)}
      <div class="card-info">
        <h3 class="card-title">${movie.title}</h3>
        <p class="card-meta">${sub ?? cardMeta(movie)}</p>
      </div>
      ${state.me ? addButton(movie, entry) : ""}
    </article>`;
}

// keep cards in sync with the list, everywhere on the page
function refreshCards(movieId) {
  const sel = movieId ? `.card[data-movie-id="${movieId}"]` : ".card[data-movie-id]";
  for (const card of $$(sel)) {
    const id = Number(card.dataset.movieId);
    const movie = known(id) ?? { id, title: "" };
    const entry = getEntry(id);
    card.querySelector(".card-status")?.remove();
    const badge = statusBadge(entry);
    if (badge) card.querySelector(".card-link").insertAdjacentHTML("afterend", String(badge));
    const btn = card.querySelector(".card-add");
    if (btn) btn.outerHTML = String(addButton(movie, entry));
  }
}

let wired = false;
export function initCards() {
  if (wired) return;
  wired = true;
  document.addEventListener("list:change", (e) => refreshCards(e.detail?.all ? null : e.detail?.movieId));
  document.addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-quick-add]");
    if (!btn) return;
    e.preventDefault();
    e.stopPropagation();
    if (!state.me) return navigate(`/login?next=${encodeURIComponent(location.pathname)}`);
    const id = Number(btn.dataset.quickAdd);
    const movie = known(id) ?? { id, title: "This movie" };
    if (getEntry(id)) return openListEditor(movie);
    try {
      btn.disabled = true;
      await setEntry(id, { status: "plan" }, movie);
      toast(`${movie.title} added to Plan to watch`, { action: { label: "Change", fn: () => openListEditor(movie) } });
    } catch (err) {
      toastError(err);
    } finally {
      btn.disabled = false;
    }
  });
}
