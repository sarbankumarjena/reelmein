import { html, $, $$, debounce } from "../lib/dom.js";
import { api } from "../lib/api.js";
import { icon } from "../lib/icons.js";
import { remember } from "./card.js";

let uid = 0;

const thumb = (m) =>
  m.poster
    ? html`<img src="${m.poster}" alt="" loading="lazy" referrerpolicy="no-referrer">`
    : html`<span class="mpick-noart" style="--hue:${(m.id * 47) % 360}">${icon("film")}</span>`;

// Search-as-you-type movie field. onPick(card) is called with the chosen movie.
// suggestions: [{ movie, label }] shown as chips under the field.
export function movieSearchField(root, { onPick, placeholder = "Search for a movie…", label = "Search movies", suggestions = [], clearOnPick = true, autofocus = false } = {}) {
  const id = `mpick-${++uid}`;
  let results = [];
  let active = -1;
  let seq = 0;

  root.classList.add("mpick");
  root.innerHTML = String(html`
    <div class="mpick-field">
      ${icon("search")}
      <label class="visually-hidden" for="${id}">${label}</label>
      <input id="${id}" class="input mpick-input" type="search" placeholder="${placeholder}" autocomplete="off" spellcheck="false"
        role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="${id}-list" ${autofocus ? "autofocus" : ""}>
      <span class="mpick-spin spinner" hidden></span>
    </div>
    <ul class="mpick-list" id="${id}-list" role="listbox" aria-label="Matching movies" hidden></ul>
    ${suggestions.length ? html`
      <div class="mpick-suggest" role="list" aria-label="Suggestions">
        ${suggestions.map((s, i) => html`<button class="chip mpick-chip" type="button" role="listitem" data-suggest="${i}">${s.movie.poster ? html`<img src="${s.movie.poster}" alt="" referrerpolicy="no-referrer">` : ""}<span>${s.movie.title}</span>${s.label ? html`<span class="muted">${s.label}</span>` : ""}</button>`)}
      </div>` : ""}`);

  const input = $(".mpick-input", root);
  const list = $(".mpick-list", root);
  const spin = $(".mpick-spin", root);

  const open = (show) => {
    list.hidden = !show;
    input.setAttribute("aria-expanded", String(show));
    if (!show) {
      active = -1;
      input.removeAttribute("aria-activedescendant");
    }
  };

  const paint = () => {
    $$(".mpick-option", list).forEach((li, i) => {
      li.setAttribute("aria-selected", String(i === active));
      if (i === active) {
        input.setAttribute("aria-activedescendant", li.id);
        li.scrollIntoView({ block: "nearest" });
      }
    });
  };

  const render = (q) => {
    if (!results.length) {
      list.innerHTML = String(html`<li class="mpick-none" role="presentation">No movies match “${q}”</li>`);
    } else {
      list.innerHTML = String(html`${results.map((m, i) => html`
        <li class="mpick-option" id="${id}-o${i}" role="option" aria-selected="false" data-i="${i}">
          ${thumb(m)}
          <span class="mpick-text"><strong>${m.title}</strong><span class="muted">${[m.year, m.genres?.slice(0, 2).join(", ")].filter(Boolean).join(" · ")}</span></span>
          ${m.rating ? html`<span class="rating">${icon("star")}${m.rating.toFixed(1)}</span>` : ""}
        </li>`)}`);
    }
    open(true);
  };

  const search = debounce(async (q) => {
    const mine = ++seq;
    spin.hidden = false;
    try {
      const data = await api.get(`/search?q=${encodeURIComponent(q)}`);
      if (mine !== seq) return;
      results = (data.results ?? []).slice(0, 8).map(remember);
      active = results.length ? 0 : -1;
      render(q);
      paint();
    } catch {
      if (mine === seq) {
        results = [];
        list.innerHTML = String(html`<li class="mpick-none" role="presentation">Search isn't available right now</li>`);
        open(true);
      }
    } finally {
      if (mine === seq) spin.hidden = true;
    }
  }, 250);

  const pick = (movie) => {
    if (!movie) return;
    open(false);
    if (clearOnPick) input.value = "";
    else input.value = movie.title;
    results = [];
    onPick?.(movie);
  };

  input.addEventListener("input", () => {
    const q = input.value.trim();
    if (q.length < 2) {
      seq++;
      spin.hidden = true;
      return open(false);
    }
    search(q);
  });

  input.addEventListener("keydown", (e) => {
    if (list.hidden && e.key !== "ArrowDown") {
      if (e.key === "Enter") e.preventDefault();
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (list.hidden && results.length) open(true);
      active = Math.min(results.length - 1, active + 1);
      paint();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      active = Math.max(0, active - 1);
      paint();
    } else if (e.key === "Enter") {
      e.preventDefault();
      pick(results[active]);
    } else if (e.key === "Escape") {
      e.stopPropagation();
      e.preventDefault();
      open(false);
    }
  });

  list.addEventListener("mousedown", (e) => e.preventDefault());
  list.addEventListener("click", (e) => {
    const li = e.target.closest(".mpick-option");
    if (li) pick(results[Number(li.dataset.i)]);
  });
  root.addEventListener("click", (e) => {
    const chip = e.target.closest("[data-suggest]");
    if (chip) pick(suggestions[Number(chip.dataset.suggest)]?.movie);
  });

  const outside = (e) => {
    if (!root.contains(e.target)) open(false);
  };
  document.addEventListener("pointerdown", outside);

  return () => document.removeEventListener("pointerdown", outside);
}
