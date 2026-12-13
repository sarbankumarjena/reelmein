import { html, $, mount } from "../lib/dom.js";
import { icon } from "../lib/icons.js";
import { ago } from "../lib/format.js";
import { state, STATUSES, statusLabel, setEntry, loadMyList } from "../lib/store.js";
import { posterCard, art } from "../components/card.js";
import { toast, toastError } from "../components/toast.js";
import { shareLink } from "../components/new-room.js";

const VIEW_KEY = "reelmein:list-view";
export const SORTS = [
  { key: "updated", label: "Recently updated" },
  { key: "score", label: "Score" },
  { key: "title", label: "Title" },
  { key: "year", label: "Year" },
];

// ---------- helpers shared with the profile page ----------

export function listStats(entries) {
  const byStatus = Object.fromEntries(STATUSES.map((s) => [s.key, 0]));
  let sum = 0;
  let scored = 0;
  for (const e of entries) {
    byStatus[e.status] = (byStatus[e.status] ?? 0) + 1;
    if (e.score) {
      sum += e.score;
      scored++;
    }
  }
  return { total: entries.length, mean: scored ? Math.round((sum / scored) * 100) / 100 : null, scored, byStatus };
}

export function sortEntries(entries, sort) {
  const list = [...entries];
  const title = (e) => e.movie?.title ?? "";
  if (sort === "score") list.sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || b.updatedAt - a.updatedAt);
  else if (sort === "title") list.sort((a, b) => title(a).localeCompare(title(b)));
  else if (sort === "year") list.sort((a, b) => (Number(b.movie?.year) || 0) - (Number(a.movie?.year) || 0));
  else list.sort((a, b) => b.updatedAt - a.updatedAt);
  return list;
}

export function statsBlock(stats, { label = "Movies" } = {}) {
  const total = stats.total || 1;
  return html`
    <section class="list-stats panel" aria-label="List statistics">
      <dl class="list-figures">
        <div><dt>${label}</dt><dd>${stats.total}</dd></div>
        <div><dt>Mean score</dt><dd>${stats.mean != null ? stats.mean.toFixed(2) : "–"}</dd></div>
        <div><dt>Seen</dt><dd>${stats.byStatus.completed ?? 0}</dd></div>
        <div><dt>To watch</dt><dd>${stats.byStatus.plan ?? 0}</dd></div>
      </dl>
      <div class="status-bar" role="img" aria-label="${STATUSES.map((s) => `${s.label}: ${stats.byStatus[s.key] ?? 0}`).join(", ")}">
        ${STATUSES.map((s) => (stats.byStatus[s.key] ? html`<span data-status="${s.key}" style="flex:${stats.byStatus[s.key] / total}"></span>` : ""))}
      </div>
      <ul class="status-legend" role="list">
        ${STATUSES.map((s) => html`<li data-status="${s.key}"><span class="status-dot"></span>${s.label}<span class="mono">${stats.byStatus[s.key] ?? 0}</span></li>`)}
      </ul>
    </section>`;
}

export function statusTabs(stats, active, { label = "Filter by status" } = {}) {
  const tabs = [{ key: "all", label: "All", count: stats.total }, ...STATUSES.map((s) => ({ key: s.key, label: s.label, count: stats.byStatus[s.key] ?? 0 }))];
  return html`
    <div class="tabs" role="tablist" aria-label="${label}">
      ${tabs.map((t) => html`<button class="tab" type="button" role="tab" data-tab="${t.key}" aria-selected="${String(t.key === active)}">${t.key !== "all" ? html`<span class="status-dot" data-status="${t.key}"></span>` : ""}${t.label}<span class="count">${t.count}</span></button>`)}
    </div>`;
}

const scoreOptions = (score) => html`<option value="" ${!score ? "selected" : ""}>–</option>${Array.from({ length: 10 }, (_, i) => 10 - i).map((n) => html`<option value="${n}" ${n === score ? "selected" : ""}>${n}</option>`)}`;
const statusOptions = (status) => STATUSES.map((s) => html`<option value="${s.key}" ${s.key === status ? "selected" : ""}>${s.label}</option>`);

