import { html, $ } from "../lib/dom.js";
import { api } from "../lib/api.js";
import { on } from "../lib/live.js";
import { icon } from "../lib/icons.js";
import { clock } from "../lib/format.js";
import { avatar } from "./avatar.js";
import { toastError } from "./toast.js";

const GROUP_GAP = 6 * 60_000;
let uid = 0;

function dayLabel(ms) {
  const d = new Date(ms);
  const today = new Date();
  const start = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((start(today) - start(d)) / 864e5);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
}

const dayKey = (ms) => new Date(ms).toDateString();

// Group chat for rooms and picks. Returns a cleanup function.
export function mountChat(root, { thread, postPath, messages = [], me, placeholder = "Say something…", emptyText = "No messages yet. Start the conversation." }) {
  const id = `chat-${++uid}`;
  const seen = new Set();
  let last = null; // { userId, at, day }
  let spoiler = false;
  let sending = false;

  root.classList.add("chat");
  root.innerHTML = String(html`
    <div class="chat-scroll" tabindex="0" aria-label="Messages">
      <p class="chat-empty">${icon("chat")}<span>${emptyText}</span></p>
      <ol class="chat-log" role="log" aria-live="polite" aria-relevant="additions" aria-label="Messages"></ol>
    </div>
    <button class="chat-new" type="button" hidden>${icon("down")}New messages</button>
    <form class="chat-composer" autocomplete="off">
      <button type="button" class="icon-btn icon-btn-small chat-spoiler-toggle" aria-pressed="false" title="Mark as spoiler" aria-label="Mark as spoiler">${icon("eyeOff")}</button>
      <label class="visually-hidden" for="${id}-input">Message</label>
      <textarea id="${id}-input" class="chat-input" rows="1" maxlength="1000" placeholder="${placeholder}"></textarea>
      <button type="submit" class="icon-btn chat-send" aria-label="Send message" disabled>${icon("send")}</button>
    </form>`);

  const scroller = $(".chat-scroll", root);
  const log = $(".chat-log", root);
  const empty = $(".chat-empty", root);
  const newPill = $(".chat-new", root);
  const form = $(".chat-composer", root);
  const input = $(".chat-input", root);
  const sendBtn = $(".chat-send", root);
  const spoilerBtn = $(".chat-spoiler-toggle", root);

  const nearBottom = () => scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 140;
  const toBottom = (smooth = false) => scroller.scrollTo({ top: scroller.scrollHeight, behavior: smooth ? "smooth" : "auto" });

  function messageHtml(m) {
    const day = dayKey(m.createdAt);
    const cont = last && last.userId === m.user.id && m.createdAt - last.at < GROUP_GAP && last.day === day;
    const divider = !last || last.day !== day ? html`<li class="chat-day" role="presentation"><span>${dayLabel(m.createdAt)}</span></li>` : "";
    last = { userId: m.user.id, at: m.createdAt, day };
    const mine = me && m.user.id === me.id;
    return html`${divider}
      <li class="chat-msg${cont ? " is-cont" : ""}${mine ? " is-mine" : ""}" data-id="${m.id}">
        <span class="chat-avatar">${cont ? "" : avatar(m.user, { size: "s", link: true })}</span>
        <div class="chat-main">
          ${cont ? "" : html`<p class="chat-meta"><a href="/u/${m.user.handle}">${mine ? "You" : m.user.name}</a><time datetime="${new Date(m.createdAt).toISOString()}" title="${new Date(m.createdAt).toLocaleString()}">${clock(m.createdAt)}</time></p>`}
          <div class="chat-bubble${m.spoiler ? " is-spoiler" : ""}">
            ${m.spoiler ? html`<button class="chat-cover" type="button" aria-label="Spoiler hidden. Reveal message">${icon("eyeOff")}Spoiler · tap to reveal</button>` : ""}
            <p class="chat-text">${m.body}</p>
          </div>
        </div>
      </li>`;
  }

  function append(list, { scroll = "auto" } = {}) {
    const fresh = list.filter((m) => m && !seen.has(m.id));
    if (!fresh.length) return;
    const stick = scroll === "force" || nearBottom();
    for (const m of fresh) seen.add(m.id);
    log.insertAdjacentHTML("beforeend", fresh.map((m) => String(messageHtml(m))).join(""));
    empty.hidden = true;
    if (stick) {
      toBottom(scroll !== "initial");
      newPill.hidden = true;
    } else newPill.hidden = false;
  }

  empty.hidden = messages.length > 0;
  append(messages, { scroll: "force" });
  requestAnimationFrame(() => toBottom());

  const grow = () => {
    input.style.height = "auto";
    input.style.height = Math.min(input.scrollHeight, 160) + "px";
    sendBtn.disabled = !input.value.trim() || sending;
  };

  input.addEventListener("input", grow);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      form.requestSubmit();
    }
  });

  spoilerBtn.addEventListener("click", () => {
    spoiler = !spoiler;
    spoilerBtn.setAttribute("aria-pressed", String(spoiler));
    spoilerBtn.classList.toggle("is-on", spoiler);
    form.classList.toggle("is-spoiler", spoiler);
    input.placeholder = spoiler ? "Spoiler: friends tap to reveal it" : placeholder;
    input.focus();
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const body = input.value.trim();
    if (!body || sending) return;
    sending = true;
    sendBtn.disabled = true;
    try {
      const { message } = await api.post(postPath, { body, spoiler });
      input.value = "";
      if (spoiler) spoilerBtn.click();
      grow();
      append([message], { scroll: "force" });
    } catch (err) {
      toastError(err);
    } finally {
      sending = false;
      sendBtn.disabled = !input.value.trim();
      input.focus();
    }
  });

  log.addEventListener("click", (e) => {
    const cover = e.target.closest(".chat-cover");
    if (!cover) return;
    cover.closest(".chat-bubble").classList.add("is-revealed");
    cover.remove();
  });

  scroller.addEventListener("scroll", () => {
    if (nearBottom()) newPill.hidden = true;
  }, { passive: true });
  newPill.addEventListener("click", () => {
    toBottom(true);
    newPill.hidden = true;
  });

  const off = on("thread", (data) => {
    if (data?.thread === thread && data.message) append([data.message]);
  });

  return () => off();
}
