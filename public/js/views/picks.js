import { html, $, mount, debounce } from "../lib/dom.js";
import { api } from "../lib/api.js";
import { icon } from "../lib/icons.js";
import { on } from "../lib/live.js";
import { countdown, plural, ago } from "../lib/format.js";
import { state } from "../lib/store.js";
import { avatarStack } from "../components/avatar.js";
import { art } from "../components/card.js";
import { openNewPick } from "../components/new-pick.js";

function pickCard(p) {
  const me = state.me;
  const closed = Boolean(p.closedAt);
  const leader = p.leader;
  return html`
    <li class="pick-card${closed ? " is-closed" : ""}">
      <a class="pick-card-link" href="/picks/${p.id}">
        <div class="pick-card-art">
          ${leader ? art(leader) : html`<span class="pick-card-glyph">${icon("vote")}</span>`}
          ${leader ? html`<span class="pick-card-leader"><strong>${closed ? html`${icon("crown")}Winner` : "Leading"}</strong>${p.leaderVotes ? html`<span>${plural(p.leaderVotes, "vote")}</span>` : ""}</span>` : ""}
        </div>
        <div class="pick-card-body">
          <p class="pick-card-state ${closed ? "" : "is-open"}">
            ${closed ? html`Closed ${ago(p.closedAt)}` : html`<span class="live-dot"></span>${p.closesAt ? countdown(p.closesAt) : "Voting open"}`}
          </p>
          <h3>${p.title}</h3>
          <p class="muted">${p.owner.id === me.id ? "Started by you" : `Started by ${p.owner.name.split(" ")[0]}`}${leader ? html` · ${closed ? "" : "leading: "}<strong>${leader.title}</strong>` : ""}</p>
          <div class="pick-card-foot">
            ${avatarStack(p.members, { max: 4 })}
            <span class="mono muted">${plural(p.options, "movie")}</span>
            ${closed ? "" : html`<span class="votes-used mono" title="Your votes used">${p.myVotes}/${p.votesEach} votes</span>`}
          </div>
        </div>
      </a>
    </li>`;
}

export default async function render(main) {
  // listeners hang off a fresh root, so they go away with it when the next view renders
  { const root = document.createElement("div"); root.className = "view-root"; main.replaceChildren(root); main = root; }
  mount(main, html`
    <div class="container picks-page">
      <header class="page-head">
        <div>
          <p class="eyebrow">Group votes</p>
          <h1>Picks</h1>
        </div>
        <button class="btn btn-accent" type="button" data-new>${icon("plus")}New pick</button>
      </header>
      <div class="picks-body"><ul class="pick-grid" role="list">${Array.from({ length: 3 }, () => html`<li class="skeleton" style="height:11rem"></li>`)}</ul></div>
    </div>`);

  const body = $(".picks-body", main);

  const load = async () => {
    if (!main.isConnected) return;
    try {
      const { picks } = await api.get("/picks");
      const open = picks.filter((p) => !p.closedAt).sort((a, b) => (a.closesAt ?? Infinity) - (b.closesAt ?? Infinity) || b.createdAt - a.createdAt);
      const closed = picks.filter((p) => p.closedAt).sort((a, b) => b.closedAt - a.closedAt);
      mount(body, picks.length
        ? html`
          ${open.length ? html`
            <section class="pick-section" aria-labelledby="open-title">
              <h2 id="open-title" class="social-row-title">Open <span class="count-badge">${open.length}</span></h2>
              <ul class="pick-grid" role="list">${open.map(pickCard)}</ul>
            </section>` : ""}
          ${closed.length ? html`
            <section class="pick-section" aria-labelledby="closed-title">
              <h2 id="closed-title" class="social-row-title">Decided</h2>
              <ul class="pick-grid" role="list">${closed.map(pickCard)}</ul>
            </section>` : ""}`
        : html`
          <div class="empty">
            ${icon("vote")}
            <h3>Can't decide what to watch?</h3>
            <p>Start a pick, add a few movies, and let your friends vote. The most votes wins.</p>
            <button class="btn btn-accent" type="button" data-new>${icon("plus")}Start a pick</button>
          </div>`);
    } catch (err) {
      mount(body, html`<div class="empty">${icon("vote")}<h3>Couldn't load your picks</h3><p>${err.message}</p></div>`);
    }
  };

  await load();
  const refresh = debounce(load, 500);

  main.addEventListener("click", (e) => {
    if (e.target.closest("[data-new]")) openNewPick();
  });

  const tick = setInterval(load, 60_000);
  const off = on("pick", refresh);
  return () => {
    off();
    clearInterval(tick);
  };
}