export function listTable(entries, { readOnly = false } = {}) {
  return html`
    <div class="list-table-wrap">
      <table class="list-table">
        <thead>
          <tr><th class="lt-n" scope="col">#</th><th scope="col">Title</th><th class="lt-score" scope="col">Score</th><th class="lt-status" scope="col">Status</th><th class="lt-when" scope="col">Updated</th></tr>
        </thead>
        <tbody>
          ${entries.map((e, i) => {
            const m = e.movie ?? { id: e.movieId, title: "Unknown title" };
            return html`
              <tr data-status="${e.status}" data-movie-id="${e.movieId}">
                <td class="lt-n mono">${i + 1}</td>
                <td class="lt-title">
                  <a class="lt-movie" href="/title/${m.id}">
                    <span class="lt-thumb">${art(m)}</span>
                    <span class="lt-text">
                      <strong>${m.title}</strong>
                      <span class="muted">${[m.year, m.genres?.slice(0, 2).join(", ")].filter(Boolean).join(" · ")}</span>
                      ${e.note ? html`<span class="lt-note">“${e.note}”</span>` : ""}
                    </span>
                  </a>
                </td>
                <td class="lt-score">
                  ${readOnly
                    ? html`<span class="lt-score-val">${e.score ? html`${icon("star")}${e.score}` : "–"}</span>`
                    : html`<select class="select lt-select" data-field="score" aria-label="Score for ${m.title}">${scoreOptions(e.score)}</select>`}
                </td>
                <td class="lt-status">
                  ${readOnly
                    ? html`<span class="status-pill" data-status="${e.status}">${statusLabel(e.status)}</span>`
                    : html`<select class="select lt-select lt-status-select" data-field="status" aria-label="Status for ${m.title}">${statusOptions(e.status)}</select>`}
                </td>
                <td class="lt-when muted">${ago(e.updatedAt)}</td>
              </tr>`;
          })}
        </tbody>
      </table>
    </div>`;
}

export function listGrid(entries, { theirs = false } = {}) {
  return html`
    <div class="poster-grid">
      ${entries.map((e) => posterCard(e.movie ?? { id: e.movieId, title: "Unknown title" }, theirs
        ? { sub: html`<span class="status-pill" data-status="${e.status}">${statusLabel(e.status)}</span>${e.score ? html`<span class="rating">${icon("star")}${e.score}</span>` : ""}` }
        : {}))}
    </div>`;
}

export function viewToggle(view) {
  return html`
    <div class="view-toggle" role="group" aria-label="Layout">
      <button class="icon-btn icon-btn-small${view === "grid" ? " is-on" : ""}" type="button" data-view="grid" aria-pressed="${String(view === "grid")}" aria-label="Poster grid">${icon("film")}</button>
      <button class="icon-btn icon-btn-small${view === "table" ? " is-on" : ""}" type="button" data-view="table" aria-pressed="${String(view === "table")}" aria-label="Table">${icon("list")}</button>
    </div>`;
}

export function sortSelect(sort, id = "list-sort") {
  return html`
    <label class="visually-hidden" for="${id}">Sort by</label>
    <select class="select list-sort" id="${id}" data-sort>
      ${SORTS.map((s) => html`<option value="${s.key}" ${s.key === sort ? "selected" : ""}>${s.label}</option>`)}
    </select>`;
}

const readView = () => {
  try {
    return localStorage.getItem(VIEW_KEY) === "table" ? "table" : "grid";
  } catch {
    return "grid";
  }
};

const saveView = (v) => {
  try {
    localStorage.setItem(VIEW_KEY, v);
  } catch {}
};

// ---------- My List ----------

