import { html, el, $, $$, prefersReducedMotion } from "../lib/dom.js";
import { api } from "../lib/api.js";
import { state } from "../lib/store.js";
import { icon } from "../lib/icons.js";

const STEPS = [
  { sel: ['[data-tour="hero-tabs"]'], title: "Trending and popular", text: "Flip between what's trending today and what's popular, and play a trailer right here." },
  { sel: ['[data-tour="quick-add"]', ".card-add"], title: "Save in one tap", text: "Tap + to add a movie to your list. Tap it again to set a status and a score." },
  { sel: ['[data-tour="friends-row"]'], title: "Your circle", text: "See what your friends are watching and how they rated it." },
  { sel: ['[data-tour="list"]'], title: "My List", text: "Watching, completed, plan to watch, with your scores. Share it with one link." },
  { sel: ['[data-tour="picks"]'], title: "Picks", text: "Can't agree? Start a pick. Everyone adds movies and votes; the top picks win." },
  { sel: ['[data-tour="rooms"]'], title: "Rooms", text: "Talk through a movie with friends. Spoilers stay blurred until tapped." },
  { sel: ['[data-tour="friends"]'], title: "Friends", text: "Add friends, compare tastes and find what you both want to watch." },
  { sel: ['[data-tour="search"]'], title: "Search", text: "Find any movie, any time." },
];

const PAD = 8;
let active = null;

function visible(node) {
  if (!node || !node.getClientRects().length) return false;
  const r = node.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  for (let n = node; n && n !== document.body; n = n.parentElement) {
    const s = getComputedStyle(n);
    if (s.visibility === "hidden" || s.display === "none" || Number(s.opacity) === 0) return false;
    if (n.hasAttribute("inert")) return false;
  }
  return true;
}

const findTarget = (sels) => {
  for (const sel of sels) {
    const hit = $$(sel).find(visible);
    if (hit) return hit;
  }
  return null;
};

