import { html, el } from "../lib/dom.js";
import { icon } from "../lib/icons.js";

export function openTrailer(video, title = "") {
  if (!video?.key) return;
  const dlg = el(html`
    <dialog class="dialog trailer-dialog" aria-label="${video.name || `${title} trailer`}">
      <div class="trailer-frame">
        <iframe src="https://www.youtube-nocookie.com/embed/${video.key}?autoplay=1&rel=0&modestbranding=1" title="${video.name || title}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>
      </div>
      <div class="trailer-bar">
        <p><strong>${title}</strong> <span class="muted">${video.name && video.name !== title ? `· ${video.name}` : ""}</span></p>
        <button class="icon-btn icon-btn-small" type="button" data-close aria-label="Close trailer">${icon("x")}</button>
      </div>
    </dialog>`);
  document.body.append(dlg);
  dlg.addEventListener("close", () => dlg.remove());
  dlg.addEventListener("click", (e) => {
    if (e.target === dlg || e.target.closest("[data-close]")) dlg.close();
  });
  dlg.showModal();
}
