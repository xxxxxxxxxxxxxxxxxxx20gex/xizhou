import { screenshot } from './screenshot.mjs';
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const module = await import(pathToFileURL(process.argv[2]).href);
const { chromium } = module.default ?? module;
const browser = await chromium.launch({ executablePath: process.argv[3], headless: true });

try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/composer-layout-check", (route) => route.fulfill({ contentType: "text/html", body: `<!doctype html><html><head><meta charset="utf-8"><style>
    .fixture-center { position: absolute; bottom: 0; width: calc(100% - 536px); margin-left: 248px; }
    @media (max-width: 1179px) { .fixture-center { width: calc(100% - 248px); } }
  </style></head><body><div id="root"></div><script type="module">
    import RefreshRuntime from "/@react-refresh";
    RefreshRuntime.injectIntoGlobalHook(window);
    window.$RefreshReg$ = () => {};
    window.$RefreshSig$ = () => (type) => type;
    window.__vite_plugin_react_preamble_installed__ = true;
    await import("/@vite/client");
    const {default: React} = await import("/node_modules/.vite/deps/react.js");
    const {default: ReactDOM} = await import("/node_modules/.vite/deps/react-dom_client.js");
    await import("/src/styles/tokens.css");
    await import("/src/App.css");
    const {ComposerGoalStatus} = await import("/src/features/composer/ComposerGoalStatus.tsx");
    const {GoalEditor} = await import("/src/features/composer/GoalEditor.tsx");
    const {RuntimeNoticeBanner} = await import("/src/features/runtime/RuntimeNoticeBanner.tsx");
    const {RuntimeNoticeStore} = await import("/src/features/runtime/runtimeNoticeStore.ts");
    const {TransientNotice} = await import("/src/shared/TransientNotice.tsx");
    const {QueuedMessageList} = await import("/src/features/composer/QueuedMessageList.tsx");
    const {ComposerInput} = await import("/src/features/composer/ComposerInput.tsx");
    function DraftText({inputRef}) {
      const [text,setText] = React.useState("");
      const [skills,setSkills] = React.useState([]);
      window.insertPlugin = () => setSkills([{type:"mention",name:"xizhou-office",label:"栖舟办公",path:"plugin://xizhou-office@xizhou-builtin",offset:text.length}]);
      window.insertSkill = () => setSkills([{name:"audit",label:"项目文档质量治理规范",path:"audit",offset:text.length}]);
      window.currentDraft = text;
      return React.createElement(ComposerInput,{inputRef,value:text,skills,placeholder:"输入下一条消息，当前回答完成后发送…",
        onChange:(value,items)=>{setText(value);if(items)setSkills(items)},onKeyDown:()=>{}});
    }
    const {ComposerAddMenu} = await import("/src/features/composer/ComposerAddMenu.tsx");
    const {PermissionModeSelector} = await import("/src/features/approvals/PermissionModeSelector.tsx");
    const {SendModeControl} = await import("/src/features/composer/SendModeControl.tsx");
    const {ContextUsageControl} = await import("/src/features/threads/ContextUsageControl.tsx");
    function TaskControls() {
      const [hasDraft, setDraft] = React.useState(false);
      window.setDraft = setDraft;
      return React.createElement(SendModeControl,{canSteer:true,hasDraft,running:true,executing:true,
        onQueue:()=>setDraft(false),onSteer:()=>{window.guided=true},onInterrupt:()=>{window.interrupted=true}});
    }
    const {ComposerResizeHandle} = await import("/src/features/composer/ComposerResizeHandle.tsx");
    const {AttachmentGallery} = await import("/src/features/attachments/AttachmentGallery.tsx");
    function DraftAttachments() {
      const [images,setImages] = React.useState([]);
      const [files,setFiles] = React.useState([]);
      window.showAttachments = () => {
        setImages([{name:'样图.svg',url:thumbnail}]);
        setFiles([{name:'测试报告'.repeat(10)+'.md',path:'fixture.md'}]);
      };
      return React.createElement(AttachmentGallery,{images,files,readFile:async()=>'',
        onRemoveImage:()=>setImages([]),onRemoveFile:()=>setFiles([])});
    }
    const {WorkspaceSelector} = await import("/src/features/workspaces/WorkspaceSelector.tsx");
    const thumbnail = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="#292d2e"/><path d="M4 23L12 11L19 19L24 13L29 23" fill="none" stroke="#b8d957"/></svg>');
    const queued = Array.from({length:6},(_,i)=>({id:String(i),serverId:"q"+i,text:i===0?"请参考这张图优化输入区域":"请检查最近的界面改动，统一按钮、提示和列表的大小比例，同时保留现有的消息和附件内容，并检查不同窗口尺寸下长消息截断和操作按钮的稳定布局",mentions:[],images:i===0?[{name:"参考图.svg",url:thumbnail}]:[]}));
    queued[2].addFailure = "unknown";
    queued[3].addFailure = "rejected";
    const store = new RuntimeNoticeStore();
    store.push({kind:"warning",destination:"runtime",title:"运行环境提示",message:"检查当前项目的运行环境和权限设置"});
    const goal = {threadId:"thread-1",objective:"检查文档记录，确认最新内容，并逐项处理需要修复的问题；随后检查所有相关项目，逐项记录和处理还需要修复的问题",status:"active",tokenBudget:null,tokensUsed:0,timeUsedSeconds:131,createdAt:1,updatedAt:1};
    function GoalFixture() {
      const [current, setGoal] = React.useState(goal);
      const [open, setOpen] = React.useState(false);
      const editorRef = React.useRef(null);
      React.useLayoutEffect(()=>{if (open) editorRef.current.focus();},[open]);
      return React.createElement(React.Fragment, null,
        React.createElement(ComposerGoalStatus, {goal:current, onEdit:()=>setOpen(true), editing:open,
          onToggle:()=>setGoal({...current,status:current.status==="paused"?"active":"paused"}),onClear:()=>{window.__cleared=true;}}),
        React.createElement("aside",{hidden:!open,className:"inspector panel inspector-goal",
          style:{position:"fixed",display:open?"grid":"none",right:0,top:0,height:"100vh",width:288,zIndex:10}},
          React.createElement(GoalEditor,{goal:current,editing:open,editorRef,onHide:()=>setOpen(false),onClose:()=>setOpen(false),
            onSave:async change=>setGoal({...current,...change})})));
    }
    const {EffortPicker} = await import("/src/features/models/EffortPicker.tsx");
    function Efforts() {
      const [reasoningEffort,setEffort] = React.useState("medium");
      const id = "gpt-6.3-astra";
      const model = {modelId:id, reasoningEffort, route:{originalId:id,provider:"xz-test",channelId:"test",protocol:"responses"}};
      const settings = {channels:[{id:"test",catalog:{kind:"vendorDefault"}}]};
      const loadMetadata = async () => [{id,model:id,serviceTiers:[],
        supportedReasoningEfforts:["low","medium","high","xhigh","max","ultra","persistent"].map(reasoningEffort=>({reasoningEffort}))}];
      return React.createElement(EffortPicker,{model,settings,loadMetadata,onOpen:()=>{},onApply:async next=>{setEffort(next);return true;}});
    }
    function ContextMeter() {
      const [usage,setUsage]=React.useState(null);
      window.setUsage=setUsage;
      return React.createElement(ContextUsageControl,{usage,running:true,onCompact:async()=>{}});
    }
    function Fixture() { const [editing,onEditing]=React.useState(null); const inputRef=React.useRef(null); const [path,setPath]=React.useState(null); window.setProjectPath=setPath; return React.createElement("div",{className:"fixture-center"},React.createElement("div",{className:"composer-wrap"},
      React.createElement(WorkspaceSelector,{path,disabled:false,onChange:setPath,onError:()=>{}}),
      React.createElement(RuntimeNoticeBanner,{store,onShowStatus:()=>{}}),
      React.createElement(TransientNotice,{message:"已保存当前任务的设置",tone:"success",onDismiss:()=>{}}),
      React.createElement(QueuedMessageList,{items:queued,editing,onEditing,onSave:async()=>{},onReorder:async(ids)=>{window.order=ids},running:true,canSteer:true,readFile:async()=>"",onEdit:()=>{},onSteer:async()=>{},onRemove:()=>{},onResume:()=>{},onError:()=>{}}),
      React.createElement(GoalFixture),
      React.createElement("div",{className:"composer"},
        React.createElement(ComposerResizeHandle,{inputRef}),
        React.createElement(DraftAttachments),
        React.createElement(DraftText,{inputRef}),
        React.createElement("div",{className:"composer-toolbar"},
          React.createElement("div",{className:"composer-tools"},
            React.createElement(ComposerAddMenu,{hasThread:true,running:true,onSelectPaths:()=>{},onCommand:()=>{},onError:()=>{},onOpen:()=>{}}),
            React.createElement(PermissionModeSelector,{folderCount:2,loadProfiles:async()=>[":read-only",":workspace",":danger-full-access"].map(id=>({id,allowed:true})),onError:console.error,value:"workspace",reviewer:"user",onChange:()=>{},onReviewerChange:()=>{}}),
            React.createElement(ContextMeter)),
          React.createElement("div",{className:"composer-actions"},
            React.createElement("div",{className:"model-picker-anchor"},React.createElement("button",{className:"model-button"},React.createElement("span",null,"gpt-6.3-astra"),"⌄"),React.createElement(Efforts)),
            React.createElement(TaskControls)))))); }
    ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(Fixture));
  </script></body></html>` }));

  for (const [width, height] of [[1440, 900], [1280, 780], [1024, 720], [900, 700]]) {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`http://127.0.0.1:${process.argv[4] ?? 1435}/composer-layout-check`);
    const strip = page.locator(".composer-goal-status");
    await strip.waitFor();
    const selector=page.locator('.composer-workspace-selector');
    const projectButton=page.locator('.composer-workspace-button');
    for (const theme of ['light','dark']) {
      await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);
      await page.evaluate(() => document.activeElement.blur());
      const composer = page.locator(".composer");
      const geometry = await composer.boundingBox();
      const resting = await composer.evaluate(el => {
        const css = getComputedStyle(el);
        return { border: css.borderColor, fill: css.backgroundColor, shadow: css.boxShadow };
      });
      assert.notEqual(resting.border, resting.fill);
      assert.notEqual(resting.shadow, "none");
      await page.locator(".composer-input").focus();
      assert.notEqual(await composer.evaluate(el => getComputedStyle(el).borderColor), resting.border);
      assert.deepEqual(await composer.boundingBox(), geometry);
      await page.locator(".permission-trigger").click();
      const permission = page.locator(".permission-menu");
      await permission.getByText(/全部 2 个来源目录/).waitFor();
      assert(await permission.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().top > 0));
      assert.deepEqual(await composer.boundingBox(), geometry);
      await screenshot(page, `workspace-scope-${theme}-${width}.png`);
      await page.keyboard.press("Escape");
      const effort = page.locator(".effort-trigger");
      const start = await effort.boundingBox();
      await effort.click();
      const panel = page.locator(".effort-popup");
      await panel.getByText("当前对话").waitFor();
      assert.equal(await panel.locator(".effort-labels button").count(),8);
      assert(await panel.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().top > 0));
      assert.deepEqual(await effort.boundingBox(), start);
      await page.mouse.move(0,0);
      await screenshot(page, `quick-effort-${theme}-${width}.png`);
      await panel.getByTitle("xhigh").click();
      assert.equal(await panel.getByTitle("xhigh").getAttribute("aria-pressed"), "true");
      assert.equal(await effort.textContent(),"极高");
      assert.deepEqual(await effort.boundingBox(), start);
      await panel.getByTitle("medium").click();
      assert.equal(await panel.getByTitle("medium").getAttribute("aria-pressed"), "true");
      await page.locator(".composer-input").click({ position: { x: 12, y: 12 } });
      assert.equal(await panel.count(), 0);
      assert(await page.locator(".composer-input").evaluate(el => el === document.activeElement));
      assert.deepEqual(await composer.boundingBox(), geometry);
      const handles = page.locator(".queue-grip");
      await handles.nth(1).press("Alt+ArrowUp");
      assert.deepEqual(await page.evaluate(()=>window.order),["q1","q0","q4","q5"]);
      assert(await handles.nth(1).evaluate(el=>el === document.activeElement));
      await page.evaluate(()=>window.order=null);
      const first=await handles.first().boundingBox(), second=await handles.nth(1).boundingBox();
      await page.mouse.move(first.x+6,first.y+6);
      await page.mouse.down();
      await page.mouse.move(second.x+6,second.y+16,{steps:4});
      await page.mouse.up();
      assert.deepEqual(await page.evaluate(()=>window.order),["q1","q0","q4","q5"]);
      await page.getByRole('button',{name:/消息操作/}).first().click();
      await page.getByRole("menuitem",{name:"编辑消息"}).click();
      await page.getByLabel("编辑待发内容").fill("调整待发消息");
      await page.getByRole("button",{name:"保存",exact:true}).click();
      await page.getByLabel("编辑待发内容").waitFor({state:"hidden"});
      await strip.locator(".goal-summary").click();
      const editor = page.getByRole('region',{name:'编辑目标'});
      await editor.waitFor();
      assert(await editor.evaluate(el=>el.scrollWidth<=el.clientWidth && el.getBoundingClientRect().bottom<=innerHeight));
      assert(await editor.getByLabel("目标内容").evaluate(el=>el===document.activeElement));
      assert.equal(await page.locator("dialog[open]").count(),0);
      await editor.getByRole("button",{name:/预算/}).click();
      await editor.getByLabel("Token 预算").fill("0");
      assert(await editor.getByRole("button",{name:"保存",exact:true}).isDisabled());
      await editor.getByLabel("Token 预算").fill("16000");
      await page.keyboard.press("Control+s");
      await editor.getByText("0 / 16,000 Token").waitFor();
      await editor.getByLabel("目标内容").fill("不提交的临时目标");
      await editor.getByRole("button",{name:"撤销更改"}).click();
      await editor.getByLabel("目标内容").focus();
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
      await editor.waitFor({state:"hidden"});
      await strip.getByRole("button",{name:"暂停目标"}).click();
      await strip.getByRole("button",{name:"继续目标"}).click();
      await strip.getByRole("button",{name:"清除当前目标"}).click();
      await page.keyboard.press("Escape");
      await strip.getByRole("group",{name:"确认清除目标"}).waitFor({state:"hidden"});
      await page.evaluate(()=>window.setProjectPath(null));
      await page.getByRole('button',{name:'选择项目',exact:true}).waitFor();
      assert((await selector.boundingBox()).width<150,'empty project selector stretches across the composer');
      const before=await projectButton.boundingBox();
      await projectButton.hover();
      assert.deepEqual(await projectButton.boundingBox(),before,'hover changes project button geometry');
      await page.keyboard.press('Tab');
      await projectButton.focus();
      assert.equal(await projectButton.evaluate(el=>getComputedStyle(el).outlineStyle),'solid');
      await projectButton.blur();
      await page.evaluate(()=>window.setProjectPath('D:/'+ '项目名称很长'.repeat(20)));
      await page.getByRole('button',{name:'取消自定义项目'}).waitFor();
      assert((await selector.boundingBox()).width<=380);
      assert(await projectButton.locator('span').evaluate(el=>el.scrollWidth>el.clientWidth));
      assert(await selector.evaluate(el=>el.scrollWidth<=el.clientWidth));
      await page.getByRole('button',{name:'取消自定义项目'}).click();
      const stop = page.getByRole('button',{name:'停止任务'});
      const queue = page.getByRole('button',{name:'排队发送'});
      const beforeStop = await stop.boundingBox();
      const orbit = stop.locator('.task-orbit rect');
      assert.equal(await orbit.evaluate(el=>getComputedStyle(el).animationName),'task-orbit');
      const offset = await orbit.evaluate(el=>getComputedStyle(el).strokeDashoffset);
      await page.waitForFunction(initial => getComputedStyle(document.querySelector('.task-orbit rect')).strokeDashoffset !== initial, offset, {timeout:2000});
      await page.locator('.composer-input').fill('也看看和现有工作台怎么集成。');
      await page.evaluate(()=>window.setDraft(true));
      await queue.hover();
      assert.deepEqual(await stop.boundingBox(), beforeStop);
      const choices = page.getByRole('menu',{name:'发送方式'});
      const box = await choices.boundingBox();
      assert(box.y >= 0 && box.y+box.height <= (await composer.boundingBox()).y);
      await screenshot(page, `queue-${theme}-${width}.png`);
      await page.mouse.move(box.x+60,box.y+20,{steps:15});
      await choices.getByText('排队发送').click({timeout:2000});
      await queue.waitFor({state:'detached'});
      assert.deepEqual(await stop.boundingBox(), beforeStop);
      assert.equal(await page.evaluate(()=>!!(window.interrupted || window.guided)),false);
      const draft = page.locator('.composer-input');
      await draft.fill('输入框需要随列宽自动换行。'.repeat(8));
      const wide = await draft.evaluate(el => el.clientHeight);
      await composer.evaluate(el => { el.style.width = '320px'; });
      const narrow = await draft.evaluate(el => [el.clientHeight, el.scrollHeight]);
      assert(narrow[0] > wide && narrow[0] === narrow[1], 'draft should grow when the column narrows');
      await composer.evaluate(el => { el.style.width = ''; });
      assert.equal(await draft.evaluate(el => el.clientHeight), wide);
      await draft.fill('一行内容\n'.repeat(25));
      assert.equal(await draft.evaluate(el => el.clientHeight), 320);
      await draft.fill('');
      assert.equal(await draft.evaluate(el => el.clientHeight), 64);
      const usage = page.locator('.context-usage');
      await page.evaluate(()=>window.setUsage(null));
      await page.getByRole('button',{name:/暂无用量记录/}).waitFor();
      assert.equal(await usage.innerText(),'—');
      const beforeUsage = await composer.boundingBox();
      await page.evaluate(()=>window.setUsage({last:{totalTokens:12000},total:{totalTokens:85000},modelContextWindow:100000}));
      await page.getByRole('button',{name:/12,000 \/ 100,000 tokens/}).waitFor();
      assert.equal(await usage.innerText(),'12%');
      assert.deepEqual(await composer.boundingBox(),beforeUsage);
      await usage.hover();
      await page.getByRole('tooltip').filter({hasText:'85,000'}).waitFor({timeout:2000});
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    assert.equal(await strip.evaluate((element) => element.scrollWidth <= element.clientWidth), true);
    assert.equal(await page.locator(".composer-wrap").evaluate((element) => element.scrollWidth <= element.clientWidth), true);
    assert.equal(await strip.locator("strong").evaluate((element) => element.scrollWidth > element.clientWidth), true);
    assert.equal(await strip.locator("strong").getAttribute("title"), "检查文档记录，确认最新内容，并逐项处理需要修复的问题；随后检查所有相关项目，逐项记录和处理还需要修复的问题");
    assert.equal(await page.locator(".composer-goal-status strong").evaluate((element) => parseFloat(getComputedStyle(element).fontSize) >= 11), true);
    assert.equal(await page.getByText("2m 11s").count(), 1);
    await strip.locator("strong").click();
    await page.keyboard.press("Escape");
    assert.equal(await page.evaluate(() => window.__cleared ?? false), false);
    const clear = page.getByRole("button", { name: /清除当前目标/ });
    await page.keyboard.press('Tab');
    await clear.focus();
    assert.equal(await clear.evaluate((element) => getComputedStyle(element).outlineStyle), "solid");
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    assert.equal(await page.locator('.task-orbit rect').evaluate(el=>getComputedStyle(el).animationName),'task-orbit');
    await page.evaluate(()=>document.documentElement.toggleAttribute('data-animations-off',true));
    assert.equal(await clear.evaluate((element) => getComputedStyle(element).transitionDuration), "0s");
    await screenshot(page, `composer-${width}.png`);
    const list = page.locator(".queued-message-list");
    assert.equal(await list.getByText("恢复编辑").count(), 2);
    assert(await list.evaluate(el => el.scrollWidth <= el.clientWidth));
    assert.equal(await list.evaluate((el) => el.clientHeight), 160);
    assert.equal(await list.evaluate((el) => el.scrollHeight > el.clientHeight), true);
    assert.equal(await page.locator(".queued-message-row").first().evaluate((el) => el.getBoundingClientRect().height), 40);
    assert.equal(await page.locator(".queued-message-thumbnail").evaluate((el) => el.getBoundingClientRect().width), 32);
    assert.equal(await page.locator(".queued-message-text").nth(1).evaluate((el) => el.scrollWidth > el.clientWidth), true);
    const trigger = page.getByRole("button", {name:/消息操作/}).first();
    assert.equal(await trigger.evaluate((el) => el.getBoundingClientRect().height), 28);
    await trigger.click();
    const menu = page.getByRole("menu", {name:"待发送消息操作"});
    await menu.waitFor();
    assert.equal(await menu.evaluate((el) => el.parentElement === document.body), true);
    assert.equal(await menu.evaluate((el) => { const r=el.getBoundingClientRect(); return r.left>=0 && r.right<=innerWidth && r.bottom<=innerHeight; }), true);
    await screenshot(page, `composer-menu-${width}.png`);
    await page.keyboard.press("Escape");
    assert.equal(await menu.count(), 0);
    assert.equal(await trigger.evaluate((el) => el === document.activeElement), true);
    await trigger.click();
    await page.locator(".composer-input").click();
    assert.equal(await menu.count(), 0);
    const input = page.locator(".composer-input");
    const handle = page.getByRole("button", {name:"调整输入框高度"});
    const composerBefore = await page.locator(".composer").boundingBox();
    const toolbarBefore = await page.locator(".composer-toolbar").boundingBox();
    const inputBefore = await input.boundingBox();
    const grip = await handle.boundingBox();
    assert.ok(grip.y - composerBefore.y < 8);
    assert.ok(composerBefore.x + composerBefore.width - grip.x - grip.width < 8);
    assert.equal(await input.evaluate(el => getComputedStyle(el).resize), "none");
    assert.equal(await handle.evaluate(el => getComputedStyle(el).cursor), "ns-resize");
    await page.mouse.move(grip.x + 14, grip.y + 14);
    await page.mouse.down();
    await page.mouse.move(grip.x + 14, grip.y + 14 - 80, {steps:8});
    await page.waitForFunction(height => document.querySelector(".composer-input").getBoundingClientRect().height === height, inputBefore.height + 80);
    assert.equal(await input.evaluate(el => el.getBoundingClientRect().height), inputBefore.height + 80);
    assert.equal(await page.locator(".composer").evaluate(el => el.getBoundingClientRect().y), composerBefore.y - 80);
    assert.equal(await page.locator(".composer-toolbar").evaluate(el => el.getBoundingClientRect().y), toolbarBefore.y);
    await page.keyboard.press("Escape");
    await page.mouse.up();
    assert.equal(await input.evaluate(el => el.getBoundingClientRect().height), inputBefore.height);
    const multipleLines = '一行内容\n'.repeat(6);
    await input.fill(multipleLines);
    assert(await input.evaluate(el => el.clientHeight > 100 && el.clientHeight === el.scrollHeight),
      'cancelling a drag should restore automatic height');
    await input.fill('');
    await handle.focus();
    await page.keyboard.press("ArrowUp");
    assert.equal(await input.evaluate(el => el.getBoundingClientRect().height), inputBefore.height + 16);
    await input.fill(multipleLines);
    assert.equal(await input.evaluate(el => el.clientHeight), inputBefore.height + 16);
    await handle.press("ArrowDown");
    assert.equal(await input.evaluate(el => el.getBoundingClientRect().height), inputBefore.height);
    await input.fill('');
    await input.fill(multipleLines);
    assert(await input.evaluate(el => el.clientHeight > 100 && el.clientHeight === el.scrollHeight),
      'clearing a draft should release the manual height');
    await input.fill('');
    await page.mouse.move(grip.x + 14, grip.y + 14);
    await page.mouse.down();
    await page.mouse.move(grip.x + 14, grip.y - 350, {steps:8});
    await page.waitForFunction(() => document.querySelector(".composer-input").getBoundingClientRect().height === 320);
    assert.equal(await input.evaluate(el => el.getBoundingClientRect().height), 320);
    await page.mouse.move(grip.x + 14, grip.y + 50, {steps:8});
    await page.waitForFunction(() => document.querySelector(".composer-input").getBoundingClientRect().height === 64);
    assert.equal(await input.evaluate(el => el.getBoundingClientRect().height), 64);
    await page.mouse.up();
    await page.locator('.composer').evaluate(el=>el.style.width='320px');
    await page.locator('.composer-input').evaluate(el=>el.style.height='320px');
    await page.evaluate(()=>window.setDraft(true));
    await page.getByRole('button',{name:'排队发送'}).hover();
    assert.equal(await page.locator('.task-orbit rect').evaluate(el=>getComputedStyle(el).animationName),'none');
    assert(await page.locator('.composer').evaluate(el=>el.scrollWidth<=el.clientWidth));
    const steer = page.getByRole('menuitem',{name:/立即引导/});
    const steerBox = await steer.boundingBox();
    await page.mouse.move(steerBox.x+50,steerBox.y+15,{steps:25});
    assert(await steer.isVisible());
    await steer.click({timeout:2000});
    assert(await page.evaluate(()=>window.guided));
    await input.evaluate(el=>el.style.height='64px');
    for (const theme of ['light','dark']) {
      await page.evaluate(t=>{document.documentElement.dataset.theme=t;window.showAttachments()},theme);
      const gallery = page.locator('.composer .attachment-gallery');
      await gallery.waitFor();
      assert(await gallery.evaluate(el=>el.scrollWidth<=el.clientWidth));
      const remove = gallery.getByRole('button',{name:/^移除/});
      assert.equal(await remove.count(),2);
      for (const button of await remove.all()) {
        const target = await button.boundingBox(), icon = await button.locator('svg').boundingBox();
        assert.deepEqual([target.width,target.height,icon.width,icon.height],[24,24,12,12]);
      }
      await remove.first().click({position:{x:3,y:12}});
      await remove.last().press('Enter');
      assert.equal(await gallery.count(),0);
      assert.equal(await page.locator('.attachment-preview-dialog').count(),0);

      await input.focus();
      await page.evaluate(()=>window.insertPlugin());
      const plugin = page.getByRole("button",{name:"移除插件 栖舟办公"});
      await plugin.waitFor({timeout:2500});
      await page.keyboard.insertText("生成视频");
      assert.equal(await page.evaluate(()=>window.currentDraft),"生成视频");
      await plugin.click();
      assert.equal(await input.inputValue(),"生成视频");
      await input.fill("请用");
      await input.focus();
      await page.evaluate(()=>window.insertSkill());
      const token = page.getByRole("button",{name:"移除技能 项目文档质量治理规范"});
      await token.waitFor({timeout:2500});
      await page.keyboard.insertText("你好");
      assert.equal(await page.evaluate(()=>window.currentDraft),"请用你好");
      const editor = page.getByRole("textbox",{name:"任务内容"});
      assert(await editor.evaluate(el=>el.scrollWidth<=el.clientWidth));
      await page.keyboard.press("ArrowLeft");
      await page.keyboard.press("ArrowLeft");
      await page.keyboard.press("Backspace");
      assert.equal(await token.count(),0);
      assert.equal(await input.inputValue(),"请用你好");
      assert.equal(await input.evaluate(el=>el.selectionStart),2);
      await input.fill("");
    }
    assert.deepEqual(errors, []);
    console.log(`${width}x${height} passed`);
  }

} finally {
  await browser.close();
}
