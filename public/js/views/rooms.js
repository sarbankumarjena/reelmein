import { html, $, mount, debounce } from "../lib/dom.js";
import { api } from "../lib/api.js";
import { icon } from "../lib/icons.js";
import { on } from "../lib/live.js";
import { ago } from "../lib/format.js";
import { state } from "../lib/store.js";
import { avatarStack } from "../components/avatar.js";
import { openNewRoom } from "../components/new-room.js";

const hueOf = (id) => (Number(id) * 67) % 360;

function roomCard(r) {
  const me = state.me;
  const img = r.movie?.backdropSm ?? r.movie?.backdrop ?? r.movie?.poster;
  const who = r.last ? (r.last.user.id === me.id ? "You" : r.last.user.name.split(" ")[0]) : "";
  return html`
    <li class="room-card${r.unread ? " has-unread" : ""}">
      <a href="/rooms/${r.id}" class="room-card-link">
        <div class="room-card-media" style="--hue:${hueOf(r.id)}">
          ${img ? html`<img src="${img}" alt="" loading="lazy" referrerpolicy="no-referrer">` : html`<span class="room-card-glyph">${icon("chat")}</span>`}
          ${r.unread ? html`<span class="unread-badge" aria-label="${r.unread} unread">${r.unread > 99 ? "99+" : r.unread}</span>` : ""}
        </div>
        <div class="room-card-body">
          <h3>${r.title}</h3>
          ${r.movie ? html`<p class="room-card-movie muted">${icon("film")}${r.movie.title}${r.movie.year ? ` · ${r.movie.year}` : ""}</p>` : ""}
          <p class="room-card-last">
            ${r.last
              ? html`<span class="room-card-who">${who}:</span> ${r.last.spoiler ? html`<span class="spoiler-word">${icon("eyeOff")}Spoiler</span>` : r.last.body}`
              : html`<span class="muted">No messages yet</span>`}
          </p>
          <div class="room-card-foot">
            ${avatarStack(r.members, { max: 4 })}
            <span class="muted mono">${ago(r.last?.createdAt ?? r.createdAt)}</span>
          </div>
        </div>
      </a>
    </li>`;
}

export default async function render(main) {
  // listeners hang off a fresh root, so they go away with it when the next view renders
  { const root = document.createElement("div"); root.className = "view-root"; main.replaceChildren(root); main = root; }
  mount(main, html`
    <div class="container rooms-page">
      <header class="page-head">
        <div>
          <p class="eyebrow">Talk it over</p>
          <h1>Rooms</h1>
        </div>
        <button class="btn btn-accent" type="button" data-new>${icon("plus")}New room</button>
      </header>
      <div class="rooms-body"><ul class="room-grid" role="list">${Array.from({ length: 3 }, () => html`<li class="skeleton" style="height:14rem"></li>`)}</ul></div>
    </div>`);

  const body = $(".rooms-body", main);

  const load = async () => {
    if (!main.isConnected) return;
    try {
      const { rooms } = await api.get("/rooms");
      const sorted = [...rooms].sort((a, b) => (b.last?.createdAt ?? b.createdAt) - (a.last?.createdAt ?? a.createdAt));
      mount(body, sorted.length
        ? html`<ul class="room-grid" role="list">${sorted.map(roomCard)}</ul>`
        : html`
          <div class="empty">
            ${icon("chat")}
            <h3>No rooms yet</h3>
            <p>Open a room about a movie and invite your friends to talk about it. Spoilers stay hidden until tapped.</p>
            <button class="btn btn-accent" type="button" data-new>${icon("plus")}New room</button>
          </div>`);
    } catch (err) {
      mount(body, html`<div class="empty">${icon("chat")}<h3>Couldn't load your rooms</h3><p>${err.message}</p></div>`);
    }
  };

  await load();
  const refresh = debounce(load, 400);

  main.addEventListener("click", (e) => {
    if (e.target.closest("[data-new]")) openNewRoom();
  });

  const offs = [
    on("thread", ({ thread }) => thread?.startsWith("room:") && refresh()),
    on("room", refresh),
  ];
  return () => offs.forEach((off) => off());
}
