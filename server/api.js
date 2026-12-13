import crypto from "node:crypto";
import { one, all, run, tx, now } from "./db.js";
import * as movies from "./movies.js";
import * as live from "./live.js";

export class HttpError extends Error {
  constructor(status, message, data = {}) {
    super(message);
    this.status = status;
    this.data = data;
  }
}
const fail = (status, message, data) => {
  throw new HttpError(status, message, data);
};

// ---------- routing ----------

const routes = [];
const route = (method, pattern, handler, { auth = true } = {}) => {
  const keys = [];
  const re = new RegExp("^" + pattern.replace(/:(\w+)/g, (_, k) => (keys.push(k), "([^/]+)")) + "/?$");
  routes.push({ method, re, keys, handler, auth });
};

const MAX_BODY = 64 * 1024;

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new HttpError(413, "That's too much text."));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(new HttpError(400, "Couldn't read that request."));
      }
    });
    req.on("error", reject);
  });
}

const parseCookies = (header = "") =>
  Object.fromEntries(header.split(/;\s*/).filter(Boolean).map((p) => {
    const i = p.indexOf("=");
    return [p.slice(0, i), decodeURIComponent(p.slice(i + 1))];
  }));

function sessionUser(req) {
  const token = parseCookies(req.headers.cookie).rm_session;
  if (!token) return null;
  return one("SELECT users.* FROM sessions JOIN users ON users.id = sessions.user_id WHERE sessions.token = ?", token) ?? null;
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(body);
}

export async function handle(req, res, url) {
  const path = url.pathname;
  const match = routes.find((r) => r.method === req.method && r.re.test(path));
  try {
    if (!match) {
      const exists = routes.some((r) => r.re.test(path));
      fail(exists ? 405 : 404, exists ? "Method not allowed" : "Not found");
    }
    const user = sessionUser(req);
    if (match.auth && !user) fail(401, "Sign in to do that.");
    if (req.method !== "GET" && req.headers["x-reelmein"] !== "1") fail(403, "Missing request header.");
    const body = ["POST", "PUT", "PATCH"].includes(req.method) ? await readBody(req) : {};
    const values = match.re.exec(path).slice(1).map(decodeURIComponent);
    const params = Object.fromEntries(match.keys.map((k, i) => [k, values[i]]));
    const query = Object.fromEntries(url.searchParams);
    const out = await match.handler({ req, res, params, query, body, user });
    if (res.headersSent) return;
    sendJson(res, 200, out ?? { ok: true });
  } catch (err) {
    if (res.headersSent) return;
    if (err instanceof HttpError) return sendJson(res, err.status, { error: err.message, ...err.data });
    if (err.status === 404) return sendJson(res, 404, { error: err.message || "Not found" });
    console.error(err);
    sendJson(res, 500, { error: "Something went wrong on our side." });
  }
}

// ---------- helpers ----------

const pub = (u) => (u ? { id: u.id, handle: u.handle, name: u.name, hue: u.hue, bio: u.bio, online: live.isOnline(u.id) } : null);
const pubSelf = (u) => ({ ...pub(u), toured: Boolean(u.toured), demo: Boolean(u.demo) });

function usersById(ids) {
  ids = [...new Set(ids)].filter(Boolean);
  if (!ids.length) return new Map();
  return new Map(all(`SELECT * FROM users WHERE id IN (${ids.map(() => "?").join(",")})`, ...ids).map((u) => [u.id, pub(u)]));
}

const userByHandle = (handle) => one("SELECT * FROM users WHERE handle = ?", String(handle ?? "").replace(/^@/, "").trim());

function text(value, { name, min = 1, max = 200 } = {}) {
  const v = String(value ?? "").trim();
  if (v.length < min) fail(400, min === 1 ? `${name} can't be empty.` : `${name} needs at least ${min} characters.`);
  if (v.length > max) fail(400, `${name} can be at most ${max} characters.`);
  return v;
}

const intId = (v, name = "id") => {
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0) fail(400, `Bad ${name}.`);
  return n;
};

const code = () => crypto.randomBytes(6).toString("base64url");

// ---------- friends ----------

const friendIds = (uid) => all("SELECT friend_id FROM friends WHERE user_id = ?", uid).map((r) => r.friend_id);
live.setFriendLookup(friendIds);
const areFriends = (a, b) => Boolean(one("SELECT 1 FROM friends WHERE user_id = ? AND friend_id = ?", a, b));

function relation(me, other) {
  if (me.id === other.id) return "self";
  if (areFriends(me.id, other.id)) return "friend";
  if (one("SELECT 1 FROM friend_requests WHERE from_id = ? AND to_id = ?", me.id, other.id)) return "outgoing";
  if (one("SELECT 1 FROM friend_requests WHERE from_id = ? AND to_id = ?", other.id, me.id)) return "incoming";
  return "none";
}

function makeFriends(a, b) {
  tx(() => {
    run("DELETE FROM friend_requests WHERE (from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?)", a, b, b, a);
    run("INSERT OR IGNORE INTO friends (user_id, friend_id, created_at) VALUES (?, ?, ?)", a, b, now());
    run("INSERT OR IGNORE INTO friends (user_id, friend_id, created_at) VALUES (?, ?, ?)", b, a, now());
  });
}

// ---------- notifications ----------

function notify(userId, kind, data) {
  const createdAt = now();
  const { lastInsertRowid } = run("INSERT INTO notifications (user_id, kind, data, created_at) VALUES (?, ?, ?, ?)", userId, kind, JSON.stringify(data), createdAt);
  live.send([userId], "notify", { id: Number(lastInsertRowid), kind, data, read: false, createdAt });
}

