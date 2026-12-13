import { $, $$, html, mount, debounce, prefersReducedMotion } from "./lib/dom.js";
import { icon } from "./lib/icons.js";
import { api } from "./lib/api.js";
import { state, loadMe, loadMyList, setMe } from "./lib/store.js";
import * as live from "./lib/live.js";
import { navigate } from "./lib/router.js";
import { avatar } from "./components/avatar.js";
import { initCards } from "./components/card.js";
import { toast, toastError } from "./components/toast.js";
import { ago } from "./lib/format.js";

const ROUTES = [
  ["/", "home", () => import("./views/home.js")],
  ["/browse", "browse", () => import("./views/browse.js")],
  ["/search", "search", () => import("./views/search.js")],
  ["/title/:id", "title", () => import("./views/title.js")],
  ["/login", "auth", () => import("./views/auth.js")],
  ["/signup", "auth", () => import("./views/auth.js")],
  ["/list", "list", () => import("./views/list.js"), true],
  ["/u/:handle", "profile", () => import("./views/profile.js"), true],
  ["/friends", "friends", () => import("./views/friends.js"), true],
  ["/rooms", "rooms", () => import("./views/rooms.js"), true],
  ["/rooms/:id", "room", () => import("./views/room.js"), true],
  ["/picks", "picks", () => import("./views/picks.js"), true],
  ["/picks/:id", "pick", () => import("./views/pick.js"), true],
].map(([pattern, name, load, auth = false]) => {
  const keys = [];
  const re = new RegExp("^" + pattern.replace(/:(\w+)/g, (_, k) => (keys.push(k), "([^/]+)")) + "/?$");
  return { re, keys, name, load, auth };
});

const main = $("#main");
let cleanup = null;
let renderToken = 0;

function match(pathname) {
  for (const r of ROUTES) {
    const m = r.re.exec(pathname);
    if (m) return { route: r, params: Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])])) };
  }
  return null;
}

function notFound() {
  mount(main, html`
    <div class="error-state">
      <p class="eyebrow">404</p>
      <h1>This reel is missing.</h1>
      <p class="muted">The page you're after isn't here.</p>
      <a class="btn btn-accent" href="/">Back home ${icon("right")}</a>
    </div>`);
}

