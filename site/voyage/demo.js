const main = one("#example"),
  stage = one(".stage"),
  work = one(".work"),
  modal = one("#viewer"),
  media = one("#media");
const query = one(".ask p"),
  answer = one(".answer p"),
  activity = one(".activity span"),
  chat = one(".chat");
const tabs = all(".topics button"),
  inputs = [one("input", stage), one(".timebar input")],
  models = one(".model-row select");
const race = one(".race-window"),
  sheet = one(".sheet"),
  sketch = one(".sketch"),
  pet = one(".pet");
const run = one("#play"),
  dl = one("#deliver"),
  choices = one(".choices"),
  clock = one("#clock");
const both = all(".chart"),
  gapPlot = one(".gap");
const meta = [
  {
    title: "一句话，<br>回放整场比赛。",
    ask: "把航迹.csv 做成比赛回放，我想拖着看红帆怎么反超。",
    doing: "读取航迹.csv",
    build: "编写离线回放",
    done: "已生成比赛回放",
    reply: "打开回放，拖到第 40 秒。两艘船刚好齐平，再过 10 秒，红帆就领先了 25 米。",
    file: "双帆追逐赛 · 60 秒",
    asset: "回放.html",
    download: "保存回放",
    shot: "project",
    caption: "项目对话与文件预览",
    options: ["起航", "两船齐平", "冲线"],
    time: 14,
  },
  {
    title: "继续写代码，<br>另开侧聊。",
    ask: "回放页还在写。你帮我算算，哪 10 秒红帆追得最快？",
    doing: "侧聊读取航迹.csv",
    build: "比较每 10 秒的相对距离",
    done: "侧聊已算出结果",
    reply: "第 40 到 50 秒。红帆前进 68 米，蓝帆前进 43 米，差距一下拉开了 25 米。",
    file: "侧聊 · 分段分析",
    asset: "航迹.csv",
    download: "保存航迹",
    shot: "side",
    caption: "栖舟 · 主对话与只读侧聊",
    options: ["看差距", "看追平", "看反超"],
    time: 12,
  },
  {
    title: "把航迹做成<br>Excel 赛报。",
    ask: "@办公 把航迹整理成 Excel 赛报，画出两船的距离变化，保留原始数据。",
    doing: "读取 61 条航迹",
    build: "写入工作表，绘制折线图",
    done: "已生成赛报.xlsx",
    reply: "第 60 秒，红帆领先 38 米。赛报里有逐秒数据和对比图，可以直接打开核对。",
    file: "栖舟杯 · 双帆追逐赛",
    asset: "赛报.xlsx",
    download: "保存 Excel",
    shot: "project",
    caption: "栖舟 · 工作台与项目文件",
    options: ["逐秒数据", "生成图表", "查看赛报"],
    time: 11,
  },
  {
    title: "圈出你想<br>修改的地方。",
    ask: "只改我圈出的前帆，换成橙红色。保留白帆上的标志。",
    doing: "打开帆船草图",
    build: "按标注修改帆色",
    done: "已更新海报",
    reply: "前帆改成了橙红色。船身和白帆上的标志都没动。",
    file: "海报 · 前帆配色",
    download: "保存海报",
    shot: "sketch",
    caption: "栖舟 · 草图标注",
    options: ["橙红", "孔雀绿", "靛蓝"],
    time: 9,
  },
  {
    title: "任务完成，<br>海鹦抬头。",
    ask: "让海鹦陪我写代码。开工就敲键盘，任务完成后抬头提醒我。",
    doing: "工坊编排中",
    build: "执行中 · 敲键盘",
    done: "已完成 · 抬头提醒",
    reply: "解压后，把三个 GIF 拖进桌宠工坊，就能试播和编排这套动作。",
    file: "海鹦 · 自定义动作",
    asset: "海鹦动作.zip",
    download: "下载 GIF",
    shot: "workshop",
    caption: "栖舟 · 桌宠工坊",
    options: ["待机", "敲键盘", "抬头提醒"],
    time: 9,
  },
];
const colors = ["#ff5529", "#02b998", "#5d6bff"];
const fractions = [
  [0.24, 0.24 + (0.76 * 40) / 60, 1],
  [0.24 + (0.76 * 20) / 60, 0.24 + (0.76 * 40) / 60, 0.24 + (0.76 * 50) / 60],
  [0.19, 0.57, 1],
  [],
  [0.14, 0.52, 0.91],
];
const sceneTimes = [0.747, 1, 1, 0.545, 0.53];
let scene = 0,
  dye = 0,
  p = 0,
  playing = false,
  frame = 0,
  last = 0,
  visible = false,
  interacted = false,
  entered = false;
