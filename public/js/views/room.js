import { html, el, $, $$, mount } from "../lib/dom.js";
import { api } from "../lib/api.js";
import { icon } from "../lib/icons.js";
import { on } from "../lib/live.js";
import { plural } from "../lib/format.js";
import { state } from "../lib/store.js";
import { navigate } from "../lib/router.js";
import { avatar, avatarStack } from "../components/avatar.js";
import { art } from "../components/card.js";
import { mountChat } from "../components/chat.js";
import { openTrailer } from "../components/trailer.js";
import { toast, toastError } from "../components/toast.js";
import { getFriends, friendChecklist, checkedHandles, copyLink } from "../components/new-room.js";

// card shown to signed-in people who opened an invite link but aren't members yet (shared with picks)
export function joinCard({ kind, data, code, onJoin }) {
  const item = data.room ?? data.pick ?? {};
  const movie = item.movie ?? null;
  const members = item.members ?? data.members ?? [];
  return html`
    <div class="container join-wrap">
      <div class="join-card panel">
        ${movie?.backdropSm || movie?.backdrop ? html`<img class="join-bg" src="${movie.backdropSm ?? movie.backdrop}" alt="" referrerpolicy="no-referrer">` : ""}
        <div class="join-inner">
          <span class="join-icon">${icon(kind === "room" ? "chat" : "vote")}</span>
          <p class="eyebrow">${kind === "room" ? "You're invited to a room" : "You're invited to vote"}</p>
          <h1>${item.title ?? (kind === "room" ? "Room" : "Pick")}</h1>
          ${movie ? html`<p class="muted">${icon("film")} ${movie.title}${movie.year ? ` · ${movie.year}` : ""}</p>` : ""}
          ${members.length ? html`<div class="join-members">${avatarStack(members, { max: 6, size: "m" })}<span class="muted">${plural(members.length, "member")}</span></div>` : ""}
          ${code
            ? html`<button class="btn btn-accent" type="button" data-join>${icon("door")}Join ${kind}</button>`
            : html`<p class="muted">Ask a member to send you the invite link.</p>`}
          <a class="link-arrow" href="${kind === "room" ? "/rooms" : "/picks"}">${icon("left")} Back to ${kind === "room" ? "rooms" : "picks"}</a>
        </div>
      </div>
    </div>`;
}

export function bindJoin(main, { path, code, onJoined }) {
  const btn = $("[data-join]", main);
  btn?.addEventListener("click", async () => {
    btn.disabled = true;
    try {
      await api.post(`${path}/join`, { code });
      const clean = location.pathname;
      history.replaceState(history.state, "", clean);
      onJoined();
    } catch (err) {
      toastError(err);
      btn.disabled = false;
    }
  });
}

function memberList(members, ownerId) {
  const me = state.me;
  const sorted = [...members].sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name));
  return html`
    <ul class="member-list" role="list">
      ${sorted.map((u) => html`
        <li data-user-id="${u.id}">
          ${avatar(u, { size: "s", link: true })}
          <a href="/u/${u.handle}">${u.id === me.id ? "You" : u.name}</a>
          ${u.id === ownerId ? html`<span class="tag">Host</span>` : ""}
        </li>`)}
    </ul>`;
}

