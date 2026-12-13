import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const dir = fileURLToPath(new URL("../data/", import.meta.url));
mkdirSync(dir, { recursive: true });

export const db = new DatabaseSync(dir + "reelmein.db");

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    handle TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name TEXT NOT NULL,
    hash TEXT NOT NULL,
    salt TEXT NOT NULL,
    hue INTEGER NOT NULL DEFAULT 20,
    bio TEXT NOT NULL DEFAULT '',
    toured INTEGER NOT NULL DEFAULT 0,
    demo INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS friend_requests (
    from_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    to_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (from_id, to_id)
  );

  CREATE TABLE IF NOT EXISTS friends (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    friend_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, friend_id)
  );

  CREATE TABLE IF NOT EXISTS entries (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    movie_id INTEGER NOT NULL,
    status TEXT NOT NULL,
    score INTEGER,
    note TEXT NOT NULL DEFAULT '',
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, movie_id)
  );
  CREATE INDEX IF NOT EXISTS entries_recent ON entries (updated_at DESC);

  CREATE TABLE IF NOT EXISTS movies (
    id INTEGER PRIMARY KEY,
    data TEXT NOT NULL,
    live INTEGER NOT NULL DEFAULT 0,
    fetched_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS rooms (
    id INTEGER PRIMARY KEY,
    title TEXT NOT NULL,
    movie_id INTEGER,
    owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    code TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS room_members (
    room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    last_read INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (room_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS picks (
    id INTEGER PRIMARY KEY,
    title TEXT NOT NULL,
    owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    votes_each INTEGER NOT NULL DEFAULT 3,
    closes_at INTEGER,
    closed_at INTEGER,
    code TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS pick_members (
    pick_id INTEGER NOT NULL REFERENCES picks(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (pick_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS pick_options (
    pick_id INTEGER NOT NULL REFERENCES picks(id) ON DELETE CASCADE,
    movie_id INTEGER NOT NULL,
    added_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (pick_id, movie_id)
  );

  CREATE TABLE IF NOT EXISTS pick_votes (
    pick_id INTEGER NOT NULL REFERENCES picks(id) ON DELETE CASCADE,
    movie_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (pick_id, movie_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY,
    thread TEXT NOT NULL,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    body TEXT NOT NULL,
    spoiler INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS messages_thread ON messages (thread, id);

  CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    data TEXT NOT NULL,
    read INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS notifications_user ON notifications (user_id, id DESC);
`);

const statements = new Map();
const prepare = (sql) => {
  let stmt = statements.get(sql);
  if (!stmt) {
    stmt = db.prepare(sql);
    statements.set(sql, stmt);
  }
  return stmt;
};

// node:sqlite refuses undefined, so turn it into null
const clean = (params) => params.map((p) => (p === undefined ? null : typeof p === "boolean" ? Number(p) : p));

export const one = (sql, ...params) => prepare(sql).get(...clean(params));
export const all = (sql, ...params) => prepare(sql).all(...clean(params));
export const run = (sql, ...params) => prepare(sql).run(...clean(params));

export function tx(fn) {
  db.exec("BEGIN");
  try {
    const out = fn();
    db.exec("COMMIT");
    return out;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

export const now = () => Date.now();

// ---------- movie card cache ----------

export function saveCards(cards, live) {
  if (!cards?.length) return;
  tx(() => {
    for (const c of cards) {
      if (!c?.id) continue;
      // keep a richer live card over a poorer one
      run(
        `INSERT INTO movies (id, data, live, fetched_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET data = excluded.data, live = excluded.live, fetched_at = excluded.fetched_at
         WHERE excluded.live >= movies.live`,
        c.id, JSON.stringify(c), live ? 1 : 0, now(),
      );
    }
  });
}

export function cachedCards(ids) {
  if (!ids.length) return new Map();
  const rows = all(`SELECT id, data, live FROM movies WHERE id IN (${ids.map(() => "?").join(",")})`, ...ids);
  return new Map(rows.map((r) => [r.id, { card: JSON.parse(r.data), live: Boolean(r.live) }]));
}