let restorePlay = false,
  modalSlot = null,
  playAttempt = 0;
const modelsList = ["GPT", "Claude", "DeepSeek", "Gemini"];
for (const name of modelsList) models.add(new Option(name, name));
const modelFor = [0, 2, 0, 1, 0];
function chooseModel() {
  modelFor[scene] = models.selectedIndex;
  one(".model-row label span").textContent = (scene === 1 ? "侧聊 · " : "示例 · ") + models.value;
}
models.onchange = () => {
  chooseModel();
  interacted = true;
  if (reduce.matches) jump(1);
  else {
    jump(0);
    start();
  }
};
both.forEach(makePlot);
makeGap(gapPlot);
const raw = one(".raw");
for (const row of [["秒", "红帆 / 米", "蓝帆 / 米"], ...tracks]) {
  const el = document.createElement("div");
  for (const v of row) {
    const cell = document.createElement("span");
    cell.textContent = v;
    el.append(cell);
  }
  raw.append(el);
}
function puffin(n) {
  const workTime = clamp((n - 0.26) / 0.06) * clamp((0.765 - n) / 0.07);
  const lift = clamp((n - 0.705) / 0.102);
  const typed = Math.sin(n * 139),
    wave = Math.sin(n * 22);
  one("#pbody").style.transform =
    "translateY(" + ((1 - workTime) * wave * 1.7 - workTime * 2 * typed - 5 * lift) + "px)";
  one("#phead").style.transform =
    "rotate(" + (workTime * (12 + 1.8 * wave) - lift * 21 + wave * 1.3) + "deg)";
  one("#pwing").style.transform = "rotate(" + (-workTime * (7 + 7 * typed) - lift * 18) + "deg)";
  one("#pback").style.transform = "rotate(" + (-workTime * (3 - 8 * typed) - lift * 51) + "deg)";
  const blink = (n > 0.168 && n < 0.189) || (n > 0.49 && n < 0.507) || (n > 0.744 && n < 0.768);
  one("#pshut").style.opacity = blink ? 1 : 0;
  one("#peye").style.transform = blink ? "scaleY(.03)" : "none";
  one("#pnotes").style.opacity = lift;
  one("#pnotes").style.transform = "translateY(" + -16 * lift + "px) scale(" + (lift + 0.1 * wave) + ")";
  one(".state").textContent = n < 0.27 ? "待机" : n < 0.75 ? "执行中" : "已完成";
}
function stageAt(n) {
  const q = clamp((n - 0.24) / 0.76);
  const nTrace = scene === 3 ? clamp((n - 0.2) / 0.76) : n;
  stage.style.setProperty("--part", 100 * nTrace + "%");
  stage.classList.toggle("end", nTrace < 0.055 || nTrace > 0.945);
  if (scene < 2) {
    race.hidden = scene === 1;
    both[0].hidden = scene === 1 || n >= 0.24;
    gapPlot.hidden = scene !== 1;
    if (scene === 0) {
      race.style.setProperty("--reveal", 100 * clamp((n - 0.105) / 0.134) + "%");
      raceAt(q * 60);
      if (!both[0].hidden) plotAt(both[0], 1);
    } else {
      gapAt(gapPlot, q);
    }
  } else if (scene === 2) {
    const reveal = clamp((n - 0.27) / 0.43);
    sheet.style.setProperty("--reveal", 100 * reveal + "%");
    plotAt(both[1], clamp((n - 0.27) / 0.47));
    one(".summary").textContent = n >= 0.7 ? "第 40 秒追平　·　第 60 秒领先 38 米" : "";
  } else if (scene === 3) {
    sketch.style.setProperty("--dye", colors[dye]);
    sketch.style.setProperty("--pen", 1 - clamp(n / 0.19));
    sketch.style.setProperty("--reveal", 100 * clamp((n - 0.2) / 0.76) + "%");
  } else puffin(n);
}
function sentence(el, txt, n) {
  const length = Math.round(clamp(n) * txt.length);
  const segment = txt.slice(0, length);
  if (el.textContent !== segment) el.textContent = segment;
  el.classList.toggle("typing", length > 0 && length < txt.length);
}
function render(n) {
  p = clamp(n);
  const item = meta[scene];
  const val = Math.round(p * 1000);
  const finish = [0.29, 0.68, 0.68, 0.69, 0.75][scene];
  const format = (secs) => "0:" + String(secs).padStart(2, "0");
  const time = format(Math.round(item.time * p));
  for (const input of inputs) {
    input.value = input === inputs[0] && scene === 3 ? Math.round(1000 * clamp((p - 0.2) / 0.76)) : val;
    input.setAttribute("aria-valuetext", time + " / " + format(item.time));
  }
  one(".timebar").style.setProperty("--part", p * 100 + "%");
  clock.textContent = time + " / " + format(item.time);
  const edit = (t) => (scene === 3 ? t.replace("橙红", meta[3].options[dye]) : t);
  sentence(query, edit(item.ask), (p + 0.028) / 0.2);
  const status = p < 0.172 ? "" : p < 0.236 ? item.doing : p < finish ? item.build : item.done;
  activity.textContent = status;
  one(".answer").style.visibility = status ? "visible" : "hidden";
  chat.classList.toggle("completed", p >= finish);
  sentence(answer, edit(item.reply), (p - finish) / Math.min(0.245, (1 - finish) * 0.79));
  stageAt(p);
  all("button", choices).forEach((b, i) => {
    const active = scene === 3 ? i === dye : Math.abs(fractions[scene][i] - p) < 0.005;
    b.setAttribute("aria-pressed", String(active));
  });
}
function icon() {
  const state = playing ? ["pause", "暂停"] : p >= 1 ? ["rewind", "重播"] : ["play-symbol", "播放"];
  one("use", run).setAttribute("href", "#" + state[0]);
  run.setAttribute("aria-label", state[1]);
  chat.classList.toggle("paused", !playing);
}
function halt() {
  cancelAnimationFrame(frame);
  playing = false;
  icon();
}
function tick(now) {
  if (!playing) return;
  const delta = Math.max(0, now - last);
  last = now;
  render(p + delta / (1000 * meta[scene].time));
  if (p >= 1) halt();
  else frame = requestAnimationFrame(tick);
}
function start() {
  if (playing) return;
  if (p >= 1) render(0);
  last = performance.now();
  playing = true;
  icon();
  frame = requestAnimationFrame(tick);
}
function jump(t) {
  interacted = true;
  halt();
  render(t);
  icon();
}
function selectAsset() {
  const item = meta[scene];
  const key = scene === 3 ? "3-" + dye : scene;
  dl.download = scene === 3 ? "前帆-" + item.options[dye] + ".jpg" : item.asset;
  dl.title = dl.download;
  dl.href = one('template[data-output="' + key + '"]').dataset.href;
  one("span", dl).textContent = item.download;
}
function select(i, animate = true) {
  halt();
  scene = i;
  const item = meta[i];
  main.dataset.scene = i;
  main.setAttribute("aria-labelledby", tabs[i].id);
  for (const [idx, b] of tabs.entries()) {
    b.setAttribute("aria-selected", String(i === idx));
    b.tabIndex = i === idx ? 0 : -1;
  }
  one("h2", main).innerHTML = item.title;
  models.selectedIndex = modelFor[i];
  chooseModel();
  one(".panel-title>span").textContent = item.file;
  selectAsset();
  for (const [idx, s] of all(".scene").entries()) s.hidden = idx !== Math.max(0, i - 1);
  choices.replaceChildren();
  for (const [k, name] of item.options.entries()) {
    const b = document.createElement("button");
    if (scene === 3) {
      const swatch = document.createElement("b");
      swatch.style.setProperty("--dye", colors[k]);
      b.append(swatch);
    }
    b.append(name);
    b.onclick = () => {
      if (scene === 3) {
        dye = k;
        selectAsset();
        jump(1);
      } else jump(fractions[scene][k]);
    };
    choices.append(b);
  }
  render(animate && !reduce.matches ? 0.015 : sceneTimes[i]);
  if (animate && !reduce.matches) start();
  else icon();
}
function choose(i) {
  interacted = true;
  if (i !== scene) select(i);
}
tabs.forEach((b, i) => {
  b.onclick = () => choose(i);
  b.onkeydown = (e) => {
    const next = {
      ArrowRight: (i + 1) % tabs.length,
      ArrowLeft: (i + tabs.length - 1) % tabs.length,
      Home: 0,
      End: tabs.length - 1,
    }[e.key];
    if (next != null) {
      e.preventDefault();
      choose(next);
      tabs[next].focus({ preventScroll: true });
    }
  };
});
drag(inputs[0], (value) => jump(scene === 3 ? 0.2 + value * 0.76 : value));
drag(inputs[1], jump);
run.onclick = () => {
  interacted = true;
  if (playing) halt();
  else start();
};
function pauseAway() {
  if (document.hidden || (!visible && !modalSlot)) halt();
}
document.addEventListener("visibilitychange", pauseAway);
reduce.addEventListener("change", () => {
  if (reduce.matches) halt();
});
select(0, false);
new IntersectionObserver(
  ([entry]) => {
    visible = entry.intersectionRatio >= 0.42;
    if (!visible) {
      pauseAway();
      return;
    }
    if (!interacted && !entered && !reduce.matches && !modal.open) {
      entered = true;
      render(0.041);
      start();
    }
  },
  { threshold: 0.42 },
).observe(stage);

