const one = (s, root = document) => root.querySelector(s);
const all = (s, root = document) => [...root.querySelectorAll(s)];
const clamp = (v) => Math.max(0, Math.min(v, 1));
const reduce = matchMedia("(prefers-reduced-motion:reduce)");
const night = matchMedia("(prefers-color-scheme:dark)");
function setNight(on) {
  document.documentElement.toggleAttribute("data-night", on);
  one(".theme").setAttribute("aria-label", on ? "切换浅色主题" : "切换深色主题");
  one('meta[name="theme-color"]').content = on ? "#0e1f33" : "#fbf8f0";
}
night.onchange = () => setNight(night.matches);
one(".theme").onclick = () => setNight(!document.documentElement.hasAttribute("data-night"));
setNight(night.matches);

function drag(input, paint) {
  let grab = null;
  const set = (n) => {
    input.value = 1000 * clamp(n);
    if (grab) grab.value = input.value;
    paint(+input.value / 1000);
  };
  const read = (e) => set((e.clientX - grab.left) / grab.w + grab.offset);
  input.oninput = () => {
    // Touch browsers can move a native range before distinguishing a swipe from scrolling.
    if (grab) input.value = grab.value;
    else paint(+input.value / 1000);
  };
  input.onkeydown = (e) => {
    const step = {
      ArrowLeft: -0.01,
      ArrowRight: 0.01,
      ArrowUp: 0.01,
      ArrowDown: -0.01,
      PageUp: 0.1,
      PageDown: -0.1,
    }[e.key];
    if (step) {
      e.preventDefault();
      set(+input.value / 1000 + step);
    }
  };
  input.onpointerdown = (e) => {
    if (e.button !== 0 || !e.isPrimary) return;
    e.preventDefault();
    input.setPointerCapture(e.pointerId);
    input.focus({ preventScroll: true });
    const r = input.getBoundingClientRect();
    const dx = (+input.value / 1000) * r.width - (e.clientX - r.left);
    grab = {
      id: e.pointerId,
      value: input.value,
      x: e.clientX,
      y: e.clientY,
      left: r.left,
      w: r.width,
      offset: Math.abs(dx) < 22 ? dx / r.width : 0,
      horizontal: e.pointerType === "mouse",
    };
    input.parentNode.classList.add("touching");
    if (grab.horizontal) read(e);
  };
  input.onpointermove = (e) => {
    if (!grab || e.pointerId !== grab.id) return;
    if (!grab.horizontal) {
      if (Math.abs(e.clientX - grab.x) <= Math.max(4, Math.abs(e.clientY - grab.y))) return;
      grab.horizontal = true;
    }
    read(e);
  };
  const end = () => {
    grab = null;
    input.parentNode.classList.remove("touching");
  };
  input.onpointerup = (e) => {
    if (grab?.id === e.pointerId) {
      if (grab.horizontal || Math.abs(e.clientY - grab.y) < 6) read(e);
      end();
    }
  };
  input.onpointercancel = input.onlostpointercapture = end;
}
const hero = one(".panorama");
const slider = one("input", hero);
const split = (n) => {
  hero.style.setProperty("--split", n * 100 + "%");
  slider.value = n * 1000;
  slider.setAttribute(
    "aria-valuetext",
    "线稿 " + Math.round(n * 100) + "%，彩绘 " + (100 - Math.round(n * 100)) + "%",
  );
  hero.classList.toggle("edge", n < 0.04 || n > 0.96);
};
const pos = () => (matchMedia("(max-width:780px)").matches ? 0.353 : 0.554);
split(pos());
if (!reduce.matches) {
  split(0.775);
  // Wait for the two background images. A slow first load must not override a user's drag.
  addEventListener("load", () => {
    setTimeout(() => {
      if (hero.classList.contains("touched")) return;
      hero.style.setProperty("--dur", "1.55s");
      split(pos());
    }, 310);
  }, { once: true });
}
drag(slider, (n) => {
  hero.style.setProperty("--dur", "0s");
  hero.classList.add("touched");
  split(n);
});
matchMedia("(max-width:780px)").addEventListener("change", () => {
  if (!hero.classList.contains("touched")) split(pos());
});
const glints = one(".glints");
for (let i = 0; i < 23; i++) {
  const a = document.createElement("i");
  a.style.cssText =
    "top:" +
    (81 + ((i * 2.417) % 17)) +
    "%;left:" +
    ((i * 19.741) % 98) +
    "%;width:" +
    (13 + ((i * 7) % 24)) +
    "px;--t:" +
    (3.8 + i * 0.213) +
    "s;--a:-" +
    ((i * 4.33) % 5.7) +
    "s";
  glints.append(a);
}
new IntersectionObserver(([entry]) => {
  for (const el of glints.children) el.style.animationPlayState = entry.isIntersecting ? "running" : "paused";
}).observe(hero);
