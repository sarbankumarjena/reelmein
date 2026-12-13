import { html, $, $$, mount, debounce } from "../lib/dom.js";
import { api } from "../lib/api.js";
import { icon } from "../lib/icons.js";
import { on } from "../lib/live.js";
import { plural } from "../lib/format.js";
import { state } from "../lib/store.js";
import { avatar } from "../components/avatar.js";
import { toast, toastError } from "../components/toast.js";
import { copyLink } from "../components/new-room.js";

function relationButton(u) {
  switch (u.relation) {
    case "self":
      return html`<span class="muted">You</span>`;
    case "friend":
      return html`<span class="status-pill" data-status="watching">${icon("check")}Friends</span>`;
    case "outgoing":
      return html`<button class="btn btn-ghost btn-small" type="button" data-act="decline" data-handle="${u.handle}">${icon("clock")}Requested</button>`;
    case "incoming":
      return html`<button class="btn btn-accent btn-small" type="button" data-act="accept" data-handle="${u.handle}">${icon("check")}Accept</button>`;
    default:
      return html`<button class="btn btn-ghost btn-small" type="button" data-act="add" data-handle="${u.handle}">${icon("userPlus")}Add</button>`;
  }
}

function personRow(u, actions) {
  return html`
    <li class="person-row" data-user-id="${u.id}">
      ${avatar(u, { size: "l", link: true })}
      <a class="person-name" href="/u/${u.handle}"><strong>${u.name}</strong><span class="muted mono">@${u.handle}</span></a>
      <div class="person-actions">${actions}</div>
    </li>`;
}

function friendCard({ user, match, watching }) {
  return html`
    <li class="friend-card" data-user-id="${user.id}">
      <a class="friend-card-link" href="/u/${user.handle}" aria-label="${user.name}'s profile"></a>
      <div class="friend-card-top">
        ${avatar(user, { size: "l" })}
        ${match != null ? html`<span class="match-pill" title="Taste match">${match}%<span> match</span></span>` : ""}
      </div>
      <h3>${user.name}</h3>
      <p class="muted mono">@${user.handle}</p>
      <p class="friend-watching">
        ${watching
          ? html`<span class="status-dot" data-status="watching"></span><span>Watching <a href="/title/${watching.id}">${watching.title}</a></span>`
          : html`<span class="muted">Nothing on the go</span>`}
      </p>
    </li>`;
}