export default async function render(main, { query = {} } = {}) {
  // listeners hang off a fresh root, so they go away with it when the next view renders
  { const root = document.createElement("div"); root.className = "view-root"; main.replaceChildren(root); main = root; }
  const me = state.me;
  const validStatus = (s) => s === "all" || STATUSES.some((x) => x.key === s);
  let status = validStatus(query.status) ? query.status : "all";
  let sort = SORTS.some((s) => s.key === query.sort) ? query.sort : "updated";
  let view = readView();

  mount(main, html`
    <div class="container list-page">
      <header class="page-head">
        <div>
          <p class="eyebrow">My List</p>
          <h1>Your movies</h1>
        </div>
        <button class="btn btn-ghost" type="button" data-share>${icon("share")}Share my list</button>
      </header>
      <div class="list-stats-slot"><div class="skeleton" style="height:9rem"></div></div>
      <div class="list-toolbar"></div>
      <div class="list-body"><div class="poster-grid">${Array.from({ length: 8 }, () => html`<div class="skeleton" style="aspect-ratio:2/3"></div>`)}</div></div>
    </div>`);

  const statsSlot = $(".list-stats-slot", main);
  const toolbar = $(".list-toolbar", main);
  const body = $(".list-body", main);

  try {
    await loadMyList();
  } catch (err) {
    mount(body, html`<div class="empty">${icon("film")}<h3>Couldn't load your list</h3><p>${err.message}</p></div>`);
    return;
  }

  const entries = () => [...state.myList.values()];

  const syncUrl = () => {
    const params = new URLSearchParams(location.search);
    status === "all" ? params.delete("status") : params.set("status", status);
    sort === "updated" ? params.delete("sort") : params.set("sort", sort);
    const qs = params.toString();
    history.replaceState(history.state, "", location.pathname + (qs ? `?${qs}` : ""));
  };

  const paint = () => {
    const all = entries();
    const stats = listStats(all);
    mount(statsSlot, statsBlock(stats));
    mount(toolbar, html`${statusTabs(stats, status)}<div class="list-controls">${sortSelect(sort)}${viewToggle(view)}</div>`);
    const shown = sortEntries(status === "all" ? all : all.filter((e) => e.status === status), sort);
    if (!all.length) {
      mount(body, html`
        <div class="empty">
          ${icon("list")}
          <h3>Your list is empty</h3>
          <p>Tap + on any movie to save it here, then track what you're watching and score what you've seen.</p>
          <a class="btn btn-accent" href="/browse">${icon("compass")}Browse movies</a>
        </div>`);
    } else if (!shown.length) {
      mount(body, html`<div class="empty"><h3>Nothing in ${statusLabel(status)}</h3><p>Change a movie's status to see it here.</p></div>`);
    } else {
      mount(body, view === "table" ? listTable(shown) : listGrid(shown));
    }
  };

  paint();

  let queued = false;
  const onListChange = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      // keep focus on a table select while it re-renders
      const focused = document.activeElement?.closest?.("tr[data-movie-id]");
      const focusKey = focused ? [focused.dataset.movieId, document.activeElement.dataset.field] : null;
      paint();
      if (focusKey) $(`tr[data-movie-id="${focusKey[0]}"] [data-field="${focusKey[1]}"]`, main)?.focus();
    });
  };
  document.addEventListener("list:change", onListChange);

  main.addEventListener("click", (e) => {
    const tab = e.target.closest("[data-tab]");
    if (tab) {
      status = tab.dataset.tab;
      syncUrl();
      paint();
      $(`[data-tab="${status}"]`, main)?.focus();
      return;
    }
    const v = e.target.closest("[data-view]");
    if (v) {
      view = v.dataset.view;
      saveView(view);
      paint();
      return;
    }
    if (e.target.closest("[data-share]")) shareLink(`${location.origin}/u/${me.handle}`, { title: `${me.name}'s movie list`, label: "List link" });
  });

  main.addEventListener("change", async (e) => {
    if (e.target.matches("[data-sort]")) {
      sort = e.target.value;
      syncUrl();
      return paint();
    }
    const field = e.target.dataset.field;
    if (!field) return;
    const row = e.target.closest("tr[data-movie-id]");
    const id = Number(row.dataset.movieId);
    const entry = state.myList.get(id);
    if (!entry) return;
    const next = { status: entry.status, score: entry.score ?? null, note: entry.note ?? "" };
    if (field === "score") next.score = e.target.value ? Number(e.target.value) : null;
    if (field === "status") next.status = e.target.value;
    e.target.disabled = true;
    try {
      await setEntry(id, next, entry.movie);
      toast(field === "score" ? (next.score ? `Scored ${entry.movie?.title ?? "it"} ${next.score}/10` : "Score cleared") : `Moved to ${statusLabel(next.status)}`);
    } catch (err) {
      toastError(err);
      paint();
    }
  });

  return () => document.removeEventListener("list:change", onListChange);
}

