import { html } from "../lib/dom.js";

const initials = (name = "?") => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();

// size: "s" | "m" | "l" | "xl"; link: wrap in a link to the profile
export function avatar(user, { size = "m", link = false, online = false } = {}) {
  if (!user) return "";
  const cls = `avatar${size === "m" ? "" : ` avatar-${size}`}${online || user.online ? " is-online" : ""}`;
  const title = `${user.name} (@${user.handle})`;
  return link
    ? html`<a class="${cls}" href="/u/${user.handle}" style="--hue:${user.hue}" title="${title}" aria-label="${user.name}">${initials(user.name)}</a>`
    : html`<span class="${cls}" style="--hue:${user.hue}" title="${title}" aria-hidden="true">${initials(user.name)}</span>`;
}

export function avatarStack(users, { max = 4, size = "s" } = {}) {
  const shown = users.slice(0, max);
  const extra = users.length - shown.length;
  return html`<span class="avatar-stack">${shown.map((u) => avatar(u, { size }))}${extra > 0 ? html`<span class="avatar avatar-${size} avatar-more">+${extra}</span>` : ""}</span>`;
}
