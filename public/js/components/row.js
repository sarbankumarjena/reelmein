import { html, $$, prefersReducedMotion } from "../lib/dom.js";
import { icon } from "../lib/icons.js";
import { posterCard } from "./card.js";

let counter = 0;

// horizontal scroller with prev/next arrows (arrows are a mouse affordance; keyboard users tab through the cards)
export function scroller(content, { label = "items", cls = "" } = {}) {
  return html`
    <div class="row-viewport">
      <button class="row-arrow row-prev icon-btn" type="button" data-dir="-1" tabindex="-1" aria-hidden="true" title="Scroll back">${icon("left")}</button>
      <div class="row-track ${cls}" aria-label="${label}" role="group">${content}</div>
      <button class="row-arrow row-next icon-btn" type="button" data-dir="1" tabindex="-1" aria-hidden="true" title="Scroll forward">${icon("right")}</button>
    </div>`;
}

// kind: "poster" | "wide" | "top10"
export function row({ title, items, href = null, kind = "poster", id = null, eyebrow = null, linkLabel = "Explore all" }) {
  if (!items?.length) return "";
  const rid = id ?? `row-${++counter}`;
  const cards = items.map((m, i) => posterCard(m, { wide: kind === "wide", rank: kind === "top10" ? i + 1 : null }));
  return html`
    <section class="row row-${kind}" id="${rid}" aria-labelledby="${rid}-h">
      <header class="row-head">
        <div class="row-heading">
          ${eyebrow ? html`<p class="eyebrow">${eyebrow}</p>` : ""}
          <h2 class="row-title" id="${rid}-h">${title}</h2>
        </div>
        ${href ? html`<a class="link-arrow" href="${href}">${linkLabel}${icon("right")}</a>` : ""}
      </header>
      ${scroller(cards, { label: title })}
    </section>`;
}

export function rowSkeleton(kind = "poster", count = 8) {
  const wide = kind === "wide";
  return html`
    <div class="row row-skel" aria-hidden="true">
      <div class="row-head"><span class="skeleton skel-title"></span></div>
      <div class="row-track">
        ${Array.from({ length: count }, () => html`<div class="card${wide ? " card-wide" : ""}"><div class="card-media skeleton"></div></div>`)}
      </div>
    </div>`;
}

// wires arrows on every row viewport under root; returns a cleanup function
export function initRows(root = document) {
  const cleanups = [];
  for (const vp of $$(".row-viewport", root)) {
    if (vp.dataset.wired) continue;
    vp.dataset.wired = "1";
    const track = vp.querySelector(".row-track");
    const prev = vp.querySelector(".row-prev");
    const next = vp.querySelector(".row-next");
    if (!track || !prev || !next) continue;

    const update = () => {
      const max = track.scrollWidth - track.clientWidth - 2;
      prev.disabled = track.scrollLeft <= 2;
      next.disabled = track.scrollLeft >= max;
    };
    const onClick = (e) => {
      const b = e.target.closest(".row-arrow");
      if (!b || !vp.contains(b)) return;
      track.scrollBy({ left: Number(b.dataset.dir) * track.clientWidth * 0.9, behavior: prefersReducedMotion() ? "auto" : "smooth" });
    };
    vp.addEventListener("click", onClick);
    track.addEventListener("scroll", update, { passive: true });
    const ro = "ResizeObserver" in window ? new ResizeObserver(update) : null;
    ro?.observe(track);
    update();
    cleanups.push(() => {
      vp.removeEventListener("click", onClick);
      track.removeEventListener("scroll", update);
      ro?.disconnect();
      delete vp.dataset.wired;
    });
  }
  return () => cleanups.forEach((fn) => fn());
}
