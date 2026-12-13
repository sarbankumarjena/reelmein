// Server-sent events: one stream per open tab, grouped by user.
const clients = new Map(); // userId -> Set<res>
let friendIdsOf = () => [];

export const setFriendLookup = (fn) => {
  friendIdsOf = fn;
};

export function connect(userId, req, res) {
  res.writeHead(200, {
    "content-type": "text/event-stream; charset=utf-8",
    "cache-control": "no-cache, no-transform",
    connection: "keep-alive",
    "x-accel-buffering": "no",
  });
  res.write("retry: 3000\n\n");

  let set = clients.get(userId);
  const cameOnline = !set;
  if (!set) clients.set(userId, (set = new Set()));
  set.add(res);
  if (cameOnline) send(friendIdsOf(userId), "presence", { id: userId, online: true });

  const ping = setInterval(() => res.write(": ping\n\n"), 25_000);
  req.on("close", () => {
    clearInterval(ping);
    set.delete(res);
    if (!set.size) {
      clients.delete(userId);
      // give a reloading tab a moment before telling friends we left
      setTimeout(() => {
        if (!clients.has(userId)) send(friendIdsOf(userId), "presence", { id: userId, online: false });
      }, 4000);
    }
  });
}

export function send(userIds, event, data) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const id of new Set(userIds)) {
    for (const res of clients.get(id) ?? []) res.write(payload);
  }
}

export const isOnline = (id) => clients.has(id);
