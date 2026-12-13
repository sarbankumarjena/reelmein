// server-sent events: notify, thread, pick, room, presence, friends
const handlers = new Map();
let source = null;
let retry = 1000;
let wanted = false;
let hideTimer = null;

function dispatch(type, data) {
  for (const fn of handlers.get(type) ?? []) {
    try {
      fn(data);
    } catch (err) {
      console.error(err);
    }
  }
}

export function connect() {
  wanted = true;
  if (source || document.visibilityState === "hidden") return;
  source = new EventSource("/api/stream");
  source.onopen = () => {
    retry = 1000;
    dispatch("open", {});
  };
  for (const type of ["notify", "thread", "pick", "room", "presence", "friends", "list"]) {
    source.addEventListener(type, (e) => dispatch(type, JSON.parse(e.data)));
  }
  source.onerror = () => {
    source?.close();
    source = null;
    if (!wanted) return;
    setTimeout(() => wanted && connect(), retry);
    retry = Math.min(retry * 2, 30000);
  };
}

const close = () => {
  source?.close();
  source = null;
};

export function disconnect() {
  wanted = false;
  close();
}

// browsers allow ~6 connections per host over HTTP/1.1, so a stream held by every
// background tab (or a page in the back/forward cache) can starve new pages: let go of
// it when the page is hidden for a while or unloaded, and pick it up again on return
document.addEventListener("visibilitychange", () => {
  clearTimeout(hideTimer);
  if (document.visibilityState === "hidden") hideTimer = setTimeout(close, 20_000);
  else if (wanted && !source) {
    connect();
    dispatch("resume", {});
  }
});
window.addEventListener("pagehide", close);
window.addEventListener("pageshow", (e) => {
  if (e.persisted && wanted) connect();
});

export function on(type, fn) {
  if (!handlers.has(type)) handlers.set(type, new Set());
  handlers.get(type).add(fn);
  return () => handlers.get(type).delete(fn);
}
