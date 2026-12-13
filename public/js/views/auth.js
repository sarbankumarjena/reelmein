import { html, mount, $, $$ } from "../lib/dom.js";
import { icon } from "../lib/icons.js";
import { api } from "../lib/api.js";
import { loadMe, loadMyList } from "../lib/store.js";
import * as live from "../lib/live.js";
import { navigate } from "../lib/router.js";
import { avatar } from "../components/avatar.js";

function posterWall(home) {
  const seen = new Set();
  const posters = [...home.rows.trending, ...home.rows.popular, ...home.rows.topRated, ...home.rows.india, ...home.rows.nowPlaying]
    .filter((m) => m.poster && !seen.has(m.id) && seen.add(m.id))
    .map((m) => m.poster);
  if (posters.length < 8) return "";
  const cols = 6;
  const columns = Array.from({ length: cols }, (_, c) => posters.filter((_, i) => i % cols === c));
  return html`
    <div class="wall" aria-hidden="true">
      ${columns.map((col, c) => html`
        <div class="wall-col${c % 2 ? " is-down" : ""}" style="--dur:${60 + c * 9}s">
          ${[...col, ...col].map((src) => html`<img src="${src}" alt="" loading="lazy" referrerpolicy="no-referrer">`)}
        </div>`)}
    </div>`;
}

export default async function render(main, { query }) {
  const signup = location.pathname === "/signup";
  const next = query.next && query.next.startsWith("/") && !query.next.startsWith("//") ? query.next : "/";
  const keep = next !== "/" ? `?next=${encodeURIComponent(next)}` : "";

  mount(main, html`
    <section class="auth">
      <div class="auth-bg" data-wall></div>
      <div class="auth-card">
        <p class="eyebrow">${signup ? "Join the circle" : "Welcome back"}</p>
        <h1>${signup ? html`Movie night starts <em>here.</em>` : html`Pick up where you <em>left off.</em>`}</h1>
        <div class="tabs auth-tabs" role="tablist">
          <a class="tab" href="/login${keep}" role="tab" aria-selected="${!signup}">Sign in</a>
          <a class="tab" href="/signup${keep}" role="tab" aria-selected="${signup}">Create account</a>
        </div>
        <form class="auth-form" novalidate>
          ${signup ? html`
            <div class="field">
              <label for="a-name">Your name</label>
              <input class="input" id="a-name" name="name" autocomplete="name" maxlength="40" required>
            </div>` : ""}
          <div class="field">
            <label for="a-handle">Username</label>
            <input class="input" id="a-handle" name="handle" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="21" required placeholder="${signup ? "letters, numbers, _" : ""}">
          </div>
          <div class="field">
            <label for="a-pass">Password</label>
            <input class="input" id="a-pass" name="password" type="password" autocomplete="${signup ? "new-password" : "current-password"}" minlength="6" required>
          </div>
          <p class="field-error" role="alert" data-error hidden></p>
          <button class="btn btn-accent btn-block" type="submit">${signup ? "Create account" : "Sign in"} ${icon("right")}</button>
        </form>
        <div class="auth-demo" data-demo hidden>
          <p class="tag">Or jump in as a demo friend</p>
          <div class="auth-demo-list" data-demo-list></div>
        </div>
      </div>
    </section>`);

  const form = $(".auth-form", main);
  const error = $("[data-error]", main);
  const showError = (msg) => {
    error.textContent = msg;
    error.hidden = !msg;
  };

  async function finish() {
    await loadMe();
    await loadMyList().catch(() => {});
    live.connect();
    navigate(next, { replace: true });
  }

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    showError("");
    const btn = $("button[type=submit]", form);
    btn.disabled = true;
    try {
      await api.post(signup ? "/auth/signup" : "/auth/login", data);
      await finish();
    } catch (err) {
      showError(err.message);
      btn.disabled = false;
    }
  });

  api.get("/demo").then(({ users, password }) => {
    if (!users.length) return;
    $("[data-demo]", main).hidden = false;
    mount($("[data-demo-list]", main), html`${users.map((u) => html`
      <button class="demo-user" type="button" data-handle="${u.handle}" title="Sign in as ${u.name}">
        ${avatar(u, { size: "m" })}<span>${u.name.split(" ")[0]}</span>
      </button>`)}`);
    $("[data-demo-list]", main).addEventListener("click", async (e) => {
      const b = e.target.closest("[data-handle]");
      if (!b) return;
      $$(".demo-user", main).forEach((x) => (x.disabled = true));
      try {
        await api.post("/auth/login", { handle: b.dataset.handle, password });
        await finish();
      } catch (err) {
        showError(err.message);
        $$(".demo-user", main).forEach((x) => (x.disabled = false));
      }
    });
  }).catch(() => {});

  api.get("/home").then((home) => mount($("[data-wall]", main), posterWall(home))).catch(() => {});
  $(signup ? "#a-name" : "#a-handle", main)?.focus({ preventScroll: true });
}