// ---------- lists ----------

const STATUS = ["watching", "completed", "on_hold", "dropped", "plan"];

async function entriesWithCards(uid) {
  const rows = all("SELECT movie_id, status, score, note, updated_at FROM entries WHERE user_id = ? ORDER BY updated_at DESC", uid);
  const cards = await movies.cards(rows.map((r) => r.movie_id));
  return rows.map((r) => ({ movieId: r.movie_id, status: r.status, score: r.score, note: r.note, updatedAt: r.updated_at, movie: cards.get(r.movie_id) }));
}

function listStats(uid) {
  const byStatus = Object.fromEntries(STATUS.map((s) => [s, 0]));
  for (const r of all("SELECT status, COUNT(*) AS n FROM entries WHERE user_id = ? GROUP BY status", uid)) byStatus[r.status] = r.n;
  const s = one("SELECT COUNT(score) AS scored, AVG(score) AS mean FROM entries WHERE user_id = ? AND score IS NOT NULL", uid);
  return {
    total: Object.values(byStatus).reduce((a, b) => a + b, 0),
    scored: s.scored,
    mean: s.mean ? Math.round(s.mean * 10) / 10 : null,
    byStatus,
  };
}

const entryMap = (uid) => new Map(all("SELECT movie_id, status, score FROM entries WHERE user_id = ?", uid).map((r) => [r.movie_id, r]));

// how alike two people's taste is: score agreement on movies both rated, plus overlap of lists
function tasteMatch(aId, bId) {
  const a = entryMap(aId);
  const b = entryMap(bId);
  const union = new Set();
  let shared = 0;
  const diffs = [];
  for (const [id, ea] of a) {
    if (ea.status === "dropped") continue;
    union.add(id);
    const eb = b.get(id);
    if (eb && eb.status !== "dropped") {
      shared++;
      if (ea.score && eb.score) diffs.push(Math.abs(ea.score - eb.score));
    }
  }
  for (const [id, eb] of b) if (eb.status !== "dropped") union.add(id);
  if (!shared) return { percent: null, shared: 0, a, b };
  const overlap = Math.min(1, (shared / union.size) * 2.5);
  const agreement = diffs.length >= 2 ? 1 - diffs.reduce((x, y) => x + y, 0) / diffs.length / 9 : null;
  const raw = agreement == null ? 0.35 + 0.5 * overlap : 0.7 * agreement + 0.3 * overlap;
  return { percent: Math.max(1, Math.min(99, Math.round(raw * 100))), shared, a, b };
}

// ---------- threads (room and pick chat) ----------

function threadMessages(thread, limit = 200) {
  const rows = all("SELECT * FROM (SELECT * FROM messages WHERE thread = ? ORDER BY id DESC LIMIT ?) ORDER BY id", thread, limit);
  const users = usersById(rows.map((r) => r.user_id));
  return rows.map((r) => ({ id: r.id, thread, body: r.body, spoiler: Boolean(r.spoiler), createdAt: r.created_at, user: users.get(r.user_id) }));
}

function postMessage(thread, user, body, memberIds) {
  const text_ = text(body.body, { name: "Message", max: 1000 });
  const spoiler = body.spoiler ? 1 : 0;
  const createdAt = now();
  const { lastInsertRowid } = run("INSERT INTO messages (thread, user_id, body, spoiler, created_at) VALUES (?, ?, ?, ?, ?)", thread, user.id, text_, spoiler, createdAt);
  const message = { id: Number(lastInsertRowid), thread, body: text_, spoiler: Boolean(spoiler), createdAt, user: pub(user) };
  live.send(memberIds, "thread", { thread, message });
  return message;
}

function friendHandlesToIds(me, handles) {
  const ids = [];
  for (const h of Array.isArray(handles) ? handles.slice(0, 30) : []) {
    const u = userByHandle(h);
    if (u && u.id !== me.id && areFriends(me.id, u.id)) ids.push(u.id);
  }
  return [...new Set(ids)];
}

// ---------- auth ----------

const hashPassword = (password, salt) => crypto.scryptSync(password, salt, 32).toString("hex");
const COOKIE = (token, maxAge) => `rm_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}`;

function startSession(res, userId) {
  const token = crypto.randomBytes(32).toString("hex");
  run("INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)", token, userId, now());
  res.setHeader("set-cookie", COOKIE(token, 60 * 60 * 24 * 30));
}

export function createUser({ handle, name, password, hue, bio = "", demo = false }) {
  const salt = crypto.randomBytes(16).toString("hex");
  const { lastInsertRowid } = run(
    "INSERT INTO users (handle, name, hash, salt, hue, bio, demo, toured, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    handle, name, hashPassword(password, salt), salt, hue ?? Math.floor(Math.random() * 360), bio, demo ? 1 : 0, demo ? 1 : 0, now(),
  );
  return one("SELECT * FROM users WHERE id = ?", Number(lastInsertRowid));
}

// only failed attempts count, so a room full of people on one Wi-Fi address can still sign in
const failures = new Map();
const recent = (ip) => (failures.get(ip) ?? []).filter((t) => now() - t < 5 * 60_000);
function throttle(req) {
  if (recent(req.socket.remoteAddress ?? "?").length >= 30) fail(429, "Too many wrong passwords. Wait a few minutes and try again.");
}
function failedAttempt(req) {
  const ip = req.socket.remoteAddress ?? "?";
  failures.set(ip, [...recent(ip), now()]);
}