async function render() {
  const token = ++renderToken;
  const url = new URL(location.href);
  const found = match(url.pathname);

  if (found?.route.auth && !state.me) {
    navigate(`/login?next=${encodeURIComponent(url.pathname + url.search)}`, { replace: true });
    return;
  }
  if (found?.route.name === "auth" && state.me) {
    navigate(url.searchParams.get("next") || "/", { replace: true });
    return;
  }

  try {
    cleanup?.();
  } catch (err) {
    console.error(err);
  }
  cleanup = null;
  closePopovers();

  const page = found?.route.name ?? "notfound";
  document.body.dataset.page = page;
  for (const a of $$("[data-nav]")) {
    const on = a.dataset.nav === page || (a.dataset.nav === "picks" && page === "pick") || (a.dataset.nav === "rooms" && page === "room") || (a.dataset.nav === "browse" && page === "search");
    if (on) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  syncHeader();

  if (!found) return notFound();
  try {
    const view = await found.route.load();
    if (token !== renderToken) return;
    main.replaceChildren();
    const out = await view.default(main, { params: found.params, query: Object.fromEntries(url.searchParams) });
    if (token !== renderToken) {
      if (typeof out === "function") out();
      return;
    }
    cleanup = typeof out === "function" ? out : null;
  } catch (err) {
    console.error(err);
    if (token !== renderToken) return;
    mount(main, html`
      <div class="error-state">
        <p class="eyebrow">Something broke</p>
        <h1>${err.status === 404 ? "Not found." : "That didn't load."}</h1>
        <p class="muted">${err.message}</p>
        <a class="btn btn-ghost" href="${location.pathname}">Try again</a>
      </div>`);
  }
}

// ---------- navigation ----------

const scrollPositions = new Map();

function go(url, { replace = false, scroll = true } = {}) {
  const next = new URL(url, location.href);
  if (next.origin !== location.origin) return (location.href = url);
  scrollPositions.set(history.state?.key, scrollY);
  const key = Math.random().toString(36).slice(2);
  const samePage = next.pathname === location.pathname;
  if (replace) history.replaceState({ key }, "", next);
  else history.pushState({ key }, "", next);
  transition(() => render().then(() => {
    if (next.hash) document.getElementById(next.hash.slice(1))?.scrollIntoView();
    else if (scroll && !(replace && samePage)) window.scrollTo({ top: 0, behavior: "instant" });
  }));
}

function transition(fn) {
  if (!document.startViewTransition || prefersReducedMotion()) return fn();
  // capture the new page once it's painted, or after a short wait if data is slow
  document.startViewTransition(() => Promise.race([fn(), new Promise((r) => setTimeout(r, 280))]));
}

window.addEventListener("app:navigate", (e) => go(e.detail.url, { replace: e.detail.replace }));

window.addEventListener("popstate", () => {
  const y = scrollPositions.get(history.state?.key);
  transition(() => render().then(() => y != null && requestAnimationFrame(() => window.scrollTo({ top: y, behavior: "instant" }))));
});

document.addEventListener("click", (e) => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = e.target.closest("a[href]");
  if (!a || a.target || a.hasAttribute("download") || a.dataset.external != null) return;
  const url = new URL(a.href, location.href);
  if (url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  e.preventDefault();
  if (url.pathname === location.pathname && url.search === location.search && url.hash) {
    document.getElementById(url.hash.slice(1))?.scrollIntoView({ behavior: "smooth" });
    return;
  }
  go(url.pathname + url.search + url.hash);
});

// ---------- header ----------

const header = $("[data-header]");

function syncHeader() {
  const overHero = ["home", "title", "profile"].includes(document.body.dataset.page);
  header.classList.toggle("is-solid", !overHero || scrollY > 40);
}
window.addEventListener("scroll", syncHeader, { passive: true });

function paintIcons(root = document) {
  for (const span of $$("[data-icon]", root)) {
    span.outerHTML = String(icon(span.dataset.icon));
  }
}

function paintAccount() {
  const me = state.me;
  $("[data-signed-in]").hidden = !me;
  $("[data-signed-out]").hidden = Boolean(me);
  document.body.classList.toggle("is-signed-in", Boolean(me));
  if (me) {
    mount($("[data-user-toggle]"), avatar(me, { size: "s" }));
    paintBadges();
  }
}

function paintBadges() {
  const unread = $("[data-unread]");
  unread.hidden = !state.unread;
  unread.textContent = state.unread > 9 ? "9+" : state.unread || "";
  const req = $("[data-requests]");
  req.hidden = !state.requests;
  req.textContent = state.requests || "";
}

// ---------- popovers ----------

function closePopovers(except) {
  for (const pop of $$(".popover")) {
    if (pop === except) continue;
    pop.hidden = true;
  }
  for (const b of $$("[data-notif-toggle], [data-user-toggle]")) {
    if (except && b.parentElement.contains(except)) continue;
    b.setAttribute("aria-expanded", "false");
  }
}

function togglePopover(btn, pop, onOpen) {
  const open = pop.hidden;
  closePopovers(open ? pop : null);
  pop.hidden = !open;
  btn.setAttribute("aria-expanded", String(open));
  if (open) onOpen?.();
}

document.addEventListener("click", (e) => {
  if (!e.target.closest(".menu-wrap")) closePopovers();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closePopovers();
});

function userMenu() {
  const me = state.me;
  mount($("[data-user-pop]"), html`
    <div class="user-pop-head">
      ${avatar(me, { size: "l" })}
      <div><strong>${me.name}</strong><span class="muted">@${me.handle}</span></div>
    </div>
    <a class="pop-link" href="/u/${me.handle}">${icon("users")}Your profile</a>
    <a class="pop-link" href="/list">${icon("list")}My List</a>
    <a class="pop-link" href="/friends">${icon("userPlus")}Friends</a>
    <button class="pop-link" type="button" data-tour-again>${icon("sparkle")}Take the tour</button>
    <button class="pop-link" type="button" data-logout>${icon("logout")}Sign out</button>`);
}

$("[data-user-toggle]").addEventListener("click", (e) => {
  e.stopPropagation();
  userMenu();
  togglePopover(e.currentTarget, $("[data-user-pop]"));
});

$("[data-user-pop]").addEventListener("click", async (e) => {
  if (e.target.closest("[data-logout]")) {
    await api.post("/auth/logout").catch(() => {});
    live.disconnect();
    setMe(null);
    state.myList.clear();
    paintAccount();
    closePopovers();
    go("/");
    toast("Signed out. See you at the movies.");
  }
  if (e.target.closest("[data-tour-again]")) {
    closePopovers();
    if (location.pathname !== "/") go("/");
    setTimeout(() => import("./components/tutorial.js").then((m) => m.startTour({ force: true })), location.pathname === "/" ? 50 : 1200);
  }
});

function notifText(n) {
  const d = n.data;
  switch (n.kind) {
    case "friend_request":
      return { href: `/u/${d.from.handle}`, who: d.from, text: html`<strong>${d.from.name}</strong> wants to be friends` };
    case "friend_accept":
      return { href: `/u/${d.from.handle}`, who: d.from, text: html`<strong>${d.from.name}</strong> is now your friend` };
    case "room_invite":
      return { href: `/rooms/${d.roomId}`, who: d.from, text: html`<strong>${d.from.name}</strong> added you to <strong>${d.title}</strong>` };
    case "pick_invite":
      return { href: `/picks/${d.pickId}`, who: d.from, text: html`<strong>${d.from.name}</strong> wants your vote in <strong>${d.title}</strong>` };
    case "pick_closed":
      return { href: `/picks/${d.pickId}`, who: null, text: d.winner ? html`<strong>${d.title}</strong> is decided: ${d.winner.title} won` : html`Voting closed in <strong>${d.title}</strong>` };
    default:
      return { href: "/", who: null, text: "Something happened" };
  }
}

async function openNotifications() {
  const pop = $("[data-notif-pop]");
  mount(pop, html`<div class="notif-loading"><span class="spinner"></span></div>`);
  try {
    const { items } = await api.get("/notifications");
    mount(pop, html`
      <div class="notif-head"><strong>Notifications</strong></div>
      ${items.length ? html`<ul class="notif-list" role="list">${items.map((n) => {
        const t = notifText(n);
        return html`
          <li class="notif${n.read ? "" : " is-unread"}">
            <a href="${t.href}">
              ${t.who ? avatar(t.who, { size: "s" }) : html`<span class="notif-icon">${icon(n.kind === "pick_closed" ? "crown" : "bell")}</span>`}
              <span class="notif-text">${t.text}<span class="muted">${ago(n.createdAt)}</span></span>
            </a>
            ${n.kind === "friend_request" ? html`<div class="notif-actions"><button class="btn btn-accent btn-small" type="button" data-accept="${n.data.from.handle}">Accept</button></div>` : ""}
          </li>`;
      })}</ul>` : html`<p class="notif-empty muted">Nothing new. Invites, votes and friend requests show up here.</p>`}`);
    if (state.unread) {
      state.unread = 0;
      paintBadges();
      api.post("/notifications/read").catch(() => {});
    }
  } catch (err) {
    mount(pop, html`<p class="notif-empty">${err.message}</p>`);
  }
}

$("[data-notif-toggle]").addEventListener("click", (e) => {
  e.stopPropagation();
  togglePopover(e.currentTarget, $("[data-notif-pop]"), openNotifications);
});

$("[data-notif-pop]").addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-accept]");
  if (!btn) {
    if (e.target.closest("a")) closePopovers();
    return;
  }
  e.preventDefault();
  try {
    await api.post("/friends/accept", { handle: btn.dataset.accept });
    btn.replaceWith(Object.assign(document.createElement("span"), { className: "muted", textContent: "Friends ✓" }));
    state.requests = Math.max(0, state.requests - 1);
    paintBadges();
  } catch (err) {
    toastError(err);
  }
});