function openInvite(room, onDone) {
  return getFriends().then((friends) => {
    const inRoom = new Set(room.members.map((m) => m.id));
    const candidates = friends.filter((f) => !inRoom.has(f.id));
    const dlg = el(html`
      <dialog class="dialog social-dialog" aria-labelledby="ri-title">
        <form novalidate>
          <div class="dialog-head">
            <div><p class="eyebrow">${room.title}</p><h2 id="ri-title">Invite friends</h2></div>
            <button class="icon-btn icon-btn-small" type="button" data-cancel aria-label="Close">${icon("x")}</button>
          </div>
          <div class="dialog-body">
            ${friendChecklist(candidates, { emptyText: "All your friends are already here." })}
            <button class="btn btn-ghost btn-small" type="button" data-copy>${icon("link")}Copy invite link instead</button>
          </div>
          <div class="dialog-foot">
            <button class="btn btn-ghost" type="button" data-cancel>Cancel</button>
            <button class="btn btn-accent" type="submit" ${candidates.length ? "" : "disabled"}>${icon("userPlus")}Invite</button>
          </div>
        </form>
      </dialog>`);
    dlg.addEventListener("click", (e) => {
      if (e.target === dlg || e.target.closest("[data-cancel]")) dlg.close();
      if (e.target.closest("[data-copy]")) copyLink(`${location.origin}/rooms/${room.id}?invite=${room.code}`, "Invite link");
    });
    $("form", dlg).addEventListener("submit", async (e) => {
      e.preventDefault();
      const handles = checkedHandles(dlg);
      if (!handles.length) return dlg.close();
      try {
        await api.post(`/rooms/${room.id}/invite`, { handles });
        toast(`Invited ${plural(handles.length, "friend")}`);
        dlg.close();
        onDone();
      } catch (err) {
        toastError(err);
      }
    });
    dlg.addEventListener("close", () => dlg.remove());
    document.body.append(dlg);
    dlg.showModal();
  }).catch(toastError);
}