route("POST", "/api/auth/signup", ({ req, res, body }) => {
  throttle(req);
  const handle = text(body.handle, { name: "Username", min: 3, max: 20 }).replace(/^@/, "");
  if (!/^[a-z0-9_]{3,20}$/i.test(handle)) fail(400, "Usernames use letters, numbers and underscores only.");
  const name = text(body.name, { name: "Name", max: 40 });
  const password = String(body.password ?? "");
  if (password.length < 6) fail(400, "Passwords need at least 6 characters.");
  if (password.length > 100) fail(400, "That password is too long.");
  if (userByHandle(handle)) fail(409, `@${handle} is taken. Try another.`);
  const user = createUser({ handle, name, password });
  startSession(res, user.id);
  return { user: pubSelf(user) };
}, { auth: false });

route("POST", "/api/auth/login", ({ req, res, body }) => {
  throttle(req);
  const user = userByHandle(body.handle);
  if (!user || hashPassword(String(body.password ?? ""), user.salt) !== user.hash) {
    failedAttempt(req);
    fail(401, "Wrong username or password.");
  }
  startSession(res, user.id);
  return { user: pubSelf(user) };
}, { auth: false });

route("POST", "/api/auth/logout", ({ req, res }) => {
  const token = parseCookies(req.headers.cookie).rm_session;
  if (token) run("DELETE FROM sessions WHERE token = ?", token);
  res.setHeader("set-cookie", COOKIE("", 0));
  return { ok: true };
}, { auth: false });

route("GET", "/api/me", ({ user }) => {
  if (!user) return { user: null, unread: 0, requests: 0 };
  return {
    user: pubSelf(user),
    unread: one("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read = 0", user.id).n,
    requests: one("SELECT COUNT(*) AS n FROM friend_requests WHERE to_id = ?", user.id).n,
  };
}, { auth: false });

route("PATCH", "/api/me", ({ user, body }) => {
  if (body.name !== undefined) run("UPDATE users SET name = ? WHERE id = ?", text(body.name, { name: "Name", max: 40 }), user.id);
  if (body.bio !== undefined) run("UPDATE users SET bio = ? WHERE id = ?", text(body.bio, { name: "Bio", min: 0, max: 160 }), user.id);
  if (body.hue !== undefined) run("UPDATE users SET hue = ? WHERE id = ?", Math.abs(Math.round(Number(body.hue) || 0)) % 360, user.id);
  if (body.toured !== undefined) run("UPDATE users SET toured = ? WHERE id = ?", body.toured ? 1 : 0, user.id);
  return { user: pubSelf(one("SELECT * FROM users WHERE id = ?", user.id)) };
});

route("GET", "/api/demo", () => ({
  users: all("SELECT * FROM users WHERE demo = 1 ORDER BY id").map(pub),
  password: "reelmein",
}), { auth: false });

// ---------- movies (public) ----------

route("GET", "/api/status", () => movies.status(), { auth: false });
route("GET", "/api/home", () => movies.home(), { auth: false });
route("GET", "/api/genres", () => ({ genres: Object.entries(movies.GENRES).map(([id, name]) => ({ id: Number(id), name })) }), { auth: false });

route("GET", "/api/search", async ({ query }) => {
  const q = String(query.q ?? "").trim().slice(0, 100);
  return { results: q ? await movies.search(q) : [] };
}, { auth: false });

route("GET", "/api/discover", async ({ query }) => {
  const genre = query.genre ? intId(query.genre, "genre") : null;
  const page = Math.min(50, Math.max(1, Number(query.page) || 1));
  return movies.discover({ genre, sort: query.sort, page });
}, { auth: false });

route("GET", "/api/movies/:id", ({ params }) => movies.details(intId(params.id)), { auth: false });

// what your friends think of a movie
route("GET", "/api/movies/:id/friends", ({ user, params }) => {
  const id = intId(params.id);
  const ids = friendIds(user.id);
  if (!ids.length) return { items: [] };
  const rows = all(`SELECT * FROM entries WHERE movie_id = ? AND user_id IN (${ids.map(() => "?").join(",")}) ORDER BY score DESC, updated_at DESC`, id, ...ids);
  const users = usersById(rows.map((r) => r.user_id));
  return { items: rows.map((r) => ({ user: users.get(r.user_id), status: r.status, score: r.score, note: r.note, updatedAt: r.updated_at })) };
});

// ---------- lists ----------

route("GET", "/api/list/:handle", async ({ params }) => {
  const u = userByHandle(params.handle);
  if (!u) fail(404, "No one goes by that name here.");
  return { user: pub(u), entries: await entriesWithCards(u.id), stats: listStats(u.id) };
});

route("PUT", "/api/list/:movieId", async ({ user, params, body }) => {
  const movieId = intId(params.movieId, "movie");
  if (!STATUS.includes(body.status)) fail(400, "Pick a status.");
  const score = body.score == null || body.score === "" ? null : Number(body.score);
  if (score != null && !(Number.isInteger(score) && score >= 1 && score <= 10)) fail(400, "Scores go from 1 to 10.");
  const note = text(body.note ?? "", { name: "Note", min: 0, max: 280 });
  const card = (await movies.cards([movieId])).get(movieId);
  if (card.title === "Unknown title" && !movies.isLive()) fail(404, "Couldn't find that movie.");
  run(
    `INSERT INTO entries (user_id, movie_id, status, score, note, updated_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, movie_id) DO UPDATE SET status = excluded.status, score = excluded.score, note = excluded.note, updated_at = excluded.updated_at`,
    user.id, movieId, body.status, score, note, now(),
  );
  const entry = { movieId, status: body.status, score, note, updatedAt: now(), movie: card };
  live.send(friendIds(user.id), "list", { user: pub(user), entry });
  return { entry };
});