// ---------- search ----------

const searchForm = $("[data-search]");
const searchInput = $(".header-search-input");

$("[data-search-toggle]").addEventListener("click", () => {
  const open = !searchForm.classList.contains("is-open");
  searchForm.classList.toggle("is-open", open);
  if (open) searchInput.focus();
});

const liveSearch = debounce(() => {
  const q = searchInput.value.trim();
  if (!q) return;
  go(`/search?q=${encodeURIComponent(q)}`, { replace: location.pathname === "/search" });
}, 280);

searchInput.addEventListener("input", liveSearch);
searchInput.addEventListener("blur", () => {
  if (!searchInput.value.trim()) searchForm.classList.remove("is-open");
});
searchForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const q = searchInput.value.trim();
  if (q) go(`/search?q=${encodeURIComponent(q)}`, { replace: location.pathname === "/search" });
});
document.addEventListener("keydown", (e) => {
  if (e.key === "/" && !e.target.closest("input, textarea, [contenteditable]")) {
    e.preventDefault();
    searchForm.classList.add("is-open");
    searchInput.focus();
  }
});
export const setSearchValue = (q) => {
  searchInput.value = q;
  if (q) searchForm.classList.add("is-open");
};

// ---------- buttons: fill spreads from where the pointer enters ----------

