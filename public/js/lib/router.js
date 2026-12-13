// navigate without a page load; app.js listens for this
export function navigate(url, { replace = false } = {}) {
  window.dispatchEvent(new CustomEvent("app:navigate", { detail: { url, replace } }));
}

export const currentPath = () => location.pathname + location.search;