route("DELETE", "/api/list/:movieId", ({ user, params }) => {
  run("DELETE FROM entries WHERE user_id = ? AND movie_id = ?", user.id, intId(params.movieId, "movie"));
  return { ok: true };
});

// ---------- people ----------

route("GET", "/api/users/search", ({ user, query }) => {
  const q = String(query.q ?? "").trim().replace(/^@/, "").replace(/[%_]/g, "");
  if (!q) return { users: [] };
  const rows = all("SELECT * FROM users WHERE id != ? AND (handle LIKE ? OR name LIKE ? OR name LIKE ?) ORDER BY demo DESC, handle LIMIT 12", user.id, `${q}%`, `${q}%`, `% ${q}%`);
  return { users: rows.map((u) => ({ ...pub(u), relation: relation(user, u) })) };
});

route("GET", "/api/users/:handle", async ({ user, params }) => {
  const u = userByHandle(params.handle);
  if (!u) fail(404, "No one goes by that name here.");
  const rel = relation(user, u);
  let match = null;
  if (rel !== "self") {
    const m = tasteMatch(user.id, u.id);
    const bothWantIds = [...m.b].filter(([id, e]) => e.status === "plan" && m.a.get(id)?.status === "plan").map(([id]) => id);
    const lovedIds = [...m.b].filter(([id, e]) => (e.score ?? 0) >= 8 && !m.a.has(id)).sort((x, y) => y[1].score - x[1].score).map(([id]) => id);
    const cards = await movies.cards([...bothWantIds, ...lovedIds]);
    match = {
      percent: m.percent,
      shared: m.shared,
      bothWant: bothWantIds.slice(0, 16).map((id) => cards.get(id)),
      theyLoved: lovedIds.slice(0, 16).map((id) => cards.get(id)),
    };
  }
  const top = one("SELECT movie_id FROM entries WHERE user_id = ? AND score IS NOT NULL ORDER BY score DESC, updated_at DESC LIMIT 1", u.id)
    ?? one("SELECT movie_id FROM entries WHERE user_id = ? ORDER BY updated_at DESC LIMIT 1", u.id);
  const banner = top ? (await movies.cards([top.movie_id])).get(top.movie_id) : null;
  return { user: pub(u), relation: rel, stats: listStats(u.id), match, banner };
});

route("GET", "/api/friends", async ({ user }) => {
  const ids = friendIds(user.id);
  const users = usersById(ids);
  const watching = new Map();
  for (const id of ids) {
    const w = one("SELECT movie_id FROM entries WHERE user_id = ? AND status = 'watching' ORDER BY updated_at DESC LIMIT 1", id);
    if (w) watching.set(id, w.movie_id);
  }
  const cards = await movies.cards([...watching.values()]);
  const friends = ids
    .map((id) => ({ user: users.get(id), match: tasteMatch(user.id, id).percent, watching: watching.has(id) ? cards.get(watching.get(id)) : null }))
    .sort((a, b) => Number(b.user.online) - Number(a.user.online) || a.user.name.localeCompare(b.user.name));
  const incoming = all("SELECT users.* FROM friend_requests JOIN users ON users.id = from_id WHERE to_id = ? ORDER BY friend_requests.created_at DESC", user.id).map(pub);
  const outgoing = all("SELECT users.* FROM friend_requests JOIN users ON users.id = to_id WHERE from_id = ? ORDER BY friend_requests.created_at DESC", user.id).map(pub);
  return { friends, incoming, outgoing };
});

route("GET", "/api/friends/activity", async ({ user }) => {
  const ids = friendIds(user.id);
  if (!ids.length) return { items: [] };
  const rows = all(`SELECT * FROM entries WHERE user_id IN (${ids.map(() => "?").join(",")}) ORDER BY CASE status WHEN 'watching' THEN 0 ELSE 1 END, updated_at DESC LIMIT 24`, ...ids);
  const users = usersById(ids);
  const cards = await movies.cards(rows.map((r) => r.movie_id));
  return {
    items: rows.map((r) => ({ user: users.get(r.user_id), movie: cards.get(r.movie_id), status: r.status, score: r.score, note: r.note, updatedAt: r.updated_at })),
  };
});

route("POST", "/api/friends/request", ({ user, body }) => {
  const other = userByHandle(body.handle);
  if (!other) fail(404, "No one goes by that name here.");
  const rel = relation(user, other);
  if (rel === "self") fail(400, "That's you.");
  if (rel === "friend" || rel === "outgoing") return { relation: rel };
  if (rel === "incoming" || other.demo) {
    // accepting a request they sent, or a demo account that always says yes
    makeFriends(user.id, other.id);
    notify(other.id, "friend_accept", { from: pub(user) });
    if (other.demo) notify(user.id, "friend_accept", { from: pub(other) });
    live.send([user.id, other.id], "friends", {});
    return { relation: "friend" };
  }
  run("INSERT OR IGNORE INTO friend_requests (from_id, to_id, created_at) VALUES (?, ?, ?)", user.id, other.id, now());
  notify(other.id, "friend_request", { from: pub(user) });
  live.send([other.id], "friends", {});
  return { relation: "outgoing" };
});