export default async function render(main) {
  // listeners hang off a fresh root, so they go away with it when the next view renders
  { const root = document.createElement("div"); root.className = "view-root"; main.replaceChildren(root); main = root; }
  const me = state.me;
  let data = null;

  mount(main, html`
    <div class="container friends-page">
      <header class="page-head">
        <div>
          <p class="eyebrow">Your circle</p>
          <h1>Friends</h1>
        </div>
        <button class="btn btn-ghost" type="button" data-invite>${icon("link")}Copy invite link</button>
      </header>
      <div class="friends-main"><div class="friend-grid">${Array.from({ length: 4 }, () => html`<div class="skeleton" style="height:12rem"></div>`)}</div></div>
      <section class="find-people panel" aria-labelledby="find-title">
        <h2 id="find-title" class="social-row-title">Find people</h2>
        <div class="find-field">
          ${icon("search")}
          <label class="visually-hidden" for="find-input">Search by name or handle</label>
          <input class="input" id="find-input" type="search" placeholder="Search by name or @handle" autocomplete="off">
        </div>
        <ul class="people-list find-results" role="list" aria-live="polite"></ul>
      </section>
    </div>`);

  const slot = $(".friends-main", main);
  const results = $(".find-results", main);
  const input = $("#find-input", main);

  const paint = () => {
    const { friends, incoming, outgoing } = data;
    const sorted = [...friends].sort((a, b) => Number(b.user.online) - Number(a.user.online) || a.user.name.localeCompare(b.user.name));
    const online = friends.filter((f) => f.user.online).length;
    mount(slot, html`
      ${incoming.length ? html`
        <section class="friend-section" aria-labelledby="req-title">
          <h2 id="req-title" class="social-row-title">Requests <span class="count-badge">${incoming.length}</span></h2>
          <ul class="people-list" role="list">
            ${incoming.map((u) => personRow(u, html`
              <button class="btn btn-accent btn-small" type="button" data-act="accept" data-handle="${u.handle}">${icon("check")}Accept</button>
              <button class="btn btn-ghost btn-small" type="button" data-act="decline" data-handle="${u.handle}">Decline</button>`))}
          </ul>
        </section>` : ""}
      <section class="friend-section" aria-labelledby="fr-title">
        <h2 id="fr-title" class="social-row-title">${friends.length ? html`${plural(friends.length, "friend")}${online ? html`<span class="muted online-count"> · ${online} online</span>` : ""}` : "Friends"}</h2>
        ${friends.length
          ? html`<ul class="friend-grid" role="list">${sorted.map(friendCard)}</ul>`
          : html`
            <div class="empty">
              ${icon("users")}
              <h3>No friends yet</h3>
              <p>Search for people below or share your invite link. The demo crew accept straight away.</p>
              <button class="btn btn-accent" type="button" data-crew>${icon("userPlus")}Add the demo crew</button>
            </div>`}
      </section>
      ${outgoing.length ? html`
        <section class="friend-section" aria-labelledby="out-title">
          <h2 id="out-title" class="social-row-title">Sent requests</h2>
          <ul class="people-list" role="list">
            ${outgoing.map((u) => personRow(u, html`<button class="btn btn-ghost btn-small" type="button" data-act="decline" data-handle="${u.handle}">Cancel</button>`))}
          </ul>
        </section>` : ""}`);
  };

  const load = async () => {
    if (!main.isConnected) return;
    data = await api.get("/friends");
    paint();
  };

  try {
    await load();
  } catch (err) {
    mount(slot, html`<div class="empty">${icon("users")}<h3>Couldn't load your friends</h3><p>${err.message}</p></div>`);
  }

  let lastQuery = "";
  let seq = 0;
  const search = debounce(async () => {
    const q = input.value.trim().replace(/^@/, "");
    lastQuery = q;
    if (q.length < 2) {
      results.innerHTML = "";
      return;
    }
    const mine = ++seq;
    try {
      const { users } = await api.get(`/users/search?q=${encodeURIComponent(q)}`);
      if (mine !== seq) return;
      mount(results, users.length
        ? html`${users.map((u) => personRow(u, relationButton(u)))}`
        : html`<li class="muted find-none">No one matches “${q}”.</li>`);
    } catch (err) {
      if (mine === seq) mount(results, html`<li class="field-error">${err.message}</li>`);
    }
  }, 220);
  input.addEventListener("input", search);

  const refreshAll = async () => {
    await load().catch(() => {});
    if (lastQuery.length >= 2) search();
  };

  main.addEventListener("click", async (e) => {
    if (e.target.closest("[data-invite]")) return copyLink(`${location.origin}/u/${me.handle}`, "Invite link");

    const crew = e.target.closest("[data-crew]");
    if (crew) {
      crew.disabled = true;
      try {
        const { users } = await api.get("/demo");
        const known = new Set([me.handle.toLowerCase(), ...(data?.friends ?? []).map((f) => f.user.handle.toLowerCase())]);
        const todo = users.filter((u) => !known.has(u.handle.toLowerCase()));
        for (const u of todo) await api.post("/friends/request", { handle: u.handle });
        toast(todo.length ? `Added ${plural(todo.length, "friend")}` : "You're already friends with the crew");
        await refreshAll();
      } catch (err) {
        toastError(err);
        crew.disabled = false;
      }
      return;
    }

    const btn = e.target.closest("[data-act]");
    if (!btn) return;
    const handle = btn.dataset.handle;
    btn.disabled = true;
    try {
      if (btn.dataset.act === "add") {
        const { relation } = await api.post("/friends/request", { handle });
        toast(relation === "friend" ? `You and @${handle} are now friends` : "Request sent");
      } else if (btn.dataset.act === "accept") {
        await api.post("/friends/accept", { handle });
        toast(`You and @${handle} are now friends`);
      } else if (btn.dataset.act === "decline") {
        await api.post("/friends/decline", { handle });
      }
      await refreshAll();
    } catch (err) {
      toastError(err);
      btn.disabled = false;
    }
  });

  const offs = [
    on("friends", refreshAll),
    on("presence", ({ id, online }) => {
      const f = data?.friends.find((x) => x.user.id === id);
      if (!f) return;
      f.user.online = online;
      for (const node of $$(`[data-user-id="${id}"] .avatar`, main)) node.classList.toggle("is-online", online);
      const count = data.friends.filter((x) => x.user.online).length;
      const label = $(".online-count", main);
      if (label) label.textContent = count ? ` · ${count} online` : "";
    }),
  ];

  return () => offs.forEach((off) => off());
}
