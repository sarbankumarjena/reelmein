import { html, el, $, $$ } from "../lib/dom.js";
import { api } from "../lib/api.js";
import { icon } from "../lib/icons.js";
import { navigate } from "../lib/router.js";
import { toastError } from "./toast.js";
import { getFriends, friendChecklist, checkedHandles } from "./new-room.js";

function deadlines() {
  const now = new Date();
  const at = (days, h) => {
    const d = new Date(now);
    d.setDate(d.getDate() + days);
    d.setHours(h, 0, 0, 0);
    return d.getTime();
  };
  const list = [
    { key: "none", label: "No deadline", value: null },
    { key: "hour", label: "In 1 hour", value: Date.now() + 3600e3 },
  ];
  if (now.getHours() < 20 || (now.getHours() === 20 && now.getMinutes() < 30)) list.push({ key: "tonight", label: "Tonight, 9 pm", value: at(0, 21) });
  list.push({ key: "tomorrow", label: "Tomorrow, 9 pm", value: at(1, 21) });
  list.push({ key: "custom", label: "Pick a time", value: null });
  return list;
}

const localInputValue = (ms) => {
  const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60e3);
  return d.toISOString().slice(0, 16);
};

// New group vote. movies: cards to start with as options.
export async function openNewPick({ movies = [] } = {}) {
  let friends = [];
  try {
    friends = await getFriends();
  } catch (err) {
    return toastError(err);
  }
  let votes = 3;
  const options = deadlines();

  const dlg = el(html`
    <dialog class="dialog social-dialog" aria-labelledby="np-title">
      <form novalidate>
        <div class="dialog-head">
          <div>
            <p class="eyebrow">Picks</p>
            <h2 id="np-title">New pick</h2>
          </div>
          <button class="icon-btn icon-btn-small" type="button" data-cancel aria-label="Close">${icon("x")}</button>
        </div>
        <div class="dialog-body">
          <div class="field">
            <label for="np-name">Name</label>
            <input class="input" id="np-name" name="title" maxlength="60" value="Movie night" required>
          </div>
          ${movies.length ? html`
            <div class="field">
              <span class="field-label">Starting with</span>
              <div class="np-movies">${movies.map((m) => html`<span class="chip">${m.title}</span>`)}</div>
            </div>` : ""}
          <div class="field">
            <div class="np-label-row">
              <span class="field-label">Who's voting</span>
              ${friends.length ? html`<button class="link-arrow" type="button" data-all>Select all</button>` : ""}
            </div>
            ${friendChecklist(friends)}
          </div>
          <div class="np-row">
            <div class="field">
              <span class="field-label" id="np-votes-label">Votes each</span>
              <div class="stepper" role="group" aria-labelledby="np-votes-label">
                <button class="icon-btn icon-btn-small" type="button" data-step="-1" aria-label="Fewer votes">−</button>
                <output class="stepper-value" aria-live="polite">${votes}</output>
                <button class="icon-btn icon-btn-small" type="button" data-step="1" aria-label="More votes">${icon("plus")}</button>
              </div>
            </div>
            <fieldset class="field np-deadline">
              <legend class="field-label">Voting closes</legend>
              <div class="np-chips">
                ${options.map((o, i) => html`
                  <label class="np-chip">
                    <input type="radio" name="closes" value="${o.key}" ${i === 0 ? "checked" : ""}>
                    <span>${o.label}</span>
                  </label>`)}
              </div>
              <input class="input np-custom" type="datetime-local" aria-label="Closing time" hidden min="${localInputValue(Date.now() + 5 * 60e3)}" value="${localInputValue(Date.now() + 24 * 3600e3)}">
            </fieldset>
          </div>
          <p class="field-error" id="np-error" hidden></p>
        </div>
        <div class="dialog-foot">
          <button class="btn btn-ghost" type="button" data-cancel>Cancel</button>
          <button class="btn btn-accent" type="submit">${icon("vote")}Start the vote</button>
        </div>
      </form>
    </dialog>`);

  const out = $(".stepper-value", dlg);
  const custom = $(".np-custom", dlg);
  const error = $("#np-error", dlg);

  dlg.addEventListener("click", (e) => {
    if (e.target === dlg || e.target.closest("[data-cancel]")) return dlg.close();
    const step = e.target.closest("[data-step]");
    if (step) {
      votes = Math.max(1, Math.min(5, votes + Number(step.dataset.step)));
      out.textContent = votes;
      return;
    }
    if (e.target.closest("[data-all]")) {
      const boxes = $$('input[name="member"]', dlg);
      const all = boxes.every((b) => b.checked);
      boxes.forEach((b) => (b.checked = !all));
      e.target.closest("[data-all]").textContent = all ? "Select all" : "Clear";
    }
  });

  dlg.addEventListener("change", (e) => {
    if (e.target.name === "closes") {
      custom.hidden = e.target.value !== "custom";
      if (!custom.hidden) custom.focus();
    }
  });

  $("form", dlg).addEventListener("submit", async (e) => {
    e.preventDefault();
    error.hidden = true;
    const title = $("#np-name", dlg).value.trim() || "Movie night";
    const key = $('input[name="closes"]:checked', dlg).value;
    let closesAt = options.find((o) => o.key === key)?.value ?? null;
    if (key === "hour") closesAt = Date.now() + 3600e3;
    if (key === "custom") {
      closesAt = custom.value ? new Date(custom.value).getTime() : NaN;
      if (!closesAt || Number.isNaN(closesAt) || closesAt < Date.now() + 60e3) {
        error.textContent = "Pick a closing time in the future.";
        error.hidden = false;
        custom.focus();
        return;
      }
    }
    const submit = $('button[type="submit"]', dlg);
    submit.disabled = true;
    try {
      const { pick } = await api.post("/picks", { title, members: checkedHandles(dlg), votesEach: votes, closesAt, movieIds: movies.map((m) => m.id) });
      dlg.close();
      navigate(`/picks/${pick.id}`);
    } catch (err) {
      toastError(err);
      submit.disabled = false;
    }
  });

  dlg.addEventListener("close", () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
}
