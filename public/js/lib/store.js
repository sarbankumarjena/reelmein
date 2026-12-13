import { api } from "./api.js";

export const STATUSES = [
  { key: "watching", label: "Watching", short: "Watching" },
  { key: "completed", label: "Completed", short: "Seen" },
  { key: "on_hold", label: "On hold", short: "On hold" },
  { key: "dropped", label: "Dropped", short: "Dropped" },
  { key: "plan", label: "Plan to watch", short: "Plan" },
];
export const statusLabel = (key) => STATUSES.find((s) => s.key === key)?.label ?? key;

export const state = {
  me: null,
  unread: 0,
  requests: 0,
  myList: new Map(), // movieId -> { movieId, status, score, note, updatedAt, movie }
  status: null, // { live, keyConfigured, catalog, region }
};

const emit = (name, detail) => document.dispatchEvent(new CustomEvent(name, { detail }));

export async function loadMe() {
  const data = await api.get("/me");
  state.me = data.user;
  state.unread = data.unread ?? 0;
  state.requests = data.requests ?? 0;
  emit("me:change", state.me);
  return state.me;
}

export async function loadMyList() {
  state.myList.clear();
  if (!state.me) return state.myList;
  const data = await api.get(`/list/${state.me.handle}`);
  for (const e of data.entries) state.myList.set(e.movieId, e);
  emit("list:change", { all: true });
  return state.myList;
}

export const getEntry = (movieId) => state.myList.get(Number(movieId)) ?? null;

// movie is the card, kept so the list page can show it without a refetch
export async function setEntry(movieId, { status, score = null, note = "" }, movie = null) {
  movieId = Number(movieId);
  const prev = state.myList.get(movieId);
  const { entry } = await api.put(`/list/${movieId}`, { status, score, note });
  state.myList.set(movieId, { ...entry, movie: entry.movie ?? movie ?? prev?.movie });
  emit("list:change", { movieId, entry: state.myList.get(movieId) });
  return entry;
}

export async function removeEntry(movieId) {
  movieId = Number(movieId);
  await api.del(`/list/${movieId}`);
  state.myList.delete(movieId);
  emit("list:change", { movieId, entry: null });
}

export function setMe(user) {
  state.me = user;
  emit("me:change", user);
}
