// Demo friend circle so a fresh install has people, lists, a room and votes to look at.
// Demo accounts all use the password "reelmein" and accept friend requests instantly.
import crypto from "node:crypto";
import { one, run, tx, now } from "./db.js";
import { createUser, _internal } from "./api.js";
import { catalogIdForImdb, catalogIds } from "./movies.js";

const PEOPLE = [
  ["aarav", "Aarav Mehta", 18, "Nolan apologist. Will explain the ending whether you asked or not."],
  ["diya", "Diya Sharma", 330, "Ghibli, romcoms and anything with a good soundtrack."],
  ["kabir", "Kabir Rao", 200, "Thrillers only. No spoilers, I'm begging."],
  ["meera", "Meera Iyer", 45, "Classics club president."],
  ["rohan", "Rohan Das", 140, "First day, first show. Popcorn large."],
  ["zoya", "Zoya Khan", 270, "Small films, big feelings."],
];

// [imdb id or "list:index", status, score]
const LISTS = {
  aarav: [["tt1375666", "completed", 10], ["tt0816692", "completed", 10], ["tt0468569", "completed", 9], ["tt15239678", "completed", 9], ["tt15398776", "completed", 9], ["tt1856101", "completed", 8], ["tt0133093", "completed", 9], ["tt2543164", "plan"], ["tt6710474", "plan"], ["tt6751668", "plan"], ["tt9362722", "on_hold", 7], ["trending:0", "watching"]],
  diya: [["tt0245429", "completed", 10], ["tt5311514", "completed", 9], ["tt0347149", "completed", 9], ["tt3783958", "completed", 8], ["tt2380307", "completed", 9], ["tt1049413", "completed", 9], ["tt0211915", "completed", 8], ["tt1517268", "completed", 7], ["tt4633694", "completed", 9], ["tt1562872", "completed", 9], ["tt1798709", "plan"], ["tt6710474", "plan"], ["tt0816692", "plan"], ["trending:1", "watching"]],
  kabir: [["tt6751668", "completed", 10], ["tt2267998", "completed", 9], ["tt8946378", "completed", 8], ["tt7286456", "completed", 8], ["tt0137523", "completed", 9], ["tt0110912", "completed", 9], ["tt5052448", "completed", 8], ["tt0468569", "completed", 10], ["tt1517268", "dropped", 4], ["tt1285016", "plan"], ["tt6710474", "plan"], ["tt2543164", "plan"], ["nowPlaying:0", "watching"]],
  meera: [["tt0068646", "completed", 10], ["tt0111161", "completed", 10], ["tt0211915", "completed", 9], ["tt2278388", "completed", 9], ["tt0088763", "completed", 8], ["tt0109830", "completed", 8], ["tt0110357", "completed", 9], ["tt0120737", "completed", 9], ["tt2582802", "completed", 9], ["tt1285016", "on_hold", 7], ["tt6751668", "plan"], ["tt0245429", "plan"], ["trending:2", "watching"]],
  rohan: [["tt4154796", "completed", 9], ["tt8178634", "completed", 10], ["tt5074352", "completed", 9], ["tt1392190", "completed", 9], ["tt1160419", "completed", 8], ["tt15239678", "completed", 9], ["tt9362722", "completed", 9], ["tt0114709", "completed", 8], ["tt1187043", "completed", 10], ["tt0986264", "completed", 9], ["tt15398776", "on_hold"], ["tt0816692", "plan"], ["tt6710474", "plan"], ["india:0", "watching"]],
  zoya: [["tt6710474", "completed", 10], ["tt1798709", "completed", 9], ["tt2582802", "completed", 10], ["tt3783958", "completed", 9], ["tt6751668", "completed", 9], ["tt0211915", "completed", 8], ["tt2278388", "completed", 9], ["tt5311514", "completed", 8], ["tt2543164", "completed", 9], ["tt1517268", "completed", 7], ["tt1562872", "plan"], ["tt0816692", "plan"], ["upcoming:0", "plan"], ["trending:3", "watching"]],
};

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

