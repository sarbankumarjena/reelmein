import { html, el, $, $$ } from "../lib/dom.js";
import { api } from "../lib/api.js";
import { icon } from "../lib/icons.js";
import { navigate } from "../lib/router.js";
import { avatar } from "./avatar.js";
import { toast, toastError } from "./toast.js";
import { movieSearchField } from "./movie-picker.js";

// ---------- small helpers shared by the social dialogs ----------

export async function shareLink(url, { title = "ReelMeIn", label = "Link" } = {}) {
  if (navigator.share) {
    try {
      await navigator.share({ title, url });
      return;
    } catch (err) {
      if (err?.name === "AbortError") return;
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    toast(`${label} copied`);
  } catch {
    window.prompt("Copy this link", url);
  }
}

export async function copyLink(url, label = "Link") {
  try {
    await navigator.clipboard.writeText(url);
    toast(`${label} copied`);
  } catch {
    window.prompt("Copy this link", url);
  }
}

export async function getFriends() {
  const data = await api.get("/friends");
  return data.friends.map((f) => f.user);
}

// checkbox list of friends; read with checkedHandles(form)
export function friendChecklist(users, { selected = [], name = "member", emptyText = "No friends to invite yet." } = {}) {
  if (!users.length) {
    return html`<p class="friend-checks-empty muted">${emptyText} <a href="/friends">Find friends</a></p>`;
  }
  return html`
    <div class="friend-checks" role="group">
      ${users.map((u) => html`
        <label class="friend-check">
          <input type="checkbox" name="${name}" value="${u.handle}" ${selected.includes(u.handle) ? "checked" : ""}>
          ${avatar(u, { size: "s" })}
          <span class="friend-check-name">${u.name}<span class="muted">@${u.handle}</span></span>
          <span class="friend-check-tick" aria-hidden="true">${icon("check")}</span>
        </label>`)}
    </div>`;
}

export const checkedHandles = (root, name = "member") => $$(`input[name="${name}"]:checked`, root).map((i) => i.value);

export function selectedMovieChip(movie) {
  return html`
    <div class="picked-movie">
      ${movie.poster ? html`<img src="${movie.poster}" alt="" referrerpolicy="no-referrer">` : html`<span class="picked-movie-art">${icon("film")}</span>`}
      <span><strong>${movie.title}</strong>${movie.year ? html`<span class="muted"> ${movie.year}</span>` : ""}</span>
      <button class="icon-btn icon-btn-small" type="button" data-unpick aria-label="Remove ${movie.title}">${icon("x")}</button>
    </div>`;
}

// ---------- new room dialog ----------

export async function openNewRoom({ movie = null } = {}) {
  let friends = [];
  try {
    friends = await getFriends();
  } catch (err) {
    return toastError(err);
  }
  let chosen = movie;
  let autoTitle = chosen ? `${chosen.title} talk` : "";

  const dlg = el(html`
    <dialog class="dialog social-dialog" aria-labelledby="nr-title">
      <form novalidate>
        <div class="dialog-head">
          <div>
            <p class="eyebrow">Rooms</p>
            <h2 id="nr-title">New room</h2>
          </div>
          <button class="icon-btn icon-btn-small" type="button" data-cancel aria-label="Close">${icon("x")}</button>
        </div>
        <div class="dialog-body">
          <div class="field">
            <label for="nr-name">Room name</label>
            <input class="input" id="nr-name" name="title" maxlength="60" value="${autoTitle}" placeholder="Friday horror marathon" required>
            <p class="field-error" id="nr-error" hidden></p>
          </div>
          <div class="field">
            <span class="field-label">Movie <span class="muted">(optional)</span></span>
            <div class="nr-movie"></div>
          </div>
          <div class="field">
            <span class="field-label">Invite friends</span>
            ${friendChecklist(friends)}
          </div>
        </div>
        <div class="dialog-foot">
          <button class="btn btn-ghost" type="button" data-cancel>Cancel</button>
          <button class="btn btn-accent" type="submit">${icon("chat")}Create room</button>
        </div>
      </form>
    </dialog>`);

  const slot = $(".nr-movie", dlg);
  const nameInput = $("#nr-name", dlg);
  let cleanupPicker = null;

  const paintMovie = () => {
    cleanupPicker?.();
    cleanupPicker = null;
    if (chosen) {
      slot.innerHTML = String(selectedMovieChip(chosen));
    } else {
      slot.innerHTML = "";
      cleanupPicker = movieSearchField(slot, {
        placeholder: "Pick a movie to talk about",
        onPick: (m) => {
          chosen = m;
          if (!nameInput.value.trim() || nameInput.value === autoTitle) {
            autoTitle = `${m.title} talk`;
            nameInput.value = autoTitle;
          }
          paintMovie();
        },
      });
    }
  };
  paintMovie();

  dlg.addEventListener("click", (e) => {
    if (e.target === dlg || e.target.closest("[data-cancel]")) return dlg.close();
    if (e.target.closest("[data-unpick]")) {
      if (nameInput.value === autoTitle) nameInput.value = autoTitle = "";
      chosen = null;
      paintMovie();
    }
  });

  $("form", dlg).addEventListener("submit", async (e) => {
    e.preventDefault();
    const title = nameInput.value.trim() || (chosen ? `${chosen.title} talk` : "");
    const error = $("#nr-error", dlg);
    if (!title) {
      error.textContent = "Give the room a name.";
      error.hidden = false;
      nameInput.focus();
      return;
    }
    const submit = $('button[type="submit"]', dlg);
    submit.disabled = true;
    try {
      const { room } = await api.post("/rooms", { title, movieId: chosen?.id ?? null, members: checkedHandles(dlg) });
      dlg.close();
      navigate(`/rooms/${room.id}`);
    } catch (err) {
      toastError(err);
      submit.disabled = false;
    }
  });

  dlg.addEventListener("close", () => {
    cleanupPicker?.();
    dlg.remove();
  });
  document.body.append(dlg);
  dlg.showModal();
  nameInput.focus();
}