document.addEventListener("pointerover", (e) => {
  const btn = e.target.closest(".btn");
  if (!btn || btn.contains(e.relatedTarget)) return;
  const r = btn.getBoundingClientRect();
  btn.style.setProperty("--x", `${e.clientX - r.left}px`);
  btn.style.setProperty("--y", `${e.clientY - r.top}px`);
});
document.addEventListener("pointerout", (e) => {
  const btn = e.target.closest(".btn");
  if (!btn || btn.contains(e.relatedTarget)) return;
  const r = btn.getBoundingClientRect();
  btn.style.setProperty("--x", `${e.clientX - r.left}px`);
  btn.style.setProperty("--y", `${e.clientY - r.top}px`);
});

// ---------- live events ----------

live.on("notify", (n) => {
  state.unread++;
  if (n.kind === "friend_request") state.requests++;
  paintBadges();
  const t = notifText(n);
  const div = document.createElement("div");
  div.innerHTML = String(t.text);
  toast(div.textContent, { action: { label: "Open", fn: () => go(t.href) } });
});
live.on("friends", () => loadMe().then(paintBadges).catch(() => {}));

// ---------- boot ----------

async function paintCredits() {
  try {
    const s = await api.get("/status");
    state.status = s;
    const built = s.catalog.builtAt ? new Date(s.catalog.builtAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : null;
    mount($("[data-credits]"), s.live
      ? html`Movie data and images from <a href="https://www.themoviedb.org" target="_blank" rel="noopener">TMDB</a>. This product uses the TMDB API but is not endorsed or certified by TMDB. Where-to-watch data by JustWatch. Ratings, critics and plots also from IMDb and Wikipedia.`
      : html`Offline catalogue${built ? ` built ${built}` : ""} from Wikipedia and Wikidata (CC BY-SA / CC0), IMDb ratings and posters, and YouTube trailers. Add a TMDB key for the full live library.`);
  } catch {
    // footer credits are optional
  }
}

document.addEventListener("me:change", paintAccount);

async function boot() {
  paintIcons();
  initCards();
  try {
    await loadMe();
  } catch {
    state.me = null;
  }
  paintAccount();
  if (state.me) {
    live.connect();
    await loadMyList().catch(() => {});
  }
  paintCredits();
  history.replaceState({ key: "start" }, "");
  await render();
}

// sign-in from the auth view
document.addEventListener("auth:signed-in", async () => {
  await loadMe();
  paintAccount();
  live.connect();
  await loadMyList().catch(() => {});
});

boot();