function resolve(ref) {
  if (ref.startsWith("tt")) return catalogIdForImdb(ref);
  const [list, i] = ref.split(":");
  return catalogIds(list)[Number(i)] ?? null;
}

export function seedIfEmpty() {
  if (one("SELECT COUNT(*) AS n FROM users").n) return false;
  const t = now();
  const ids = {};

  tx(() => {
    for (const [handle, name, hue, bio] of PEOPLE) ids[handle] = createUser({ handle, name, password: "reelmein", hue, bio, demo: true }).id;
  });
  const handles = Object.keys(ids);
  for (const a of handles) for (const b of handles) if (a < b) _internal.makeFriends(ids[a], ids[b]);

  tx(() => {
    for (const [handle, items] of Object.entries(LISTS)) {
      items.forEach(([ref, status, score], i) => {
        const movieId = resolve(ref);
        if (!movieId) return;
        const updated = status === "watching" ? t - (i % 5 + 1) * 37 * MIN : t - (i + 1) * 0.9 * DAY;
        run("INSERT OR IGNORE INTO entries (user_id, movie_id, status, score, note, updated_at) VALUES (?, ?, ?, ?, '', ?)", ids[handle], movieId, status, score ?? null, Math.round(updated));
      });
    }
  });

  const m = (tt) => catalogIdForImdb(tt);
  const say = (thread, handle, body, ago, spoiler = 0) =>
    run("INSERT INTO messages (thread, user_id, body, spoiler, created_at) VALUES (?, ?, ?, ?, ?)", thread, ids[handle], body, spoiler, t - ago);
  const code = () => crypto.randomBytes(6).toString("base64url");

  tx(() => {
    // a room about Interstellar
    let r = run("INSERT INTO rooms (title, movie_id, owner_id, code, created_at) VALUES (?, ?, ?, ?, ?)", "Interstellar: the docking scene", m("tt0816692"), ids.aarav, code(), t - 2 * DAY);
    let room = Number(r.lastInsertRowid);
    for (const h of ["aarav", "diya", "kabir", "meera", "rohan"]) run("INSERT INTO room_members (room_id, user_id) VALUES (?, ?)", room, ids[h]);
    say(`room:${room}`, "aarav", "Rewatched it last night. The docking scene still has me holding my breath.", 5 * HOUR);
    say(`room:${room}`, "rohan", "\"No time for caution\" with that organ. Cinema.", 4.8 * HOUR);
    say(`room:${room}`, "kabir", "The bookshelf ghost was Cooper all along, sending messages back through the tesseract.", 4.5 * HOUR, 1);
    say(`room:${room}`, "diya", "Still haven't seen it. Thank you for the spoiler tag 🙏", 4.4 * HOUR);
    say(`room:${room}`, "meera", "Diya, Saturday. My place. Bring snacks.", 3 * HOUR);
    say(`room:${room}`, "aarav", "Putting it in the Saturday pick right now.", 2.9 * HOUR);
    for (const h of ["aarav", "diya", "kabir", "meera", "rohan"]) run("UPDATE room_members SET last_read = (SELECT MAX(id) FROM messages WHERE thread = ?) WHERE room_id = ? AND user_id = ?", `room:${room}`, room, ids[h]);

    // a second room, with something unread for Aarav
    r = run("INSERT INTO rooms (title, movie_id, owner_id, code, created_at) VALUES (?, ?, ?, ?, ?)", "RRR rewatch party", m("tt8178634"), ids.rohan, code(), t - DAY);
    room = Number(r.lastInsertRowid);
    for (const h of ["rohan", "zoya", "aarav"]) run("INSERT INTO room_members (room_id, user_id) VALUES (?, ?)", room, ids[h]);
    say(`room:${room}`, "rohan", "Naatu Naatu at full volume on the projector this weekend?", 50 * MIN);
    say(`room:${room}`, "zoya", "Only if we keep subtitles on. I want every line.", 35 * MIN);

    // an open pick: Interstellar and EEAAO tied, Aarav has a vote left to break it
    r = run("INSERT INTO picks (title, owner_id, votes_each, closes_at, code, created_at) VALUES (?, ?, ?, ?, ?, ?)", "Saturday movie night", ids.diya, 3, t + 2 * DAY, code(), t - 20 * HOUR);
    const pick = Number(r.lastInsertRowid);
    for (const h of handles) run("INSERT INTO pick_members (pick_id, user_id) VALUES (?, ?)", pick, ids[h]);
    const options = [["tt0816692", "aarav"], ["tt6710474", "zoya"], ["tt5311514", "diya"], ["tt9362722", "rohan"], ["tt6751668", "kabir"], ["tt1187043", "rohan"]];
    options.forEach(([tt, by], i) => m(tt) && run("INSERT INTO pick_options (pick_id, movie_id, added_by, created_at) VALUES (?, ?, ?, ?)", pick, m(tt), ids[by], t - 19 * HOUR + i * MIN));
    const votes = { aarav: ["tt0816692", "tt6710474"], diya: ["tt5311514", "tt0816692", "tt6710474"], kabir: ["tt6751668", "tt6710474"], meera: ["tt6751668", "tt0816692"], rohan: ["tt9362722", "tt1187043", "tt0816692"], zoya: ["tt6710474", "tt5311514"] };
    for (const [h, list] of Object.entries(votes)) for (const tt of list) m(tt) && run("INSERT INTO pick_votes (pick_id, movie_id, user_id, created_at) VALUES (?, ?, ?, ?)", pick, m(tt), ids[h], t - 10 * HOUR);
    say(`pick:${pick}`, "diya", "Add your picks! Voting closes Saturday.", 19 * HOUR);
    say(`pick:${pick}`, "kabir", "Parasite. That's the message.", 12 * HOUR);
    say(`pick:${pick}`, "zoya", "Everything Everywhere has everything. Literally.", 9 * HOUR);

    // last week's pick, already decided
    r = run("INSERT INTO picks (title, owner_id, votes_each, closes_at, closed_at, code, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)", "Last Friday's thriller", ids.kabir, 2, t - 6 * DAY, t - 6 * DAY, code(), t - 8 * DAY);
    const old = Number(r.lastInsertRowid);
    for (const h of ["kabir", "aarav", "meera", "zoya"]) run("INSERT INTO pick_members (pick_id, user_id) VALUES (?, ?)", old, ids[h]);
    for (const [tt, by] of [["tt8946378", "kabir"], ["tt5052448", "zoya"], ["tt2267998", "meera"], ["tt2543164", "aarav"]]) m(tt) && run("INSERT INTO pick_options (pick_id, movie_id, added_by, created_at) VALUES (?, ?, ?, ?)", old, m(tt), ids[by], t - 8 * DAY);
    const oldVotes = { kabir: ["tt8946378", "tt5052448"], aarav: ["tt2543164", "tt8946378"], meera: ["tt8946378", "tt2267998"], zoya: ["tt2543164", "tt5052448"] };
    for (const [h, list] of Object.entries(oldVotes)) for (const tt of list) m(tt) && run("INSERT INTO pick_votes (pick_id, movie_id, user_id, created_at) VALUES (?, ?, ?, ?)", old, m(tt), ids[h], t - 7 * DAY);

    const n = (uid, kind, data, ago) => run("INSERT INTO notifications (user_id, kind, data, created_at) VALUES (?, ?, ?, ?)", uid, kind, JSON.stringify(data), t - ago);
    const pubOf = (h) => ({ id: ids[h], handle: h, name: PEOPLE.find((p) => p[0] === h)[1], hue: PEOPLE.find((p) => p[0] === h)[2] });
    for (const h of handles.filter((x) => x !== "diya")) n(ids[h], "pick_invite", { from: pubOf("diya"), pickId: pick, title: "Saturday movie night" }, 19 * HOUR);
    n(ids.aarav, "room_invite", { from: pubOf("rohan"), roomId: room, title: "RRR rewatch party" }, DAY);
  });

  console.log("Seeded the demo friend circle (password: reelmein)");
  return true;
}