function isFixed(node) {
  for (let n = node; n && n !== document.body; n = n.parentElement) {
    const p = getComputedStyle(n).position;
    if (p === "fixed" || p === "sticky") return true;
  }
  return false;
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function bringIntoView(node) {
  if (isFixed(node)) return;
  const r = node.getBoundingClientRect();
  const margin = 90;
  if (r.top >= margin && r.bottom <= innerHeight - 200) return;
  const smooth = !prefersReducedMotion();
  const top = scrollY + r.top - Math.max(margin, (innerHeight - Math.min(r.height, innerHeight * 0.5)) / 2 - 80);
  window.scrollTo({ top: Math.max(0, top), behavior: smooth ? "smooth" : "auto" });
  if (smooth) {
    await Promise.race([new Promise((res) => addEventListener("scrollend", res, { once: true })), wait(700)]);
  }
}

export function startTour({ force = false } = {}) {
  if (active) return;
  if (!force && (!state.me || state.me.toured)) return;

  const steps = STEPS.filter((s) => findTarget(s.sel));
  const total = steps.length;
  const first = state.me?.name?.trim().split(/\s+/)[0] ?? "there";
  const returnFocus = document.activeElement;
  let i = -1; // -1 = welcome card

  const layer = el(html`<div class="tour-layer" aria-hidden="true"></div>`);
  const spot = el(html`<div class="tour-spot is-center" aria-hidden="true"></div>`);
  const pop = el(html`<div class="tour-pop" role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-text"></div>`);
  document.body.append(layer, spot, pop);
  document.documentElement.classList.add("is-touring");
  document.dispatchEvent(new CustomEvent("tour:start"));

  let target = null;

  const place = () => {
    if (!active) return;
    if (!target) {
      spot.classList.add("is-center");
      spot.style.cssText = "";
      pop.classList.add("is-welcome");
      pop.style.top = "";
      pop.style.left = "";
      return;
    }
    const r = target.getBoundingClientRect();
    const radius = parseFloat(getComputedStyle(target).borderRadius) || 12;
    spot.classList.remove("is-center");
    spot.style.top = `${r.top - PAD}px`;
    spot.style.left = `${r.left - PAD}px`;
    spot.style.width = `${r.width + PAD * 2}px`;
    spot.style.height = `${r.height + PAD * 2}px`;
    spot.style.borderRadius = `${Math.min(radius + PAD, 28)}px`;

    pop.classList.remove("is-welcome");
    const pw = pop.offsetWidth;
    const ph = pop.offsetHeight;
    const gap = 16;
    let top = r.bottom + PAD + gap;
    if (top + ph > innerHeight - 12) top = r.top - PAD - gap - ph;
    if (top < 12) top = Math.min(innerHeight - ph - 12, Math.max(12, r.bottom + PAD + gap));
    const left = Math.min(innerWidth - pw - 12, Math.max(12, r.left + r.width / 2 - pw / 2));
    pop.style.top = `${top}px`;
    pop.style.left = `${left}px`;
  };

  const paint = () => {
    if (i < 0) {
      pop.innerHTML = String(html`
        <p class="eyebrow"><span>Quick tour</span>30 seconds</p>
        <h2 id="tour-title" class="tour-welcome-title">Welcome to ReelMeIn, ${first}.</h2>
        <p id="tour-text">Here's where everything lives. You can skip this and come back to it later.</p>
        <div class="tour-actions">
          <button class="btn btn-ghost btn-small" type="button" data-skip>Skip</button>
          <button class="btn btn-accent btn-small" type="button" data-next>${total ? html`Start tour${icon("right")}` : "Let's go"}</button>
        </div>`);
    } else {
      const s = steps[i];
      const last = i === total - 1;
      pop.innerHTML = String(html`
        <div class="tour-top">
          <p class="tour-count mono">${i + 1} / ${total}</p>
          <button class="tour-skip" type="button" data-skip>Skip tour</button>
        </div>
        <h2 id="tour-title">${s.title}</h2>
        <p id="tour-text">${s.text}</p>
        <div class="tour-actions">
          <div class="tour-dots" aria-hidden="true">${steps.map((_, k) => html`<span class="${k === i ? "is-on" : k < i ? "is-done" : ""}"></span>`)}</div>
          ${i > 0 ? html`<button class="btn btn-ghost btn-small" type="button" data-back>Back</button>` : ""}
          <button class="btn btn-accent btn-small" type="button" data-next>${last ? "Let's go" : "Next"}</button>
        </div>`);
    }
    $("[data-next]", pop)?.focus({ preventScroll: true });
  };

  const go = async (n) => {
    if (n >= total) return finish();
    if (n < -1) return;
    const dir = n >= i ? 1 : -1;
    if (n >= 0) {
      const t = findTarget(steps[n].sel);
      if (!t) return go(n + dir);
      i = n;
      target = t;
      await bringIntoView(target);
      if (!active) return;
    } else {
      i = -1;
      target = null;
    }
    paint();
    place();
  };

  const finish = () => {
    if (!active) return;
    active = null;
    layer.remove();
    spot.remove();
    pop.remove();
    document.documentElement.classList.remove("is-touring");
    removeEventListener("resize", onMove);
    removeEventListener("scroll", onMove, true);
    document.removeEventListener("keydown", onKey, true);
    document.dispatchEvent(new CustomEvent("tour:end"));
    if (state.me) {
      state.me.toured = 1;
      api.patch("/me", { toured: 1 }).catch(() => {});
    }
    if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
  };

  let raf = 0;
  const onMove = () => {
    if (!raf) raf = requestAnimationFrame(() => ((raf = 0), place()));
  };

  const onKey = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      return finish();
    }
    if (e.key === "ArrowRight") {
      e.preventDefault();
      return go(i + 1);
    }
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      return go(i - 1);
    }
    if (e.key === "Tab") {
      const items = $$("button", pop);
      if (!items.length) return;
      const at = items.indexOf(document.activeElement);
      const next = e.shiftKey ? (at <= 0 ? items.length - 1 : at - 1) : (at + 1) % items.length;
      items[next].focus();
      e.preventDefault();
    }
  };

  pop.addEventListener("click", (e) => {
    if (e.target.closest("[data-skip]")) return finish();
    if (e.target.closest("[data-next]")) return go(i + 1);
    if (e.target.closest("[data-back]")) return go(i - 1);
  });

  addEventListener("resize", onMove);
  addEventListener("scroll", onMove, true);
  document.addEventListener("keydown", onKey, true);

  active = { finish };
  go(-1);
}

export const stopTour = () => active?.finish();