route("POST", "/api/friends/accept", ({ user, body }) => {
  const other = userByHandle(body.handle);
  if (!other || relation(user, other) !== "incoming") fail(404, "That request isn't there any more.");
  makeFriends(user.id, other.id);
  notify(other.id, "friend_accept", { from: pub(user) });
  live.send([user.id, other.id], "friends", {});
  return { relation: "friend" };
});

route("POST", "/api/friends/decline", ({ user, body }) => {
  const other = userByHandle(body.handle);
  if (!other) fail(404, "No one goes by that name here.");
  run("DELETE FROM friend_requests WHERE (from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?)", user.id, other.id, other.id, user.id);
  live.send([user.id, other.id], "friends", {});
  return { relation: "none" };
});

route("DELETE", "/api/friends/:handle", ({ user, params }) => {
  const other = userByHandle(params.handle);
  if (!other) fail(404, "No one goes by that name here.");
  run("DELETE FROM friends WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)", user.id, other.id, other.id, user.id);
  live.send([user.id, other.id], "friends", {});
  return { relation: "none" };
});

// ---------- notifications ----------

route("GET", "/api/notifications", ({ user }) => ({
  items: all("SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 40", user.id).map((n) => ({
    id: n.id, kind: n.kind, data: JSON.parse(n.data), read: Boolean(n.read), createdAt: n.created_at,
  })),
}));

route("POST", "/api/notifications/read", ({ user }) => {
  run("UPDATE notifications SET read = 1 WHERE user_id = ?", user.id);
  return { ok: true };
});

route("GET", "/api/stream", ({ req, res, user }) => {
  live.connect(user.id, req, res);
});

// ---------- rooms ----------

const roomMemberIds = (roomId) => all("SELECT user_id FROM room_members WHERE room_id = ?", roomId).map((r) => r.user_id);
const isRoomMember = (roomId, uid) => Boolean(one("SELECT 1 FROM room_members WHERE room_id = ? AND user_id = ?", roomId, uid));

async function roomSummary(room) {
  const members = [...usersById(roomMemberIds(room.id)).values()];
  const movie = room.movie_id ? (await movies.cards([room.movie_id])).get(room.movie_id) : null;
  return { id: room.id, title: room.title, code: room.code, ownerId: room.owner_id, movie, members, createdAt: room.created_at };
}

function getRoom(id) {
  const room = one("SELECT * FROM rooms WHERE id = ?", intId(id, "room"));
  if (!room) fail(404, "That room doesn't exist any more.");
  return room;
}

async function requireRoomMember(room, user, invite) {
  if (isRoomMember(room.id, user.id)) return;
  if (invite && invite === room.code) {
    const s = await roomSummary(room);
    fail(403, "You're invited to this room.", { joinable: true, room: { id: s.id, title: s.title, movie: s.movie, members: s.members } });
  }
  fail(403, "You're not in this room. Ask a member for the invite link.");
}

route("GET", "/api/rooms", async ({ user }) => {
  const rooms = all("SELECT rooms.*, room_members.last_read FROM rooms JOIN room_members ON room_members.room_id = rooms.id WHERE room_members.user_id = ?", user.id);
  const cards = await movies.cards(rooms.map((r) => r.movie_id).filter(Boolean));
  const out = rooms.map((r) => {
    const lastRow = one("SELECT * FROM messages WHERE thread = ? ORDER BY id DESC LIMIT 1", `room:${r.id}`);
    const unread = one("SELECT COUNT(*) AS n FROM messages WHERE thread = ? AND id > ? AND user_id != ?", `room:${r.id}`, r.last_read, user.id).n;
    const members = [...usersById(roomMemberIds(r.id)).values()];
    return {
      id: r.id,
      title: r.title,
      movie: r.movie_id ? cards.get(r.movie_id) : null,
      members,
      last: lastRow ? { body: lastRow.body, spoiler: Boolean(lastRow.spoiler), createdAt: lastRow.created_at, user: usersById([lastRow.user_id]).get(lastRow.user_id) } : null,
      unread,
      createdAt: r.created_at,
    };
  });
  out.sort((a, b) => (b.last?.createdAt ?? b.createdAt) - (a.last?.createdAt ?? a.createdAt));
  return { rooms: out };
});

route("POST", "/api/rooms", async ({ user, body }) => {
  const movieId = body.movieId ? intId(body.movieId, "movie") : null;
  const movie = movieId ? (await movies.cards([movieId])).get(movieId) : null;
  const title = text(body.title || (movie ? `${movie.title} talk` : ""), { name: "Room name", max: 60 });
  const invited = friendHandlesToIds(user, body.members);
  const roomId = tx(() => {
    const { lastInsertRowid } = run("INSERT INTO rooms (title, movie_id, owner_id, code, created_at) VALUES (?, ?, ?, ?, ?)", title, movieId, user.id, code(), now());
    const id = Number(lastInsertRowid);
    for (const uid of [user.id, ...invited]) run("INSERT OR IGNORE INTO room_members (room_id, user_id) VALUES (?, ?)", id, uid);
    return id;
  });
  for (const uid of invited) notify(uid, "room_invite", { from: pub(user), roomId, title });
  live.send(invited, "room", { id: roomId });
  return { room: { id: roomId } };
});

