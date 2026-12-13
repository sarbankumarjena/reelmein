import { html, el, $ } from "../lib/dom.js";
import { api } from "../lib/api.js";
import { icon } from "../lib/icons.js";
import { countdown, plural } from "../lib/format.js";
import { navigate } from "../lib/router.js";
import { avatarStack } from "./avatar.js";
import { toast, toastError } from "./toast.js";
import { openNewPick } from "./new-pick.js";

// Suggest a movie to one of my open picks, or start a new pick with it
export async function openAddToPick(movie) {
  const dlg = el(html`
    <dialog class="dialog social-dialog" aria-labelledby="ap-title">
      <div class="dialog-head">
        <div>
          <p class="eyebrow">Suggest to a pick</p>
          <h2 id="ap-title">${movie.title}</h2>
        </div>
        <button class="icon-btn icon-btn-small" type="button" data-cancel aria-label="Close">${icon("x")}</button>
      </div>
      <div class="dialog-body">
        <div class="ap-list"><div class="skeleton" style="height:4rem"></div><div class="skeleton" style="height:4rem"></div></div>
      </div>
      <div class="dialog-foot">
        <button class="btn btn-ghost spacer" type="button" data-new>${icon("plus")}New pick with this movie</button>
        <button class="btn btn-ghost" type="button" data-cancel>Done</button>
      </div>
    </dialog>`);

  const list = $(".ap-list", dlg);
  dlg.addEventListener("click", async (e) => {
    if (e.target === dlg || e.target.closest("[data-cancel]")) return dlg.close();
    if (e.target.closest("[data-new]")) {
      dlg.close();
      return openNewPick({ movies: [movie] });
    }
    const btn = e.target.closest("[data-pick]");
    if (!btn || btn.disabled) return;
    btn.disabled = true;
    try {
      await api.post(`/picks/${btn.dataset.pick}/options`, { movieId: movie.id });
      btn.classList.add("is-done");
      btn.querySelector(".ap-action").innerHTML = String(html`${icon("check")}Added`);
      const id = btn.dataset.pick;
      toast(`Added to ${btn.dataset.title}`, { action: { label: "Open", fn: () => navigate(`/picks/${id}`) } });
    } catch (err) {
      btn.disabled = false;
      toastError(err);
    }
  });
  dlg.addEventListener("close", () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();

  try {
    const { picks } = await api.get("/picks");
    const open = picks.filter((p) => !p.closedAt);
    list.innerHTML = String(open.length
      ? html`<ul class="ap-picks" role="list">${open.map((p) => html`
          <li>
            <button class="ap-pick" type="button" data-pick="${p.id}" data-title="${p.title}">
              <span class="ap-icon">${icon("vote")}</span>
              <span class="ap-text">
                <strong>${p.title}</strong>
                <span class="muted">${plural(p.options, "movie")}${p.closesAt ? ` · ${countdown(p.closesAt)}` : ""}</span>
              </span>
              ${avatarStack(p.members, { max: 3 })}
              <span class="ap-action">${icon("plus")}Add</span>
            </button>
          </li>`)}</ul>`
      : html`<p class="muted">You have no open picks. Start one with this movie and your friends can vote on it.</p>`);
  } catch (err) {
    list.innerHTML = String(html`<p class="field-error">${err.message}</p>`);
  }
}
