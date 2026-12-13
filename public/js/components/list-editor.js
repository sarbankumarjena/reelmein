import { html, el, $, $$ } from "../lib/dom.js";
import { icon } from "../lib/icons.js";
import { STATUSES, getEntry, setEntry, removeEntry } from "../lib/store.js";
import { toast, toastError } from "./toast.js";

const SCORE_WORDS = ["", "Appalling", "Horrible", "Very bad", "Bad", "Average", "Fine", "Good", "Very good", "Great", "Masterpiece"];

// MAL-style editor: status, score out of 10, note. Resolves with the entry, null if removed, undefined if cancelled.
export function openListEditor(movie) {
  return new Promise((resolve) => {
    const entry = getEntry(movie.id);
    let status = entry?.status ?? "plan";
    let score = entry?.score ?? null;

    const dlg = el(html`
      <dialog class="dialog list-editor" aria-labelledby="le-title">
        <form method="dialog">
          <div class="dialog-head">
            <div class="le-head">
              ${movie.poster ? html`<img class="le-poster" src="${movie.poster}" alt="" referrerpolicy="no-referrer">` : ""}
              <div>
                <p class="eyebrow">${entry ? "Edit list entry" : "Add to My List"}</p>
                <h2 id="le-title">${movie.title}</h2>
                ${movie.year ? html`<p class="muted">${movie.year}</p>` : ""}
              </div>
            </div>
            <button class="icon-btn icon-btn-small" type="button" data-cancel aria-label="Close">${icon("x")}</button>
          </div>
          <div class="dialog-body">
            <fieldset class="le-group">
              <legend class="field-label">Status</legend>
              <div class="le-statuses">
                ${STATUSES.map((s) => html`
                  <label class="le-status" data-status="${s.key}">
                    <input type="radio" name="status" value="${s.key}" ${s.key === status ? "checked" : ""}>
                    <span class="status-dot"></span>${s.label}
                  </label>`)}
              </div>
            </fieldset>
            <fieldset class="le-group">
              <legend class="field-label">Your score <span class="le-score-word muted"></span></legend>
              <div class="le-score" role="radiogroup" aria-label="Score out of 10">
                ${Array.from({ length: 10 }, (_, i) => html`<button type="button" class="le-pip" role="radio" data-score="${i + 1}" aria-label="${i + 1}: ${SCORE_WORDS[i + 1]}">${i + 1}</button>`)}
              </div>
            </fieldset>
            <div class="field">
              <label for="le-note">Note <span class="muted">(friends can see this)</span></label>
              <textarea class="textarea" id="le-note" name="note" maxlength="280" rows="2" placeholder="Rewatch with the gang? Loved the ending?">${entry?.note ?? ""}</textarea>
            </div>
          </div>
          <div class="dialog-foot">
            ${entry ? html`<button class="btn btn-ghost btn-small spacer" type="button" data-remove>${icon("trash")}Remove</button>` : ""}
            <button class="btn btn-ghost" type="button" data-cancel>Cancel</button>
            <button class="btn btn-accent" type="submit" data-save>${icon("check")}Save</button>
          </div>
        </form>
      </dialog>`);

    const paint = () => {
      for (const pip of $$(".le-pip", dlg)) {
        const n = Number(pip.dataset.score);
        pip.classList.toggle("is-on", score != null && n <= score);
        pip.setAttribute("aria-checked", String(n === score));
      }
      $(".le-score-word", dlg).textContent = score ? `· ${score}, ${SCORE_WORDS[score]}` : "· not scored";
    };
    paint();

    let result;
    dlg.addEventListener("click", async (e) => {
      if (e.target === dlg || e.target.closest("[data-cancel]")) return dlg.close();
      const pip = e.target.closest(".le-pip");
      if (pip) {
        const n = Number(pip.dataset.score);
        score = score === n ? null : n;
        return paint();
      }
      if (e.target.closest("[data-remove]")) {
        try {
          await removeEntry(movie.id);
          result = null;
          toast(`Removed ${movie.title} from your list`);
          dlg.close();
        } catch (err) {
          toastError(err);
        }
      }
    });
    dlg.addEventListener("change", (e) => {
      if (e.target.name === "status") status = e.target.value;
    });
    $("form", dlg).addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        result = await setEntry(movie.id, { status, score, note: $("#le-note", dlg).value.trim() }, movie);
        toast(entry ? "List updated" : `${movie.title} added to your list`);
        dlg.close();
      } catch (err) {
        toastError(err);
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