function show(kind) {
  const shot = one("img", media),
    movie = one("video", media);
  const item = meta[scene];
  restorePlay = playing;
  halt();
  const fallback = one("a", media);
  fallback.hidden = true;
  shot.hidden = kind !== "shot";
  movie.hidden = kind !== "film";
  if (kind === "shot" || kind === "models") {
    shot.hidden = false;
    shot.src = one('template[data-img="' + (kind === "models" ? "channels" : item.shot) + '"]').dataset.href;
    shot.alt = kind === "models" ? "栖舟 · 一个渠道添加多个模型" : item.caption;
  }
  if (kind === "expand") {
    modalSlot = document.createElement("div");
    modalSlot.style.height = work.offsetHeight + "px";
    work.replaceWith(modalSlot);
    media.append(work);
  }
  one(".dialog-head span").textContent =
    kind === "expand" ? item.file : kind === "film" ? "栖舟 · 草图与侧聊演示" : shot.alt;
  modal.showModal();
  if (kind === "film") {
    movie.currentTime = 0;
    const attempt = ++playAttempt;
    movie.play().catch((error) => {
      if (error.name === "AbortError" || attempt !== playAttempt || !modal.open || movie.hidden) return;
      movie.hidden = true;
      fallback.hidden = false;
    });
  }
}
all("[data-movie]").forEach((b) => (b.onclick = () => show("film")));
one(".shot").onclick = () => show("shot");
one(".providers").onclick = () => show("models");
one("#open").onclick = () => show("expand");
one("button", modal).onclick = () => modal.close();
const group = one("#qq-group");
const copyNumber = one(".group-number button", group);
one('[aria-controls="qq-group"]').onclick = () => {
  copyNumber.textContent = "复制群号";
  group.showModal();
};
one(".group-heading button", group).onclick = () => group.close();
async function copyText(source, label) {
  try {
    await navigator.clipboard.writeText(source.textContent);
    if (!source.closest("[hidden], dialog:not([open])")) label.textContent = "已复制";
  } catch {
    if (source.closest("[hidden], dialog:not([open])")) return;
    document.getSelection().selectAllChildren(source);
    label.textContent = "请手动复制";
  }
}
copyNumber.onclick = () => copyText(one(".group-number b", group), copyNumber);
for (const dialog of [modal, group]) {
  dialog.onclick = (e) => {
    if (e.target === dialog) dialog.close();
  };
}
modal.onclose = () => {
  playAttempt++;
  const movie = one("video", media);
  movie.pause();
  if (modalSlot) {
    halt();
    modalSlot.replaceWith(work);
    modalSlot = null;
    one("#open").focus({ preventScroll: true });
  } else if (restorePlay && visible && !document.hidden && !reduce.matches) start();
};

const skillIndex = one(".skill-index");
const copyPrompt = one(".copy-prompt");
const copyLabel = one("span", copyPrompt);
function showSkill(input) {
  const id = input.getAttribute("aria-controls");
  for (const article of all(".skill-page article")) article.hidden = article.id !== id;
  copyLabel.textContent = "复制提问";
}
skillIndex.onchange = (event) => showSkill(event.target);
showSkill(one("input:checked", skillIndex));
copyPrompt.onclick = () => copyText(one(".skill-page article:not([hidden]) p"), copyLabel);
