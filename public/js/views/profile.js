import { html, el, $, $$, mount } from "../lib/dom.js";
import { api } from "../lib/api.js";
import { icon } from "../lib/icons.js";
import { on } from "../lib/live.js";
import { plural } from "../lib/format.js";
import { state, setMe } from "../lib/store.js";
import { navigate } from "../lib/router.js";
import { avatar } from "../components/avatar.js";
import { posterCard } from "../components/card.js";
import { toast, toastError } from "../components/toast.js";
import { shareLink } from "../components/new-room.js";
import { listStats, statsBlock, statusTabs, sortEntries, listGrid, listTable, viewToggle, sortSelect, SORTS } from "./list.js";

function relationActions(relation, user) {
  switch (relation) {
    case "self":
      return html`
        <button class="btn btn-ghost btn-small" type="button" data-act="edit">${icon("edit")}Edit profile</button>
        <button class="btn btn-ghost btn-small" type="button" data-act="share">${icon("share")}Share profile</button>`;
    case "friend":
      return html`
        <details class="menu">
          <summary class="btn btn-ghost btn-small">${icon("check")}Friends</summary>
          <div class="menu-pop">
            <button type="button" data-act="remove">${icon("x")}Remove friend</button>
          </div>
        </details>
        <a class="btn btn-ghost btn-small" href="/picks">${icon("vote")}Start a pick</a>`;
    case "incoming":
      return html`
        <button class="btn btn-accent btn-small" type="button" data-act="accept">${icon("check")}Accept request</button>
        <button class="btn btn-ghost btn-small" type="button" data-act="decline">Decline</button>`;
    case "outgoing":
      return html`<button class="btn btn-ghost btn-small" type="button" data-act="decline" title="Cancel request">${icon("clock")}Requested</button>`;
    default:
      return html`<button class="btn btn-accent btn-small" type="button" data-act="add">${icon("userPlus")}Add ${user.name.split(" ")[0]}</button>`;
  }
}

function matchRing(match) {
  if (!match || match.percent == null) return "";
  return html`
    <div class="match-ring" style="--p:${match.percent}" role="img" aria-label="${match.percent}% taste match">
      <div class="match-ring-inner">
        <strong>${match.percent}<span>%</span></strong>
        <span>match</span>
      </div>
    </div>
    <p class="match-note muted">Based on ${plural(match.shared, "movie")} you both have</p>`;
}

function scrollRow(title, items, id) {
  if (!items?.length) return "";
  return html`
    <section class="social-row" aria-labelledby="${id}">
      <h2 id="${id}" class="social-row-title">${title}</h2>
      <div class="row-scroll">${items.map((m) => posterCard(m))}</div>
    </section>`;
}

function openEditProfile(me) {
  return new Promise((resolve) => {
    let hue = me.hue ?? 20;
    const dlg = el(html`
      <dialog class="dialog social-dialog" aria-labelledby="ep-title">
        <form novalidate>
          <div class="dialog-head">
            <h2 id="ep-title">Edit profile</h2>
            <button class="icon-btn icon-btn-small" type="button" data-cancel aria-label="Close">${icon("x")}</button>
          </div>
          <div class="dialog-body">
            <div class="ep-preview">${avatar({ ...me, hue }, { size: "xl" })}</div>
            <div class="field">
              <label for="ep-hue">Avatar colour</label>
              <input class="hue-slider" id="ep-hue" type="range" min="0" max="359" value="${hue}">
            </div>
            <div class="field">
              <label for="ep-name">Name</label>
              <input class="input" id="ep-name" maxlength="40" value="${me.name}" required>
            </div>
            <div class="field">
              <label for="ep-bio">Bio</label>
              <textarea class="textarea" id="ep-bio" maxlength="160" rows="3" placeholder="Slow-burn thrillers, Ghibli, anything with a heist">${me.bio ?? ""}</textarea>
            </div>
            <p class="field-error" id="ep-error" hidden></p>
          </div>
          <div class="dialog-foot">
            <button class="btn btn-ghost" type="button" data-cancel>Cancel</button>
            <button class="btn btn-accent" type="submit">${icon("check")}Save</button>
          </div>
        </form>
      </dialog>`);
    const preview = $(".ep-preview", dlg);
    const nameInput = $("#ep-name", dlg);
    const repaint = () => mount(preview, avatar({ ...me, name: nameInput.value || me.name, hue }, { size: "xl" }));
    $("#ep-hue", dlg).addEventListener("input", (e) => {
      hue = Number(e.target.value);
      repaint();
    });
    nameInput.addEventListener("input", repaint);
    let result;
    dlg.addEventListener("click", (e) => {
      if (e.target === dlg || e.target.closest("[data-cancel]")) dlg.close();
    });
    $("form", dlg).addEventListener("submit", async (e) => {
      e.preventDefault();
      const name = nameInput.value.trim();
      const error = $("#ep-error", dlg);
      if (!name) {
        error.textContent = "Your name can't be empty.";
        error.hidden = false;
        return;
      }
      try {
        const { user } = await api.patch("/me", { name, bio: $("#ep-bio", dlg).value.trim(), hue });
        result = user;
        setMe(user);
        toast("Profile updated");
        dlg.close();
      } catch (err) {
        error.textContent = err.message;
        error.hidden = false;
      }
    });
    dlg.addEventListener("close", () => {
      dlg.remove();
      resolve(result);
    });
    document.body.append(dlg);
    dlg.showModal();
  });
}