route("GET", "/api/rooms/:id", async ({ user, params, query }) => {
  const room = getRoom(params.id);
  await requireRoomMember(room, user, query.invite);
  const messages = threadMessages(`room:${room.id}`);
  if (messages.length) run("UPDATE room_members SET last_read = ? WHERE room_id = ? AND user_id = ?", messages.at(-1).id, room.id, user.id);
  return { room: await roomSummary(room), messages };
});

route("POST", "/api/rooms/:id/read", ({ user, params }) => {
  const room = getRoom(params.id);
  const last = one("SELECT MAX(id) AS id FROM messages WHERE thread = ?", `room:${room.id}`);
  run("UPDATE room_members SET last_read = ? WHERE room_id = ? AND user_id = ?", last.id ?? 0, room.id, user.id);
  return { ok: true };
});

route("POST", "/api/rooms/:id/join", ({ user, params, body }) => {
  const room = getRoom(params.id);
  if (!isRoomMember(room.id, user.id)) {
    if (body.code !== room.code) fail(403, "That invite link isn't valid any more.");
    run("INSERT OR IGNORE INTO room_members (room_id, user_id) VALUES (?, ?)", room.id, user.id);
    live.send(roomMemberIds(room.id), "room", { id: room.id });
  }
  return { ok: true };
});

route("POST", "/api/rooms/:id/messages", ({ user, params, body }) => {
  const room = getRoom(params.id);
  if (!isRoomMember(room.id, user.id)) fail(403, "You're not in this room.");
  const members = roomMemberIds(room.id);
  const message = postMessage(`room:${room.id}`, user, body, members);
  run("UPDATE room_members SET last_read = ? WHERE room_id = ? AND user_id = ?", message.id, room.id, user.id);
  live.send(members, "room", { id: room.id });
  return { message };
});

route("POST", "/api/rooms/:id/invite", async ({ user, params, body }) => {
  const room = getRoom(params.id);
  if (!isRoomMember(room.id, user.id)) fail(403, "You're not in this room.");
  const ids = friendHandlesToIds(user, body.handles).filter((id) => !isRoomMember(room.id, id));
  for (const id of ids) {
    run("INSERT OR IGNORE INTO room_members (room_id, user_id) VALUES (?, ?)", room.id, id);
    notify(id, "room_invite", { from: pub(user), roomId: room.id, title: room.title });
  }
  live.send(roomMemberIds(room.id), "room", { id: room.id });
  return { members: [...usersById(roomMemberIds(room.id)).values()] };
});

route("POST", "/api/rooms/:id/leave", ({ user, params }) => {
  const room = getRoom(params.id);
  run("DELETE FROM room_members WHERE room_id = ? AND user_id = ?", room.id, user.id);
  const left = roomMemberIds(room.id);
  if (!left.length) {
    run("DELETE FROM messages WHERE thread = ?", `room:${room.id}`);
    run("DELETE FROM rooms WHERE id = ?", room.id);
  } else live.send(left, "room", { id: room.id });
  return { ok: true };
});

// ---------- picks (group votes, decided by counting) ----------

const pickMemberIds = (pickId) => all("SELECT user_id FROM pick_members WHERE pick_id = ?", pickId).map((r) => r.user_id);
const isPickMember = (pickId, uid) => Boolean(one("SELECT 1 FROM pick_members WHERE pick_id = ? AND user_id = ?", pickId, uid));

function tally(pickId) {
  return all(
    `SELECT o.movie_id, o.added_by, o.created_at, COUNT(v.user_id) AS votes
     FROM pick_options o LEFT JOIN pick_votes v ON v.pick_id = o.pick_id AND v.movie_id = o.movie_id
     WHERE o.pick_id = ? GROUP BY o.movie_id ORDER BY votes DESC, o.created_at ASC`,
    pickId,
  );
}

async function closePick(pick) {
  if (pick.closed_at) return;
  run("UPDATE picks SET closed_at = ? WHERE id = ? AND closed_at IS NULL", now(), pick.id);
  pick.closed_at = now();
  const top = tally(pick.id)[0];
  const winner = top?.votes ? (await movies.cards([top.movie_id])).get(top.movie_id) : null;
  const members = pickMemberIds(pick.id);
  for (const uid of members) notify(uid, "pick_closed", { pickId: pick.id, title: pick.title, winner: winner ? { id: winner.id, title: winner.title } : null });
  live.send(members, "pick", { id: pick.id });
}

async function getPick(id) {
  const pick = one("SELECT * FROM picks WHERE id = ?", intId(id, "pick"));
  if (!pick) fail(404, "That pick doesn't exist any more.");
  if (!pick.closed_at && pick.closes_at && pick.closes_at <= now()) await closePick(pick);
  return pick;
}

async function requirePickMember(pick, user, invite) {
  if (isPickMember(pick.id, user.id)) return;
  if (invite && invite === pick.code) {
    const members = [...usersById(pickMemberIds(pick.id)).values()];
    fail(403, "You're invited to vote.", { joinable: true, pick: { id: pick.id, title: pick.title, members }, room: { id: pick.id, title: pick.title, movie: null, members } });
  }
  fail(403, "You're not in this pick. Ask a member for the invite link.");
}

