const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

export function ago(ms) {
  const diff = (ms - Date.now()) / 1000;
  const abs = Math.abs(diff);
  if (abs < 45) return "just now";
  if (abs < 3600) return rtf.format(Math.round(diff / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), "hour");
  if (abs < 86400 * 7) return rtf.format(Math.round(diff / 86400), "day");
  return new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: new Date(ms).getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
}

export const clock = (ms) => new Date(ms).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

export function runtime(min) {
  if (!min) return "";
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? `${h}h ${m ? m + "m" : ""}`.trim() : `${m}m`;
}

// "12 Mar 2027", or "March 2027" / "2027" when only the month or year is known
export function releaseDate(iso, precision = "day") {
  if (!iso) return "";
  const d = new Date(iso + "T00:00:00");
  if (precision === "year") return String(d.getFullYear());
  if (precision === "month") return d.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

export function daysUntil(iso) {
  if (!iso) return null;
  const d = new Date(iso + "T00:00:00");
  const t = new Date();
  t.setHours(0, 0, 0, 0);
  return Math.round((d - t) / 864e5);
}

export const compact = (n) => (n == null ? "" : new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n));

export const plural = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;

export function countdown(ms) {
  const diff = ms - Date.now();
  if (diff <= 0) return "closing…";
  const h = Math.floor(diff / 3600e3);
  const m = Math.floor((diff % 3600e3) / 60e3);
  if (h >= 48) return `${Math.round(h / 24)} days left`;
  if (h >= 1) return `${h}h ${m}m left`;
  return `${m}m left`;
}