export default async function render(main, { params }) {
  // listeners hang off a fresh root, so they go away with it when the next view renders
  { const root = document.createElement("div"); root.className = "view-root"; main.replaceChildren(root); main = root; }
  const handle = params.handle;
  let profile;
  let entries = [];
  let status = "all";
  let sort = "score";
  let view = "grid";

  mount(main, html`
    <div class="profile-page">
      <div class="profile-hero"><div class="container profile-hero-inner"><div class="skeleton" style="width:6rem;height:6rem;border-radius:50%"></div><div class="skeleton" style="width:16rem;height:2.5rem"></div></div></div>
      <div class="container"><div class="skeleton" style="height:9rem;margin-top:2rem"></div></div>
    </div>`);

  const load = async () => {
    const [p, l] = await Promise.all([api.get(`/users/${encodeURIComponent(handle)}`), api.get(`/list/${encodeURIComponent(handle)}`)]);
    profile = p;
    entries = l.entries;
  };

  try {
    await load();
  } catch (err) {
    mount(main, html`
      <div class="container error-state">
        <div class="empty">${icon("users")}<h3>${err.status === 404 ? "No one here by that name" : "Couldn't load this profile"}</h3><p>${err.status === 404 ? `There's no ReelMeIn user called @${handle}.` : err.message}</p><a class="btn btn-ghost" href="/friends">${icon("users")}Find friends</a></div>
      </div>`);
    return;
  }

  const paintList = () => {
    const slot = $(".profile-list-body", main);
    if (!slot) return;
    const stats = listStats(entries);
    $(".profile-list-tools", main).innerHTML = String(html`${statusTabs(stats, status, { label: "Filter their list" })}<div class="list-controls">${sortSelect(sort, "profile-sort")}${viewToggle(view)}</div>`);
    const shown = sortEntries(status === "all" ? entries : entries.filter((e) => e.status === status), sort);
    mount(slot, shown.length
      ? view === "table" ? listTable(shown, { readOnly: true }) : listGrid(shown, { theirs: true })
      : html`<div class="empty"><h3>Nothing here</h3></div>`);
  };

  const paint = () => {
    const { user, relation, match, banner } = profile;
    const self = relation === "self";
    const stats = listStats(entries);
    const first = user.name.split(" ")[0];
    mount(main, html`
      <div class="profile-page">
        <header class="profile-hero">
          ${banner?.backdrop ? html`<img class="profile-banner" src="${banner.backdrop}" alt="" referrerpolicy="no-referrer">` : ""}
          <div class="container profile-hero-inner">
            <div class="profile-id">
              <span class="profile-avatar" data-user-id="${user.id}">${avatar(user, { size: "xl" })}</span>
              <div>
                <p class="eyebrow">${self ? "Your profile" : relation === "friend" ? "Friend" : "Profile"}</p>
                <h1>${user.name}</h1>
                <p class="profile-handle mono">@${user.handle}${user.online ? html` <span class="online-word">· online</span>` : ""}</p>
                ${user.bio ? html`<p class="profile-bio">${user.bio}</p>` : ""}
                <div class="profile-actions">${relationActions(relation, user)}</div>
              </div>
            </div>
            ${!self ? html`<div class="profile-match">${matchRing(match)}</div>` : ""}
          </div>
        </header>
        <div class="container profile-body">
          ${statsBlock(stats)}
          ${!self && match ? scrollRow("You both want to watch", match.bothWant, "row-both") : ""}
          ${!self && match ? scrollRow(`${first} loved these, not on your list yet`, match.theyLoved, "row-loved") : ""}
          <section class="profile-list" aria-labelledby="profile-list-title">
            <div class="profile-list-head">
              <h2 id="profile-list-title" class="social-row-title">${self ? "Your list" : `${first}'s list`}</h2>
              ${self ? html`<a class="link-arrow" href="/list">Manage your list ${icon("right")}</a>` : ""}
            </div>
            ${entries.length
              ? html`<div class="profile-list-tools list-toolbar"></div><div class="profile-list-body"></div>`
              : html`<div class="empty">${icon("list")}<h3>${self ? "Your list is empty" : `${first} hasn't added any movies yet`}</h3></div>`}
          </section>
        </div>
      </div>`);
    paintList();
  };

  paint();

  const refresh = async () => {
    if (!main.isConnected) return;
    try {
      await load();
      paint();
    } catch {}
  };

  const act = async (action, btn) => {
    const h = profile.user.handle;
    btn.disabled = true;
    try {
      if (action === "add") {
        const { relation } = await api.post("/friends/request", { handle: h });
        toast(relation === "friend" ? `You and ${profile.user.name} are now friends` : "Friend request sent");
      } else if (action === "accept") {
        await api.post("/friends/accept", { handle: h });
        toast(`You and ${profile.user.name} are now friends`);
      } else if (action === "decline") {
        await api.post("/friends/decline", { handle: h });
      } else if (action === "remove") {
        if (!confirm(`Remove ${profile.user.name} from your friends?`)) return (btn.disabled = false);
        await api.del(`/friends/${encodeURIComponent(h)}`);
        toast("Friend removed");
      } else if (action === "edit") {
        btn.disabled = false;
        const user = await openEditProfile(state.me);
        if (user) {
          if (user.handle.toLowerCase() !== handle.toLowerCase()) return navigate(`/u/${user.handle}`, { replace: true });
          profile.user = { ...profile.user, ...user };
          paint();
        }
        return;
      } else if (action === "share") {
        btn.disabled = false;
        return shareLink(`${location.origin}/u/${h}`, { title: `${profile.user.name} on ReelMeIn`, label: "Profile link" });
      }
      await refresh();
    } catch (err) {
      toastError(err);
      btn.disabled = false;
    }
  };

  main.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-act]");
    if (btn) return act(btn.dataset.act, btn);
    const tab = e.target.closest("[data-tab]");
    if (tab) {
      status = tab.dataset.tab;
      paintList();
      $(`[data-tab="${status}"]`, main)?.focus();
      return;
    }
    const v = e.target.closest("[data-view]");
    if (v) {
      view = v.dataset.view;
      paintList();
    }
  });
  main.addEventListener("change", (e) => {
    if (e.target.matches("[data-sort]") && SORTS.some((s) => s.key === e.target.value)) {
      sort = e.target.value;
      paintList();
    }
  });

  // close the friends menu when clicking elsewhere
  const closeMenus = (e) => {
    for (const d of $$("details.menu[open]", main)) if (!d.contains(e.target)) d.open = false;
  };
  document.addEventListener("click", closeMenus);

  const offs = [
    on("presence", ({ id, online }) => {
      if (id !== profile.user.id) return;
      profile.user.online = online;
      $(".profile-avatar .avatar", main)?.classList.toggle("is-online", online);
    }),
    on("friends", refresh),
  ];

  return () => {
    offs.forEach((off) => off());
    document.removeEventListener("click", closeMenus);
  };
}