export default async function render(main, { params, query = {} }) {
  // listeners hang off a fresh root, so they go away with it when the next view renders
  { const root = document.createElement("div"); root.className = "view-root"; main.replaceChildren(root); main = root; }
  const id = Number(params.id);
  let data;
  let chatCleanup = null;
  const offs = [];

  const skeleton = () => mount(main, html`
    <div class="room-page">
      <div class="room-layout container">
        <div class="room-chat-col"><div class="skeleton" style="height:3.5rem"></div><div class="skeleton" style="flex:1;margin-top:1rem"></div></div>
        <aside class="room-side"><div class="skeleton" style="height:18rem"></div></aside>
      </div>
    </div>`);

  const sidePanel = (room) => {
    const m = room.movie;
    return html`
      ${m ? html`
        <div class="room-movie panel">
          <a class="room-movie-art" href="/title/${m.id}">${art(m, { hi: true })}</a>
          <div class="room-movie-text">
            <h2><a href="/title/${m.id}">${m.title}</a></h2>
            <p class="meta-line">${m.year ? html`<span>${m.year}</span>` : ""}${m.rating ? html`<span class="rating">${icon("star")}${m.rating.toFixed(1)}</span>` : ""}${m.genres?.[0] ? html`<span>${m.genres.slice(0, 2).join(", ")}</span>` : ""}</p>
            <div class="room-movie-actions">
              <button class="btn btn-accent btn-small" type="button" data-trailer>${icon("play")}Trailer</button>
              <a class="btn btn-ghost btn-small" href="/title/${m.id}">${icon("info")}Details</a>
            </div>
          </div>
        </div>` : ""}
      <div class="room-members panel">
        <h2 class="side-title">${plural(room.members.length, "member")}<span class="muted online-count">${room.members.filter((u) => u.online).length ? ` · ${room.members.filter((u) => u.online).length} online` : ""}</span></h2>
        ${memberList(room.members, room.ownerId)}
        <div class="side-actions">
          <button class="btn btn-ghost btn-small" type="button" data-invite>${icon("userPlus")}Invite</button>
          <button class="btn btn-ghost btn-small" type="button" data-copy>${icon("link")}Copy invite link</button>
          <button class="btn btn-ghost btn-small side-leave" type="button" data-leave>${icon("logout")}Leave room</button>
        </div>
      </div>`;
  };

  const headStrip = (room) => html`
    <a class="icon-btn icon-btn-small" href="/rooms" aria-label="All rooms">${icon("left")}</a>
    <div class="room-head-text">
      <h1>${room.title}</h1>
      <p class="muted">${room.movie ? html`${room.movie.title} · ` : ""}${plural(room.members.length, "member")}</p>
    </div>
    ${avatarStack(room.members, { max: 4 })}
    <button class="icon-btn icon-btn-small room-info-toggle" type="button" aria-expanded="false" aria-controls="room-side" aria-label="Room info">${icon("info")}</button>`;

  const paintMeta = () => {
    const room = data.room;
    const head = $(".room-head", main);
    const side = $(".room-side", main);
    if (head) mount(head, headStrip(room));
    if (side) mount(side, sidePanel(room));
  };

  const load = async () => {
    try {
      data = await api.get(`/rooms/${id}`);
      return "ok";
    } catch (err) {
      if (err.status === 403 && err.data?.joinable) {
        mount(main, joinCard({ kind: "room", data: err.data, code: query.invite, onJoin: null }));
        bindJoin(main, { path: `/rooms/${id}`, code: query.invite, onJoined: () => start() });
        return "join";
      }
      mount(main, html`<div class="container error-state"><div class="empty">${icon("chat")}<h3>${err.status === 404 ? "This room doesn't exist" : "Couldn't open this room"}</h3><p>${err.status === 404 ? "It may have been deleted, or the link is wrong." : err.message}</p><a class="btn btn-ghost" href="/rooms">${icon("left")}All rooms</a></div></div>`);
      return "error";
    }
  };

  async function start() {
    chatCleanup?.();
    chatCleanup = null;
    skeleton();
    if ((await load()) !== "ok") return;
    const room = data.room;
    mount(main, html`
      <div class="room-page">
        <div class="room-layout container">
          <section class="room-chat-col" aria-label="${room.title} chat">
            <header class="room-head"></header>
            <div class="room-chat"></div>
          </section>
          <aside class="room-side" id="room-side" aria-label="Room details"></aside>
        </div>
      </div>`);
    paintMeta();
    chatCleanup = mountChat($(".room-chat", main), {
      thread: `room:${id}`,
      postPath: `/rooms/${id}/messages`,
      messages: data.messages,
      me: state.me,
      placeholder: room.movie ? `Talk about ${room.movie.title}…` : "Say something…",
    });
  }

  main.addEventListener("click", async (e) => {
    if (!data?.room) return;
    const room = data.room;
    if (e.target.closest(".room-info-toggle")) {
      const t = e.target.closest(".room-info-toggle");
      const open = t.getAttribute("aria-expanded") !== "true";
      t.setAttribute("aria-expanded", String(open));
      $(".room-page", main).classList.toggle("side-open", open);
      return;
    }
    if (e.target.closest("[data-copy]")) return copyLink(`${location.origin}/rooms/${room.id}?invite=${room.code}`, "Invite link");
    if (e.target.closest("[data-invite]")) return openInvite(room, refreshMeta);
    const trailerBtn = e.target.closest("[data-trailer]");
    if (trailerBtn && room.movie) {
      trailerBtn.disabled = true;
      try {
        const d = await api.get(`/movies/${room.movie.id}`);
        if (d.trailer) openTrailer(d.trailer, d.title);
        else toast("No trailer found for this one");
      } catch (err) {
        toastError(err);
      } finally {
        trailerBtn.disabled = false;
      }
      return;
    }
    const leave = e.target.closest("[data-leave]");
    if (leave) {
      if (!confirm(`Leave “${room.title}”?`)) return;
      leave.disabled = true;
      try {
        await api.post(`/rooms/${room.id}/leave`);
        toast("You left the room");
        navigate("/rooms");
      } catch (err) {
        toastError(err);
        leave.disabled = false;
      }
    }
  });

  async function refreshMeta() {
    if (!main.isConnected) return;
    try {
      const fresh = await api.get(`/rooms/${id}`);
      data.room = fresh.room;
      paintMeta();
    } catch {}
  }

  offs.push(
    on("room", (d) => {
      if (Number(d?.id) === id && data?.room) refreshMeta();
    }),
    on("presence", ({ id: userId, online }) => {
      const u = data?.room?.members.find((m) => m.id === userId);
      if (!u) return;
      u.online = online;
      for (const node of $$(`.room-members [data-user-id="${userId}"] .avatar`, main)) node.classList.toggle("is-online", online);
      const count = data.room.members.filter((m) => m.online).length;
      const label = $(".room-members .online-count", main);
      if (label) label.textContent = count ? ` · ${count} online` : "";
    }),
  );

  await start();

  return () => {
    chatCleanup?.();
    offs.forEach((off) => off());
  };
}
