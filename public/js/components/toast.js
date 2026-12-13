let host;

export function toast(message, { action, error = false, duration = 4200 } = {}) {
  if (!host) {
    host = document.createElement("div");
    host.className = "toasts";
    host.setAttribute("role", "status");
    host.setAttribute("aria-live", "polite");
    document.body.append(host);
  }
  const t = document.createElement("div");
  t.className = `toast${error ? " is-error" : ""}`;
  const span = document.createElement("span");
  span.textContent = message;
  t.append(span);
  if (action) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = action.label;
    b.addEventListener("click", () => {
      action.fn();
      close();
    });
    t.append(b);
  }
  host.append(t);
  while (host.children.length > 3) host.firstElementChild.remove();
  const close = () => {
    t.classList.add("is-leaving");
    setTimeout(() => t.remove(), 260);
  };
  setTimeout(close, duration);
}

export const toastError = (err) => toast(err?.message ?? String(err), { error: true });