async function pickPayload(pick, user) {
  const memberIds = pickMemberIds(pick.id);
  const users = usersById([...memberIds, pick.owner_id]);
  const options = tally(pick.id);
  const votes = all("SELECT movie_id, user_id FROM pick_votes WHERE pick_id = ? ORDER BY created_at", pick.id);
  const votersBy = new Map();
  const used = new Map();
  for (const v of votes) {
    if (!votersBy.has(v.movie_id)) votersBy.set(v.movie_id, []);
    votersBy.get(v.movie_id).push(v.user_id);
    used.set(v.user_id, (used.get(v.user_id) ?? 0) + 1);
  }
  const closed = Boolean(pick.closed_at);
  const optionIds = options.map((o) => o.movie_id);

  let suggestionRows = [];
  if (!closed && memberIds.length) {
    suggestionRows = all(
      `SELECT movie_id, COUNT(*) AS c, MAX(updated_at) AS t FROM entries
       WHERE status = 'plan' AND user_id IN (${memberIds.map(() => "?").join(",")})
       ${optionIds.length ? `AND movie_id NOT IN (${optionIds.map(() => "?").join(",")})` : ""}
       GROUP BY movie_id ORDER BY c DESC, t DESC LIMIT 10`,
      ...memberIds, ...optionIds,
    );
  }
  const cards = await movies.cards([...optionIds, ...suggestionRows.map((r) => r.movie_id)]);
  const extraUsers = usersById(options.map((o) => o.added_by));

  const opts = options.map((o) => {
    const voters = votersBy.get(o.movie_id) ?? [];
    return {
      movie: cards.get(o.movie_id),
      votes: o.votes,
      voters: voters.map((id) => users.get(id) ?? extraUsers.get(id)).filter(Boolean),
      addedBy: users.get(o.added_by) ?? extraUsers.get(o.added_by) ?? null,
      mine: voters.includes(user.id),
      canRemove: !closed && o.votes === 0 && (o.added_by === user.id || pick.owner_id === user.id),
    };
  });

  return {
    pick: {
      id: pick.id, title: pick.title, code: pick.code, owner: users.get(pick.owner_id), ownerId: pick.owner_id,
      votesEach: pick.votes_each, closesAt: pick.closes_at, closedAt: pick.closed_at, createdAt: pick.created_at,
    },
    members: memberIds.map((id) => ({ ...users.get(id), votesUsed: used.get(id) ?? 0 })),
    options: opts,
    myVotesLeft: Math.max(0, pick.votes_each - (used.get(user.id) ?? 0)),
    results: closed ? opts.filter((o) => o.votes > 0).slice(0, 3).map((o) => ({ movie: o.movie, votes: o.votes })) : null,
    suggestions: suggestionRows.map((r) => ({ movie: cards.get(r.movie_id), count: r.c })),
    messages: threadMessages(`pick:${pick.id}`),
  };
}

route("GET", "/api/picks", async ({ user }) => {
  const picks = all("SELECT picks.* FROM picks JOIN pick_members ON pick_members.pick_id = picks.id WHERE pick_members.user_id = ? ORDER BY picks.created_at DESC", user.id);
  for (const p of picks) if (!p.closed_at && p.closes_at && p.closes_at <= now()) await closePick(p);
  const leaders = new Map();
  for (const p of picks) {
    const top = tally(p.id)[0];
    if (top) leaders.set(p.id, top);
  }
  const cards = await movies.cards([...leaders.values()].map((t) => t.movie_id));
  const out = picks.map((p) => {
    const members = [...usersById(pickMemberIds(p.id)).values()];
    const top = leaders.get(p.id);
    return {
      id: p.id,
      title: p.title,
      owner: usersById([p.owner_id]).get(p.owner_id),
      members,
      options: one("SELECT COUNT(*) AS n FROM pick_options WHERE pick_id = ?", p.id).n,
      votesEach: p.votes_each,
      myVotes: one("SELECT COUNT(*) AS n FROM pick_votes WHERE pick_id = ? AND user_id = ?", p.id, user.id).n,
      closesAt: p.closes_at,
      closedAt: p.closed_at,
      leader: top?.votes ? cards.get(top.movie_id) : null,
      leaderVotes: top?.votes ?? 0,
      createdAt: p.created_at,
    };
  });
  out.sort((a, b) => Number(Boolean(a.closedAt)) - Number(Boolean(b.closedAt)) || b.createdAt - a.createdAt);
  return { picks: out };
});

route("POST", "/api/picks", async ({ user, body }) => {
  const title = text(body.title || "Movie night", { name: "Title", max: 60 });
  const votesEach = Math.min(5, Math.max(1, Math.round(Number(body.votesEach) || 3)));
  let closesAt = body.closesAt ? Number(body.closesAt) : null;
  if (closesAt != null) {
    if (!Number.isFinite(closesAt) || closesAt < now() + 60_000) fail(400, "Pick a closing time in the future.");
    if (closesAt > now() + 30 * 864e5) fail(400, "Voting can stay open for at most 30 days.");
  }
  const invited = friendHandlesToIds(user, body.members);
  const movieIds = (Array.isArray(body.movieIds) ? body.movieIds : []).map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 10);
  if (movieIds.length) await movies.cards(movieIds);
  const pickId = tx(() => {
    const { lastInsertRowid } = run("INSERT INTO picks (title, owner_id, votes_each, closes_at, code, created_at) VALUES (?, ?, ?, ?, ?, ?)", title, user.id, votesEach, closesAt, code(), now());
    const id = Number(lastInsertRowid);
    for (const uid of [user.id, ...invited]) run("INSERT OR IGNORE INTO pick_members (pick_id, user_id) VALUES (?, ?)", id, uid);
    for (const mid of movieIds) run("INSERT OR IGNORE INTO pick_options (pick_id, movie_id, added_by, created_at) VALUES (?, ?, ?, ?)", id, mid, user.id, now());
    return id;
  });
  for (const uid of invited) notify(uid, "pick_invite", { from: pub(user), pickId, title });
  return { pick: { id: pickId } };
});

