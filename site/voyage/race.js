function readTrack(t) {
  const k = Math.min(Math.floor(t / 10), tracks.length - 2);
  const [sec, r, b] = tracks[k],
    next = tracks[k + 1];
  const q = (t - sec) / 10;
  return [r + (next[1] - r) * q, b + (next[2] - b) * q];
}
function raceAt(seconds) {
  const t = Math.round(seconds);
  const [r, b] = readTrack(t);
  const lead = +(r - b).toFixed(1);
  const label =
    t === 0 ? "出发" : !lead ? "两船齐平" : (lead > 0 ? "红帆" : "蓝帆") + "领先 " + Math.abs(lead) + " 米";
  const win = document.querySelector(".race-window");
  win.querySelector(".race-title b").textContent = "00:" + String(t).padStart(2, "0");
  if (t === 60) win.querySelector(".race-title b").textContent = "01:00";
  win.querySelector(".race-title span").textContent = label;
  for (const [color, dist, i] of [
    ["red", r, 1],
    ["blue", b, 2],
  ]) {
    const el = win.querySelector("." + color);
    const progress = readTrack(seconds)[i - 1];
    el.style.left = 13 + (progress / 300) * 74 + "%";
    el.style.transform =
      "translate(-50%, " +
      (Math.sin(seconds * 0.29 + i) * 1.4 - 100) +
      "%) rotate(" +
      Math.sin(seconds * 0.37 + i) * 1.3 +
      "deg)";
    win.querySelector(".distance span:nth-child(" + i + ")").textContent =
      (i === 1 ? "红帆  " : "蓝帆  ") + Number(dist.toFixed(1)) + " m";
  }
}
function makePlot(root) {
  const pts = tracks.map(([t, r, b]) => [t * 9 + 54, 269 - r * 0.7467, 269 - b * 0.7467]);
  const axis = (txt) =>
    '<text text-anchor="middle" font-size="16" fill="currentColor" stroke="none" ' + txt + "</text>";
  let s = '<svg aria-hidden="true" viewBox="0 0 620 334">';
  for (const val of [0, 75, 150, 225, 300]) {
    const y = 269 - val * 0.7467;
    s +=
      '<path opacity=".18" stroke-width="1" d="M54 ' +
      y +
      'h540"/>' +
      axis('x="25" y="' + (y + 6) + '">' + val);
  }
  for (const [x] of pts) s += axis('x="' + x + '" y="303">' + (x - 54) / 9 + "s");
  for (const [c, i] of [
    ["var(--cool)", 2],
    ["var(--red)", 1],
  ]) {
    s +=
      '<g stroke="' +
      c +
      '"><path class="plot" pathLength="1" stroke-dasharray="1" stroke-width="4.2" d="M' +
      pts.map((row) => row[0] + "," + row[i]).join("L") +
      '"/>';
    s +=
      pts
        .map(
          ([x, ...ys], idx) =>
            '<circle class="point" data-x="' +
            idx +
            '" cx="' +
            x +
            '" cy="' +
            ys[i - 1] +
            '" r="5" fill="' +
            c +
            '" stroke="var(--paper)" stroke-width="2"/>',
        )
        .join("") + "</g>";
  }
  s +=
    '<path class="at" stroke-dasharray="4 5" opacity=".5" d="M0 31V268"/><circle class="marker" r="9" fill="var(--paper)" stroke="var(--red)" stroke-width="4"/></svg>';
  root.innerHTML =
    '<div class="plot-label"><span>里程 / 米</span><span>红帆</span><span>蓝帆</span></div>' + s;
}
function plotAt(root, q) {
  const t = Math.round(q * 60);
  for (const p of root.querySelectorAll(".plot")) p.style.strokeDashoffset = 1 - q;
  for (const c of root.querySelectorAll(".point"))
    c.style.visibility = Number(c.dataset.x) <= q * 6 ? "visible" : "hidden";
  root.querySelector(".at").setAttribute("transform", "translate(" + (54 + 9 * t) + " 0)");
  const dot = root.querySelector(".marker");
  dot.setAttribute("cx", 54 + 9 * t);
  dot.setAttribute("cy", 269 - readTrack(t)[0] * 0.7467);
}
function makeGap(root) {
  const points = tracks.map(([t, r, b]) => [t * 8 + 43, 180 - (r - b) * 3.9]);
  const path = (a, b) =>
    "M" +
    points
      .slice(a, b)
      .map((p) => p.join(","))
      .join("L");
  let svg = '<svg viewBox="0 0 575 290" aria-hidden="true">';
  svg += '<path class="zero" d="M30 180H548"/><text x="41" y="167">齐平</text>';
  svg +=
    '<path data-blue pathLength="1" stroke-dasharray="1" d="' +
    path(0, 5) +
    '"/><path data-red pathLength="1" stroke-dasharray="1" d="' +
    path(4, 7) +
    '"/>';
  for (const [x, y] of points) {
    svg += '<text x="' + x + '" y="286" text-anchor="middle">' + (x - 43) / 8 + "s</text>";
    svg +=
      '<circle data-at="' +
      (x - 43) / 8 +
      '" cx="' +
      x +
      '" cy="' +
      y +
      '" r="4" stroke="none" fill="var(--text)"/>';
  }
  root.innerHTML =
    '<div><strong></strong><span class="when"></span></div>' + svg + '<circle class="mark" r="9"/></svg>';
}
function gapAt(root, q) {
  const t = Math.round(q * 60);
  const [r, b] = readTrack(t),
    gap = +(r - b).toFixed(1);
  root.querySelector("strong").textContent = gap
    ? (gap > 0 ? "红帆" : "蓝帆") + "领先 " + Math.abs(gap) + " 米"
    : t
      ? "两船齐平"
      : "起航";
  root.querySelector(".when").textContent = "第 " + t + " 秒";
  root.querySelector("[data-blue]").style.strokeDashoffset = 1 - Math.min(1, q * 1.5);
  root.querySelector("[data-red]").style.strokeDashoffset = 1 - Math.max(0, q * 3 - 2);
  const marker = root.querySelector(".mark");
  const [x, y] = readTrack(q * 60);
  marker.setAttribute("cx", 43 + q * 480);
  marker.setAttribute("cy", 180 - (x - y) * 3.9);
  for (const item of root.querySelectorAll("[data-at]"))
    item.style.visibility = t >= +item.dataset.at ? "visible" : "hidden";
}
