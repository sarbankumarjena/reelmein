export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const entities = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (ch) => entities[ch]);

class SafeHtml {
  constructor(value) {
    this.value = value;
  }
  toString() {
    return this.value;
  }
}

export const raw = (value) => new SafeHtml(value);

const toHtml = (value) => {
  if (value instanceof SafeHtml) return value.value;
  if (Array.isArray(value)) return value.map(toHtml).join("");
  if (value === false || value == null) return "";
  return escapeHtml(value);
};

// tagged template: interpolated values are escaped, nested html`` results are not
export function html(strings, ...values) {
  return raw(strings.reduce((out, str, i) => out + str + (i < values.length ? toHtml(values[i]) : ""), ""));
}

// render an html`` result into an element
export function mount(el, content) {
  el.innerHTML = String(content);
  return el;
}

// parse an html`` result into a single element
export function el(content) {
  const t = document.createElement("template");
  t.innerHTML = String(content).trim();
  return t.content.firstElementChild;
}

export const prefersReducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
export const canHover = () => matchMedia("(hover: hover) and (pointer: fine)").matches;

export function debounce(fn, wait = 200) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}

// run fn once el scrolls into view (or straight away without IntersectionObserver)
export function onVisible(target, fn, rootMargin = "200px") {
  if (!("IntersectionObserver" in window)) return fn();
  const io = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) {
      io.disconnect();
      fn();
    }
  }, { rootMargin });
  io.observe(target);
  return () => io.disconnect();
}
