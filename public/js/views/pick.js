import { html, $, $$, mount, debounce, prefersReducedMotion } from "../lib/dom.js";
import { api } from "../lib/api.js";
import { icon } from "../lib/icons.js";
import { on } from "../lib/live.js";
import { countdown, plural, ago } from "../lib/format.js";
import { state } from "../lib/store.js";
import { avatar, avatarStack } from "../components/avatar.js";
import { art, remember } from "../components/card.js";
import { mountChat } from "../components/chat.js";
import { movieSearchField } from "../components/movie-picker.js";
import { openTrailer } from "../components/trailer.js";
import { openNewRoom, copyLink } from "../components/new-room.js";
import { toast, toastError } from "../components/toast.js";
import { joinCard, bindJoin } from "./room.js";

const CONFETTI_COLOURS = ["var(--accent)", "var(--gold)", "var(--st-completed)", "var(--st-watching)", "var(--ink)"];

function confetti() {
  if (prefersReducedMotion()) return "";
  const bits = Array.from({ length: 36 }, (_, i) => {
    const x = Math.round(Math.random() * 100);
    const drift = Math.round((Math.random() - 0.5) * 160);
    const delay = Math.round(Math.random() * 500);
    const dur = 1400 + Math.round(Math.random() * 1200);
    const rot = Math.round(Math.random() * 720 - 360);
    return html`<i style="--x:${x}%;--dx:${drift}px;--d:${delay}ms;--t:${dur}ms;--r:${rot}deg;--c:${CONFETTI_COLOURS[i % CONFETTI_COLOURS.length]}"></i>`;
  });
  return html`<div class="confetti" aria-hidden="true">${bits}</div>`;
}