route("GET", "/api/picks/:id", async ({ user, params, query }) => {
  const pick = await getPick(params.id);
  await requirePickMember(pick, user, query.invite);
  return pickPayload(pick, user);
});

route("POST", "/api/picks/:id/join", async ({ user, params, body }) => {
  const pick = await getPick(params.id);
  if (!isPickMember(pick.id, user.id)) {
    if (body.code !== pick.code) fail(403, "That invite link isn't valid any more.");
    run("INSERT OR IGNORE INTO pick_members (pick_id, user_id) VALUES (?, ?)", pick.id, user.id);
    live.send(pickMemberIds(pick.id), "pick", { id: pick.id });
  }
  return { ok: true };
});

async function openPickFor(params, user) {
  const pick = await getPick(params.id);
  if (!isPickMember(pick.id, user.id)) fail(403, "You're not in this pick.");
  if (pick.closed_at) fail(409, "Voting has closed on this pick.");
  return pick;
}

route("POST", "/api/picks/:id/options", async ({ user, params, body }) => {
  const pick = await openPickFor(params, user);
  const movieId = intId(body.movieId, "movie");
  if (one("SELECT COUNT(*) AS n FROM pick_options WHERE pick_id = ?", pick.id).n >= 30) fail(409, "This pick already has 30 movies. Remove one first.");
  const card = (await movies.cards([movieId])).get(movieId);
  if (card.title === "Unknown title" && !movies.isLive()) fail(404, "Couldn't find that movie.");
  const { changes } = run("INSERT OR IGNORE INTO pick_options (pick_id, movie_id, added_by, created_at) VALUES (?, ?, ?, ?)", pick.id, movieId, user.id, now());
  if (!changes) fail(409, `${card.title} is already in this pick.`);
  live.send(pickMemberIds(pick.id), "pick", { id: pick.id });
  return { ok: true };
});

route("DELETE", "/api/picks/:id/options/:movieId", async ({ user, params }) => {
  const pick = await openPickFor(params, user);
  const movieId = intId(params.movieId, "movie");
  const opt = one("SELECT * FROM pick_options WHERE pick_id = ? AND movie_id = ?", pick.id, movieId);
  if (!opt) fail(404, "That movie isn't in this pick.");
  if (opt.added_by !== user.id && pick.owner_id !== user.id) fail(403, "Only whoever added it, or the host, can remove it.");
  if (one("SELECT COUNT(*) AS n FROM pick_votes WHERE pick_id = ? AND movie_id = ?", pick.id, movieId).n) fail(409, "People have voted for it, so it stays.");
  run("DELETE FROM pick_options WHERE pick_id = ? AND movie_id = ?", pick.id, movieId);
  live.send(pickMemberIds(pick.id), "pick", { id: pick.id });
  return { ok: true };
});

route("POST", "/api/picks/:id/votes", async ({ user, params, body }) => {
  const pick = await openPickFor(params, user);
  const movieId = intId(body.movieId, "movie");
  if (!one("SELECT 1 FROM pick_options WHERE pick_id = ? AND movie_id = ?", pick.id, movieId)) fail(404, "That movie isn't in this pick.");
  let voted;
  if (one("SELECT 1 FROM pick_votes WHERE pick_id = ? AND movie_id = ? AND user_id = ?", pick.id, movieId, user.id)) {
    run("DELETE FROM pick_votes WHERE pick_id = ? AND movie_id = ? AND user_id = ?", pick.id, movieId, user.id);
    voted = false;
  } else {
    const used = one("SELECT COUNT(*) AS n FROM pick_votes WHERE pick_id = ? AND user_id = ?", pick.id, user.id).n;
    if (used >= pick.votes_each) fail(409, `You've used all ${pick.votes_each} votes. Take one back first.`);
    run("INSERT INTO pick_votes (pick_id, movie_id, user_id, created_at) VALUES (?, ?, ?, ?)", pick.id, movieId, user.id, now());
    voted = true;
  }
  live.send(pickMemberIds(pick.id), "pick", { id: pick.id });
  return { voted };
});

route("POST", "/api/picks/:id/close", async ({ user, params }) => {
  const pick = await openPickFor(params, user);
  if (pick.owner_id !== user.id) fail(403, "Only the host can close voting.");
  await closePick(pick);
  return { ok: true };
});

route("POST", "/api/picks/:id/messages", async ({ user, params, body }) => {
  const pick = await getPick(params.id);
  if (!isPickMember(pick.id, user.id)) fail(403, "You're not in this pick.");
  return { message: postMessage(`pick:${pick.id}`, user, body, pickMemberIds(pick.id)) };
});

route("POST", "/api/picks/:id/invite", async ({ user, params, body }) => {
  const pick = await getPick(params.id);
  if (!isPickMember(pick.id, user.id)) fail(403, "You're not in this pick.");
  const ids = friendHandlesToIds(user, body.handles).filter((id) => !isPickMember(pick.id, id));
  for (const id of ids) {
    run("INSERT OR IGNORE INTO pick_members (pick_id, user_id) VALUES (?, ?)", pick.id, id);
    notify(id, "pick_invite", { from: pub(user), pickId: pick.id, title: pick.title });
  }
  live.send(pickMemberIds(pick.id), "pick", { id: pick.id });
  return { members: [...usersById(pickMemberIds(pick.id)).values()] };
});

export const _internal = { makeFriends, notify };