export default async function render(main, { params, query = {} }) {
  // listeners hang off a fresh root, so they go away with it when the next view renders
  { const root = document.createElement("div"); root.className = "view-root"; main.replaceChildren(root); main = root; }
  const id = Number(params.id);
  const me = state.me;
  let data = null;
  let wasClosed = null;
  let chatCleanup = null;
  let pickerCleanup = null;
  let tick = null;
  const offs = [];

  mount(main, html`
    <div class="container pick-page">
      <div class="page-head"><div><div class="skeleton" style="width:10rem;height:1rem"></div><div class="skeleton" style="width:20rem;height:3rem;margin-top:1rem"></div></div></div>
      <div class="pick-options">${Array.from({ length: 3 }, () => html`<div class="skeleton" style="height:9rem"></div>`)}</div>
    </div>`);

  const isOwner = () => data.pick.ownerId === me.id || data.pick.owner?.id === me.id;
  const isClosed = () => Boolean(data.pick.closedAt);

  // ---------- pieces ----------

  const headHtml = () => {
    const p = data.pick;
    const voted = data.members.filter((m) => m.votesUsed > 0).length;
    return html`
      <div class="pick-head-text">
        <p class="eyebrow"><span>Pick</span>${p.owner.id === me.id ? "Started by you" : `Started by ${p.owner.name}`}</p>
        <h1>${p.title}</h1>
        <p class="pick-status ${isClosed() ? "" : "is-open"}">
          ${isClosed()
            ? html`${icon("check")}Decided ${ago(p.closedAt)}`
            : html`<span class="live-dot"></span><span class="pick-countdown">${p.closesAt ? countdown(p.closesAt) : "Voting open"}</span>`}
          <span class="muted">· ${voted} of ${plural(data.members.length, "member")} voted</span>
        </p>
        <ul class="voter-row" role="list" aria-label="Members">
          ${data.members.map((m) => html`
            <li class="voter${m.votesUsed > 0 ? " has-voted" : ""}" title="${m.name} ${m.votesUsed > 0 ? `used ${plural(m.votesUsed, "vote")}` : "hasn't voted yet"}">
              ${avatar(m, { size: "m", link: true })}
              ${m.votesUsed > 0 ? html`<span class="voter-tick" aria-hidden="true">${icon("check")}</span>` : ""}
              <span class="visually-hidden">${m.name}${m.votesUsed > 0 ? " has voted" : " hasn't voted"}</span>
            </li>`)}
        </ul>
      </div>
      <div class="pick-head-actions">
        <button class="btn btn-ghost btn-small" type="button" data-copy>${icon("link")}Copy invite link</button>
        ${!isClosed() && isOwner() ? html`<button class="btn btn-accent btn-small" type="button" data-close-pick>${icon("crown")}Close voting & reveal</button>` : ""}
      </div>`;
  };

  const resultsHtml = (celebrate) => {
    const results = data.results ?? [];
    if (!results.length || results.every((r) => !r.votes)) {
      return html`<section class="podium-wrap panel"><p class="eyebrow">Voting closed</p><h2>No votes were cast</h2><p class="muted">Start another pick when the group is ready.</p></section>`;
    }
    const winner = results[0].movie;
    const tie = results[1] && results[1].votes === results[0].votes;
    return html`
      <section class="podium-wrap" aria-labelledby="podium-title">
        ${celebrate ? confetti() : ""}
        ${winner.backdrop ? html`<img class="podium-bg" src="${winner.backdrop}" alt="" referrerpolicy="no-referrer">` : ""}
        <div class="podium-inner">
          <p class="eyebrow"><span>${tie ? "Tied on votes" : "Tonight's pick"}</span>${tie ? "First suggestion wins" : "The votes are in"}</p>
          <h2 id="podium-title">${winner.title}</h2>
          <ol class="podium" role="list">
            ${results.slice(0, 3).map((r, i) => html`
              <li class="podium-place place-${i + 1}">
                <a class="podium-art" href="/title/${r.movie.id}">${i === 0 ? html`<span class="podium-crown">${icon("crown")}</span>` : ""}${art(r.movie, { hi: i === 0 })}</a>
                <div class="podium-step">
                  <span class="podium-n">${i + 1}</span>
                  <strong>${r.movie.title}</strong>
                  <span class="mono">${plural(r.votes, "vote")}</span>
                </div>
              </li>`)}
          </ol>
          <div class="podium-actions">
            <button class="btn btn-accent" type="button" data-trailer="${winner.id}">${icon("play")}Watch the trailer</button>
            <a class="btn btn-glass" href="/title/${winner.id}">${icon("info")}Details</a>
            <button class="btn btn-glass" type="button" data-room="${winner.id}">${icon("chat")}Open a room</button>
          </div>
        </div>
      </section>`;
  };

  const controlsHtml = () => html`
    <section class="pick-controls panel" aria-label="Add movies">
      <div class="pick-controls-top">
        <p class="votes-left" aria-live="polite"></p>
        <div class="pick-add"></div>
      </div>
      <div class="pick-suggest"></div>
    </section>`;

  const paintVotesLeft = () => {
    const el = $(".votes-left", main);
    if (!el) return;
    const left = data.myVotesLeft;
    el.classList.toggle("is-out", left === 0);
    el.innerHTML = String(html`<strong>${left}</strong><span>of ${data.pick.votesEach} votes left</span>`);
  };

  const paintSuggestions = () => {
    const el = $(".pick-suggest", main);
    if (!el) return;
    const inPick = new Set(data.options.map((o) => o.movie.id));
    const list = (data.suggestions ?? []).filter((s) => !inPick.has(s.movie.id)).slice(0, 8);
    list.forEach((s) => remember(s.movie));
    mount(el, list.length
      ? html`
        <p class="pick-suggest-label">Your group wants to watch</p>
        <div class="pick-suggest-chips">
          ${list.map((s) => html`
            <button class="chip suggest-chip" type="button" data-add="${s.movie.id}">
              ${s.movie.poster ? html`<img src="${s.movie.poster}" alt="" referrerpolicy="no-referrer">` : ""}
              <span>${s.movie.title}</span>
              <span class="muted">On ${plural(s.count, "list")}</span>
              ${icon("plus")}
            </button>`)}
        </div>`
      : "");
  };

  const optionHtml = (o, i, max) => {
    const m = o.movie;
    const closed = isClosed();
    const share = data.members.length ? o.votes / data.members.length : 0;
    const canVote = !closed && (o.mine || data.myVotesLeft > 0);
    return html`
      <li class="pick-option${o.mine ? " is-voted" : ""}${o.votes && o.votes === max ? " is-leading" : ""}" data-movie-id="${m.id}">
        <a class="po-art" href="/title/${m.id}" tabindex="-1" aria-hidden="true">${art(m)}</a>
        <div class="po-body">
          <div class="po-top">
            <div class="po-text">
              <h3><a href="/title/${m.id}">${m.title}</a></h3>
              <p class="muted">${[m.year, m.genres?.[0]].filter(Boolean).join(" · ")}${o.addedBy ? ` · added by ${o.addedBy.id === me.id ? "you" : o.addedBy.name.split(" ")[0]}` : ""}</p>
            </div>
            <div class="po-count" data-votes="${o.votes}">
              <strong>${o.votes}</strong>
              <span>${o.votes === 1 ? "vote" : "votes"}</span>
            </div>
          </div>
          <div class="po-bar" aria-hidden="true"><span style="--w:${Math.round(share * 100)}%"></span></div>
          <div class="po-foot">
            <span class="po-voters">${o.voters?.length ? avatarStack(o.voters, { max: 5 }) : html`<span class="muted">No votes yet</span>`}</span>
            ${!closed && o.canRemove && !o.votes ? html`<button class="icon-btn icon-btn-small" type="button" data-remove="${m.id}" aria-label="Remove ${m.title}" title="Remove">${icon("trash")}</button>` : ""}
            ${!closed ? html`
              <button class="btn btn-small po-vote ${o.mine ? "btn-accent" : "btn-ghost"}" type="button" data-vote="${m.id}" aria-pressed="${String(Boolean(o.mine))}" ${canVote ? "" : "disabled"} aria-label="${o.mine ? `Remove your vote for ${m.title}` : `Vote for ${m.title}`}">
                ${o.mine ? html`${icon("check")}Voted` : html`${icon("thumbUp")}Vote`}
              </button>` : ""}
          </div>
        </div>
        <span class="po-rank mono" aria-hidden="true">${i + 1}</span>
      </li>`;
  };

  const paintOptions = ({ animate = true } = {}) => {
    const list = $(".pick-options", main);
    if (!list) return;
    const before = new Map($$(".pick-option", list).map((li) => [li.dataset.movieId, { rect: li.getBoundingClientRect(), votes: Number(li.querySelector(".po-count")?.dataset.votes) }]));
    const max = Math.max(0, ...data.options.map((o) => o.votes));
    $(".pick-options-title", main).textContent = isClosed() ? "Full tally" : data.options.length ? `${plural(data.options.length, "movie")} in the running` : "Movies";
    mount(list, data.options.length
      ? html`${data.options.map((o, i) => optionHtml(o, i, max))}`
      : html`<li class="empty pick-empty">${icon("film")}<h3>No movies yet</h3><p>Search above to add the first one.</p></li>`);
    if (!animate || prefersReducedMotion()) return;
    for (const li of $$(".pick-option", list)) {
      const prev = before.get(li.dataset.movieId);
      if (!prev) {
        li.animate([{ opacity: 0, transform: "translateY(12px)" }, { opacity: 1, transform: "none" }], { duration: 350, easing: "cubic-bezier(0.22, 1, 0.36, 1)" });
        continue;
      }
      const now = li.getBoundingClientRect();
      const dy = prev.rect.top - now.top;
      if (Math.abs(dy) > 2) li.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }], { duration: 450, easing: "cubic-bezier(0.22, 1, 0.36, 1)" });
      const count = li.querySelector(".po-count");
      if (count && Number(count.dataset.votes) !== prev.votes) {
        count.classList.remove("bump");
        void count.offsetWidth;
        count.classList.add("bump");
      }
    }
  };

  const paintAll = () => {
    const closedNow = isClosed();
    const firstView = wasClosed === null;
    const justClosed = wasClosed === false && closedNow;
    mount($(".pick-head", main), headHtml());

    const resultsSlot = $(".pick-results-slot", main);
    if (closedNow && (firstView || justClosed || !resultsSlot.childElementCount)) {
      const key = `reelmein:confetti:${id}`;
      let celebrate = justClosed;
      if (firstView) {
        try {
          celebrate = !sessionStorage.getItem(key);
          sessionStorage.setItem(key, "1");
        } catch {
          celebrate = false;
        }
      }
      mount(resultsSlot, resultsHtml(celebrate));
    } else if (!closedNow) resultsSlot.innerHTML = "";

    const controlsSlot = $(".pick-controls-slot", main);
    if (closedNow) {
      pickerCleanup?.();
      pickerCleanup = null;
      controlsSlot.innerHTML = "";
    } else if (!controlsSlot.childElementCount) {
      mount(controlsSlot, controlsHtml());
      pickerCleanup = movieSearchField($(".pick-add", main), {
        placeholder: "Add a movie to the vote",
        label: "Add a movie",
        onPick: (movie) => addOption(movie.id, movie.title),
      });
    }
    paintVotesLeft();
    paintSuggestions();
    paintOptions({ animate: !firstView });
    wasClosed = closedNow;
  };

  // ---------- data ----------

  const fetchPick = async () => {
    data = await api.get(`/picks/${id}`);
    data.options.forEach((o) => remember(o.movie));
  };

  const refresh = async () => {
    if (!main.isConnected) return;
    try {
      await fetchPick();
      paintAll();
    } catch {}
  };
  const refreshSoon = debounce(refresh, 250);

  async function addOption(movieId, title = "Movie") {
    if (data.options.some((o) => o.movie.id === movieId)) return toast(`${title} is already in the running`);
    try {
      await api.post(`/picks/${id}/options`, { movieId });
      toast(`Added ${title}`);
      await refresh();
    } catch (err) {
      toastError(err);
    }
  }

  async function start() {
    try {
      await fetchPick();
    } catch (err) {
      if (err.status === 403 && err.data?.joinable) {
        mount(main, joinCard({ kind: "pick", data: err.data, code: query.invite }));
        bindJoin(main, { path: `/picks/${id}`, code: query.invite, onJoined: () => start() });
        return;
      }
      mount(main, html`<div class="container error-state"><div class="empty">${icon("vote")}<h3>${err.status === 404 ? "This pick doesn't exist" : "Couldn't open this pick"}</h3><p>${err.status === 404 ? "It may have been deleted, or the link is wrong." : err.message}</p><a class="btn btn-ghost" href="/picks">${icon("left")}All picks</a></div></div>`);
      return;
    }

    mount(main, html`
      <div class="container pick-page">
        <header class="page-head pick-head"></header>
        <div class="pick-results-slot"></div>
        <div class="pick-controls-slot"></div>
        <section class="pick-options-sec" aria-labelledby="po-title">
          <h2 id="po-title" class="social-row-title pick-options-title">Movies</h2>
          <ol class="pick-options" role="list"></ol>
        </section>
        <section class="pick-discussion" aria-labelledby="pd-title">
          <h2 id="pd-title" class="social-row-title">Discussion</h2>
          <div class="pick-chat panel"></div>
        </section>
      </div>`);

    wasClosed = null;
    paintAll();
    chatCleanup?.();
    chatCleanup = mountChat($(".pick-chat", main), {
      thread: `pick:${id}`,
      postPath: `/picks/${id}/messages`,
      messages: data.messages,
      me,
      placeholder: "Make your case…",
      emptyText: "No one has argued their case yet.",
    });

    clearInterval(tick);
    tick = setInterval(() => {
      if (!data || isClosed()) return;
      const el = $(".pick-countdown", main);
      if (data.pick.closesAt) {
        if (el) el.textContent = countdown(data.pick.closesAt);
        if (Date.now() >= data.pick.closesAt) refresh();
      }
    }, 30_000);
  }

  // ---------- interactions ----------

  main.addEventListener("click", async (e) => {
    if (!data?.pick) return;
    if (e.target.closest("[data-copy]")) return copyLink(`${location.origin}/picks/${id}?invite=${data.pick.code}`, "Invite link");

    const voteBtn = e.target.closest("[data-vote]");
    if (voteBtn) {
      const movieId = Number(voteBtn.dataset.vote);
      const o = data.options.find((x) => x.movie.id === movieId);
      if (!o) return;
      if (!o.mine && data.myVotesLeft <= 0) return toast("You've used all your votes. Take one back to vote again.");
      // optimistic
      const meUser = { id: me.id, handle: me.handle, name: me.name, hue: me.hue };
      o.mine = !o.mine;
      o.votes += o.mine ? 1 : -1;
      o.voters = o.mine ? [...(o.voters ?? []), meUser] : (o.voters ?? []).filter((v) => v.id !== me.id);
      data.myVotesLeft += o.mine ? -1 : 1;
      const mem = data.members.find((m) => m.id === me.id);
      if (mem) mem.votesUsed += o.mine ? 1 : -1;
      data.options.sort((a, b) => b.votes - a.votes);
      paintVotesLeft();
      paintOptions();
      mount($(".pick-head", main), headHtml());
      try {
        await api.post(`/picks/${id}/votes`, { movieId });
      } catch (err) {
        toastError(err);
      }
      refreshSoon();
      return;
    }

    const removeBtn = e.target.closest("[data-remove]");
    if (removeBtn) {
      removeBtn.disabled = true;
      try {
        await api.del(`/picks/${id}/options/${removeBtn.dataset.remove}`);
        await refresh();
      } catch (err) {
        toastError(err);
        removeBtn.disabled = false;
      }
      return;
    }

    const add = e.target.closest("[data-add]");
    if (add) {
      add.disabled = true;
      const s = data.suggestions.find((x) => x.movie.id === Number(add.dataset.add));
      await addOption(Number(add.dataset.add), s?.movie.title);
      return;
    }

    const closeBtn = e.target.closest("[data-close-pick]");
    if (closeBtn) {
      const votes = data.options.reduce((n, o) => n + o.votes, 0);
      if (!confirm(votes ? "Close voting and reveal the winner?" : "No one has voted yet. Close anyway?")) return;
      closeBtn.disabled = true;
      try {
        await api.post(`/picks/${id}/close`);
        await refresh();
        $(".pick-results-slot", main)?.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "start" });
      } catch (err) {
        toastError(err);
        closeBtn.disabled = false;
      }
      return;
    }

    const trailer = e.target.closest("[data-trailer]");
    if (trailer) {
      trailer.disabled = true;
      try {
        const d = await api.get(`/movies/${trailer.dataset.trailer}`);
        if (d.trailer) openTrailer(d.trailer, d.title);
        else toast("No trailer found for this one");
      } catch (err) {
        toastError(err);
      } finally {
        trailer.disabled = false;
      }
      return;
    }

    const room = e.target.closest("[data-room]");
    if (room) {
      const winner = data.results?.[0]?.movie;
      if (winner) openNewRoom({ movie: winner });
    }
  });

  offs.push(
    on("pick", (d) => {
      if (Number(d?.id) === id && data?.pick) refreshSoon();
    }),
    on("presence", ({ id: userId, online }) => {
      const m = data?.members?.find((x) => x.id === userId);
      if (!m) return;
      m.online = online;
      for (const node of $$(`.voter-row a.avatar[href="/u/${m.handle}"]`, main)) node.classList.toggle("is-online", online);
    }),
  );

  await start();

  return () => {
    chatCleanup?.();
    pickerCleanup?.();
    clearInterval(tick);
    offs.forEach((off) => off());
  };
}
