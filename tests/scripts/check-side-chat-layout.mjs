import { screenshot } from './screenshot.mjs';
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

// Real side-chat hook and panel, inert IPC fixture; no user history or API keys.
const { chromium } = await import(pathToFileURL(process.argv[2]).href);

async function checkComposerResize(page) {
  const input = page.getByRole('textbox');
  const form = page.locator('.side-chat-composer');
  const edge = form.getByRole('separator', { name: '调整输入框高度' });
  const footer = page.locator('.side-chat-composer-footer');
  const before = await form.boundingBox();
  const toolbar = await footer.boundingBox();
  async function drag(fraction, delta, cancel = false) {
    const rect = await form.boundingBox();
    const x = rect.x + rect.width * fraction;
    await page.mouse.move(x, rect.y);
    await page.mouse.down();
    await page.mouse.move(x, rect.y + delta, { steps: 4 });
    if (cancel) await page.keyboard.press('Escape');
    await page.mouse.up();
  }
  await drag(0.2, -48);
  assert.equal((await form.boundingBox()).y, before.y - 48, 'dragging the upper border up should raise it');
  assert.equal((await input.boundingBox()).height, 90);
  assert(await input.evaluate(el => el === document.activeElement), 'continue typing after dragging');
  assert.deepEqual(await footer.boundingBox(), toolbar);
  assert.equal(await input.evaluate(el => getComputedStyle(el).resize), 'none');
  assert.equal(await edge.evaluate(el => getComputedStyle(el).cursor), 'ns-resize');
  await drag(0.8, 24);
  assert.equal((await input.boundingBox()).height, 66);
  await drag(0.5, -48, true);
  assert.equal((await input.boundingBox()).height, 66);
  await drag(0.5, 100);
  assert.deepEqual(await form.boundingBox(), before);
  assert.equal(await edge.getAttribute('aria-valuenow'), '0');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('ArrowUp');
  assert.equal((await input.boundingBox()).height, 58);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Tab');
  assert(await input.evaluate(el => el === document.activeElement));
  await drag(0.5, -160);
  assert.equal((await input.boundingBox()).height, 120);
  assert.equal(await edge.getAttribute('aria-valuenow'), '100');
  assert.deepEqual(await footer.boundingBox(), toolbar);
  await page.getByRole('button', { name: '最大化侧边栏' }).click();
  await drag(0.9, 40);
  assert.equal((await input.boundingBox()).height, 80);
  await page.getByRole('button', { name: '恢复侧边栏宽度' }).click();
  await drag(0.1, -40);
  assert.deepEqual(await footer.boundingBox(), toolbar);
}

async function checkSideCommands(page, theme, width) {
  await page.getByRole("button", { name: "打开侧聊" }).click();
  await page.getByRole("button", { name: "恢复侧边栏宽度" }).click();
  const input = page.getByLabel("侧聊消息");
  const composer = page.locator(".side-chat-composer");
  async function checkMenu(selector) {
    const menu = composer.locator(selector);
    await menu.waitFor();
    assert(await menu.evaluate(el => {
      const a = el.getBoundingClientRect(), b = el.parentElement.getBoundingClientRect();
      return a.y > 85 && a.bottom < b.top && Math.abs(a.width - b.width) < 1 && el.scrollWidth <= el.clientWidth;
    }), selector + " should stay within the side panel above the editor");
  }
  await input.fill("/");
  await checkMenu(".slash-command-menu");
  assert.equal(await page.locator("#side-command-goal").count(), 0);
  assert.equal(await page.locator("#side-commands [role=option]").count(), 7);
  await screenshot(page.locator(".side-chat-panel"), `slash-${theme}-${width}.png`);
  await input.press("ArrowDown");
  assert.equal(await input.getAttribute("aria-activedescendant"), "side-command-plugins");
  await input.press("Escape");
  assert.equal(await input.inputValue(), "/");
  await input.fill("保留草稿 /");
  await page.locator("#side-command-mcp").click();
  assert.equal(await input.inputValue(), "保留草稿 ", "点击侧聊命令应该只移除末尾命令");
  await page.getByRole("region", { name: "可用 MCP 服务" }).waitFor();
  await page.keyboard.press("Escape");
  await input.fill("/plugins");
  await input.press("Enter");
  assert.equal(await page.evaluate(()=>window.managing), "");
  await input.fill("/mcp");
  await input.press("Enter");
  const mcp = page.getByRole("region", { name: "可用 MCP 服务" });
  await mcp.getByText("docs").waitFor();
  assert.equal(await mcp.getByRole("listitem").count(), 1);
  assert.equal(await mcp.locator('button,form').count(), 0);
  await input.click();
  await mcp.waitFor({state:"hidden"});
  await input.fill("@");
  await checkMenu(".file-mention-menu");
  await page.getByRole("option", { name: /README.md/ }).waitFor();
  assert.equal(await page.getByText("private-tools").count(), 0);
  await screenshot(page.locator(".side-chat-panel"), `mentions-${theme}-${width}.png`);
  await input.press("Enter");
  await page.getByRole("menuitem", { name: "添加文件夹" }).waitFor();
  await page.keyboard.press("Escape");
  await input.fill("@readme");
  await page.getByRole("option", { name: /README.md/ }).click();
  await input.press("Control+u");
  await page.getByRole("menuitem", { name: "添加文件", exact: true }).waitFor();
  await page.keyboard.press("Escape");
  await input.pressSequentially("/skills");
  await input.press("Enter");
  const search = page.getByPlaceholder("搜索技能或组合");
  await search.fill("分析报告");
  await page.locator(".skill-picker button[aria-pressed=false]").first().waitFor();
  await checkMenu(".skill-picker");
  await search.press("Enter");
  await page.locator(".skill-picker button[aria-pressed=true]").waitFor();
  await page.keyboard.press("Escape");
  assert(await input.evaluate(el => el === document.activeElement));
  await input.pressSequentially("@reports");
  await page.getByRole("option", { name: /reports/ }).click();
  await input.pressSequentially(" /plan");
  await input.press("Enter");
  await page.getByRole("button",{name:"退出计划模式"}).waitFor();
  await page.getByRole("button", { name: "新建侧聊" }).click();
  assert.equal(await composer.locator(".composer-reference").count(),0);
  assert.equal(await input.inputValue(), "");
  await page.getByRole("tablist").getByRole("tab").first().click();
  assert.equal(await composer.locator(".composer-reference").count(),2);
  await page.getByRole("button",{name:"退出计划模式"}).waitFor();
  await page.getByRole("button",{name:"发送",exact:true}).click();
  await page.getByRole("button",{name:"停止侧边聊天"}).waitFor();
  const {input: sent, threadId} = await page.evaluate(()=>window.sent);
  assert.equal(threadId, "side-7");
  assert(sent[0].text.includes("README.md"));
  assert.equal(sent[0].text_elements.length,1);
  assert(sent.some(item => item.type==="skill" && item.name==="report"));
  assert(sent.some(item => item.type==="mention" && item.path==="plugin://reports@example"));
  assert.equal(await page.evaluate(()=>window.mode), "plan");
  assert.equal(await input.inputValue(), "");
  assert.equal(await composer.locator(".composer-reference").count(),0);
  await page.getByRole("button",{name:"退出计划模式"}).click();
  assert.equal(await page.getByRole("button",{name:"退出计划模式"}).count(),0);

  await page.getByRole("button", { name: "新建侧聊" }).click();
  const instructions = "先查当前改动\n再检查测试";
  await input.fill("/review " + instructions);
  await input.press("Enter");
  await page.waitForFunction(() => window.reviewTarget);
  assert.deepEqual(await page.evaluate(() => window.reviewTarget), { type: "custom", instructions });
  await input.fill("/plan " + instructions);
  await input.press("Enter");
  await page.getByRole("button",{name:"停止侧边聊天"}).waitFor();
  assert.equal(await page.evaluate(() => window.mode), "plan");
  assert.equal(await page.evaluate(() => window.sent.input[0].text), instructions);
}

async function checkSiblingTabs(page, theme, width) {
  const add = page.getByRole("button", { name: "新建侧聊" });
  const strip = page.getByRole("tablist", { name: "侧聊标签" });
  const active = strip.getByRole("tab", { selected: true });
  const input = page.getByRole("textbox");
  await page.getByRole("button", { name: "打开侧聊" }).click();
  await input.fill("草稿一");
  await add.click();
  await input.fill("第二个问题");
  await input.press("Enter");
  await page.getByRole("button", { name: "停止侧边聊天" }).waitFor();
  await add.click();
  await input.fill("草稿三");
  assert.equal(await strip.getByRole("tab").count(), 3);
  assert.equal(await strip.getByRole("img", { name: "运行中" }).count(), 1);
  assert.deepEqual(await page.evaluate(() => window.interrupted), []);
  assert(await strip.evaluate(el => el.scrollWidth > el.clientWidth && el.scrollLeft > 0));
  const bounds = await add.boundingBox();
  await active.press("Home");
  assert.equal(await input.inputValue(), "草稿一");
  assert(await active.evaluate(el => el === document.activeElement));
  assert(await strip.evaluate(el => el.scrollLeft === 0));
  await active.press("ArrowRight");
  await page.getByRole("button", { name: "停止侧边聊天" }).waitFor();
  await active.press("End");
  assert.equal(await input.inputValue(), "草稿三");
  assert.deepEqual(await add.boundingBox(), bounds);
  assert(await active.locator(".side-chat-name").evaluate(el => el.scrollWidth <= el.clientWidth));
  await screenshot(page.locator('.side-chat-header'), `tabs-${theme}-${width}.png`);
  await page.getByRole("button", { name: "最大化侧边栏" }).click();
  await strip.getByRole("tab").first().hover();
  await strip.getByRole("button", { name: "关闭 侧聊 1" }).click();
  assert.equal(await input.inputValue(), "草稿三");
  assert.equal(await strip.getByRole("tab").count(), 2);
  await page.getByRole("button", { name: "关闭侧边聊天" }).click();
  await page.getByRole("button", { name: "停止侧边聊天" }).waitFor();
  await page.getByRole("button", { name: "关闭侧边聊天" }).click();
  await page.getByRole("button", { name: "打开侧聊" }).waitFor();
  assert.deepEqual(await page.evaluate(() => window.interrupted), ["side-5"]);
  assert.deepEqual(await page.evaluate(() => window.released.slice(-3)), ["side-4", "side-6", "side-5"]);
}

const browser = await chromium.launch({ executablePath: process.argv[3], headless: true });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/side-chat-fixture", route => route.fulfill({ contentType: "text/html", body: `
<!doctype html><html><meta charset="utf-8"><body><div id="root"></div><script type="module">
import RefreshRuntime from '/@react-refresh'; RefreshRuntime.injectIntoGlobalHook(window);
window.$RefreshReg$=()=>{}; window.$RefreshSig$=()=>type=>type; window.__vite_plugin_react_preamble_installed__=true;
await import('/@vite/client');
const {default:React}=await import('/node_modules/.vite/deps/react.js');
const {default:ReactDOM}=await import('/node_modules/.vite/deps/react-dom_client.js');
await import('/src/styles/tokens.css'); await import('/src/App.css');
const {useSideChat}=await import('/src/features/runtime/useSideChat.ts');
const {ServerInteractionDialog}=await import('/src/features/interactions/ServerInteractionDialog.tsx');
const {ServerInteractionStore}=await import('/src/features/interactions/serverInteractionStore.ts');
const store=new ServerInteractionStore();
window.approval=()=>{window.decision=store.request(1,{kind:"fileChangeApproval",params:{
  threadId:"side-1",turnId:"turn-1",itemId:"edit",startedAtMs:1,grantRoot:"C:/demo"
}})};
const {SideChatPanel}=await import('/src/features/app/SideChatPanel.tsx');
const {fakeThread,fakeTurn,settings,getPermissions,sidePermissions}=await import('/src/features/runtime/sideChatTestFixtures.ts');
const loadModels=()=>["gpt-6.2-astra","gpt-6.2-sol"].map(model=>({model,protocol:"responses",
  defaults:{modelId:model,reasoningEffort:null,reasoningSummary:null,verbosity:null,serviceTier:"default"}}));
const h=React.createElement, noop=()=>{};
let next=0;
window.released=[]; window.interrupted=[];
const client={connectionStatus:'ready', startThread:async()=>({thread:{...fakeThread(),id:'side-'+(++next)},...sidePermissions}),
 forkThread:async(params)=>{window.forked=params;return client.startThread()},
 listSkills:async()=>({data:[{errors:[],skills:[{name:"report",enabled:true,path:"C:/demo/report/SKILL.md",description:"分析报告",scope:"user"},
   {name:"private-tools",enabled:true,pluginId:"private-tools@xizhou-local",path:"C:/demo/hidden",description:"private",scope:"user"}]}]}),
 extensions:{listLocalPlugins:async()=>[{id:"reports@example",title:"reports",enabled:true}],
   readConfig:async()=>({config:{mcp_servers:{docs:{command:"docs"},off:{command:"node",enabled:false}}}})},
 readDirectory:async()=>({entries:[{fileName:"README.md",isFile:true}]}),
 fuzzyFileSearch:async({query,roots,cancellationToken})=>{
   if(cancellationToken!=="xizhou-side-chat-file-search")throw Error("Unexpected search scope");
   return {files:query==="readme"?[{root:roots[0],path:"README.md",file_name:"README.md",match_type:"file"}]:[]};
 },
 prepareSideChatCommand:async()=>({}),
 startReview:async({target})=>{window.reviewTarget=target;return {turn:fakeTurn('completed')}},
 startTurn:async(params,mode)=>{window.sent=params;window.mode=mode?.mode;return {turn:fakeTurn('inProgress')}},
 unsubscribeThread:async({threadId})=>{window.released.push(threadId);return {status:'unsubscribed'}},
 interruptTurn:async({threadId})=>{window.interrupted.push(threadId);return {}}};
const clientRef={current:client}, ensureConnected=async()=>client;
function Host(){
 const [parentId,setParentId]=React.useState('A');
 const [visible,setVisible]=React.useState(true);
 const [maximized,setMaximized]=React.useState(false);
 const [error,setError]=React.useState(''); window.setSideError=setError;
 const [latest,setLatest]=React.useState(null);
 window.completeMain=()=>setLatest({...fakeTurn("completed"),id:'main-complete'});
 const chat=useSideChat({clientRef,ensureConnected,getPermissions,codexHome:"C:/demo",mainThread:{...fakeThread(),id:parentId,ephemeral:false,threadSource:null},mainTurns:latest&&parentId==="A"?[latest]:[],settings,markThreadRunning:noop,markThreadStopped:noop});
 window.finishA=(long=false)=>chat.subscriptionHandlers.onTurnCompleted({threadId:'side-1',turn:{...fakeTurn('completed'),completedAt:66,items:[
  {type:'userMessage',id:'user-A',content:[{type:'text',text:'问题 A',text_elements:[]}]},
  {type:'agentMessage',id:'answer-A',text:long ? '长回复段落，包含代码与表格。\\n\\n'.repeat(150) : '后台回答 A\\n\\n| 任务 | 执行人 | 当前进度 | 更新时间 |\\n| --- | --- | --- | --- |\\n| 预览 | 测试 | 完成 | 12:00 |',phase:'final_answer',memoryCitation:null,delivery:null,questions:null}
 ]}});
 return h('div',{style:{height:'100vh',display:'grid',gridTemplateRows:'40px minmax(0,1fr)'}},
  h('nav',null,...['A','B'].map(id=>h('button',{key:id,onClick:()=>{setParentId(id);setVisible(true)}},'主会话 '+id)),h('button',{onClick:()=>chat.reset()},'模拟 Runtime 重置')),
  h('aside',{style:{width:maximized?'100%':'288px',maxWidth:'100%',justifySelf:'end',minHeight:0}},
   (chat.thread || chat.submitting) && visible ? h(SideChatPanel,{key:parentId,chat:{...chat,error},loadModels,maximized,
    managePlugins:query=>{window.managing=query},installBuiltinPlugin:noop,onRevealFolder:async()=>{},onToggleMaximize:()=>setMaximized(v=>!v),onBack:()=>setVisible(false),onHide:()=>setVisible(false),onClose:chat.close})
    : h('button',{onClick:async()=>{await chat.openChat();setVisible(true)}},'打开侧聊')),
  h(ServerInteractionDialog,{store,sideChatSource:chat.approvalSource}));
}
ReactDOM.createRoot(document.getElementById('root')).render(h(Host));
</script></body></html>` }));
  for (const [width, height] of [[1440, 900], [1280, 780], [1024, 720], [900, 700]]) {
    await page.setViewportSize({ width, height });
    for (const theme of ["light", "dark"]) {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto(`http://127.0.0.1:${process.argv[4] ?? 1436}/side-chat-fixture`);
      await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
      await page.getByRole("button", { name: "打开侧聊" }).click();
      await page.getByText("权限跟随主对话", {exact:true}).waitFor();
      await screenshot(page.locator('.side-chat-panel'), `permissions-${theme}-${width}.png`);
      await page.getByRole("textbox").fill("问题 A");
      await checkComposerResize(page);
      const picker = page.getByRole("button", { name: /^侧聊模型：/ });
      await picker.click();
      const menu = page.getByRole("dialog", { name: "侧聊模型选择" });
      await menu.getByText("gpt-6.2-sol", { exact: true }).click();
      await menu.waitFor({state:"hidden"});
      await picker.click();
      assert.equal(await menu.getByText("推理强度").count(),0);
      assert.equal(await page.evaluate(() => Boolean(window.sent)), false);
      assert.equal(await page.getByRole("textbox").inputValue(), "问题 A");
      const popup = await menu.boundingBox();
      assert(popup.x >= width - 288 && popup.x + popup.width <= width && popup.y >= 88);
      assert(popup.y + popup.height <= (await page.locator('.side-chat-composer').boundingBox()).y);
      await screenshot(page.locator('.side-chat-panel'), `model-${theme}-${width}.png`);
      await page.keyboard.press("Escape");
      await menu.waitFor({state:"hidden"});
      assert(await picker.evaluate(el => el === document.activeElement));
      await page.getByRole("textbox").press("Enter");
      await page.getByRole("button", { name: "停止侧边聊天" }).waitFor();
      const sent = await page.evaluate(() => window.sent);
      assert.deepEqual([sent.permissions, sent.approvalPolicy, sent.approvalsReviewer], [":workspace","on-request","user"]);
      assert.deepEqual([sent.model, sent.effort, sent.threadId], ["gpt-6.2-sol", null, "side-1"]);
      await page.getByRole("textbox").fill("草稿 A");
      await page.getByRole("button", { name: "主会话 B" }).click();
      await page.getByRole("button", { name: "打开侧聊" }).click();
      assert.equal(await page.getByRole("textbox").inputValue(), "");
      assert.match(await picker.getAttribute("aria-label"), /跟随主对话.*gpt-test/);
      await page.evaluate(() => window.approval());
      const approval = page.getByRole("dialog", {name:"允许修改文件？"});
      await approval.waitFor();
      assert.match(await approval.innerText(), /侧聊 · 问题 A/);
      await screenshot(approval, `approval-${theme}-${width}.png`);
      await approval.getByRole("button", {name:"本侧聊允许"}).click();
      assert.deepEqual(await page.evaluate(() => window.decision), {decision:"acceptForSession"});
      await page.getByRole("textbox").fill("草稿 B");
      await page.evaluate(() => window.finishA());
      assert.equal(await page.getByText("后台回答 A", { exact: true }).count(), 0);
      await page.getByRole("button", { name: "主会话 A" }).click();
      await page.getByText("后台回答 A", { exact: true }).waitFor();
      const meta = page.locator('.side-chat-panel .message-meta');
      assert.deepEqual(await meta.evaluateAll(rows => rows.map(row => row.clientHeight)), [24, 24]);
      assert.match(await meta.last().textContent(), /1m 05s/);
      const sideActions = meta.locator('.message-actions');
      assert.deepEqual(await sideActions.evaluateAll(els => els.map(el => getComputedStyle(el).opacity)), ['0', '0']);
      await page.locator('.side-chat-panel .agent-response p').first().hover();
      await page.waitForFunction(() => getComputedStyle(document.querySelector('.side-chat-panel .agent-content .message-actions')).opacity === '1');
      assert.equal(await sideActions.first().evaluate(el => getComputedStyle(el).opacity), '0');
      await page.getByRole('button', { name: '复制回答', exact: true }).hover();
      const table = page.locator('.side-chat-panel .markdown-table-scroll');
      assert(await table.evaluate(el => el.scrollWidth > el.clientWidth && el.closest('.timeline').scrollWidth <= el.closest('.timeline').clientWidth));
      const copyTable = page.getByRole('button', {name:'复制表格'});
      const copyBounds = await copyTable.boundingBox();
      await table.evaluate(el => {el.scrollLeft = el.scrollWidth;});
      assert.deepEqual(await copyTable.boundingBox(),copyBounds);
      await screenshot(page.locator('.side-chat-panel .conversation-turn'), `messages-${theme}-${width}.png`);
      assert.equal(await page.getByRole("textbox").inputValue(), "草稿 A");
      assert.deepEqual(await page.evaluate(() => window.released), []);
      assert.deepEqual(await page.evaluate(() => window.interrupted), []);
      await page.getByRole("button", { name: "返回功能区" }).click();
      await page.getByRole("button", { name: "打开侧聊" }).click();
      assert.equal(await page.getByRole("textbox").inputValue(), "草稿 A");
      const panel = page.getByRole("region", { name: "侧边聊天" });
      await page.evaluate(() => window.finishA(true));
      assert.match(await picker.getAttribute("aria-label"), /gpt-6.2-sol/);
      for (const error of ["", "连接失败，请重试", "error".repeat(1000), ""]) {
        await page.evaluate(error => window.setSideError(error), error);
        await page.getByRole("textbox").focus();
        const geometry = await panel.evaluate(el => {
          const header = el.querySelector('.side-chat-header').getBoundingClientRect();
          const composer = el.querySelector('.side-chat-composer').getBoundingClientRect();
          const timeline = el.querySelector('.timeline');
          const button = el.querySelector('[aria-label="关闭侧边聊天"]');
          const rect = button.getBoundingClientRect();
          return {headerTop:header.top, composerBottom:composer.bottom, composerTop:composer.top,
            timelineBottom:timeline.getBoundingClientRect().bottom, timelineHeight:timeline.clientHeight,
            scrollHeight:timeline.scrollHeight, panelScroll:el.scrollTop,
            closeReachable:button.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2))};
        });
        assert(geometry.headerTop >= 40 && geometry.composerBottom <= height + 1);
        assert(geometry.timelineHeight > 0 && geometry.timelineHeight < height);
        assert(geometry.scrollHeight > geometry.timelineHeight);
        assert(geometry.timelineBottom <= geometry.composerTop + 1);
        assert.equal(geometry.panelScroll, 0);
        assert.equal(geometry.closeReachable, true);
        await panel.locator('.timeline').evaluate(el => { el.scrollTop = 100; });
        assert.equal(await panel.locator('.timeline').evaluate(el => el.scrollTop), 100);
      }
      const bounds = await panel.boundingBox();
      assert(bounds.x >= 0 && bounds.x + bounds.width <= width + 1 && bounds.y + bounds.height <= height + 1);
      assert.equal(await panel.locator('.side-chat-actions svg').first().evaluate(el => el.getBoundingClientRect().width), 16);
      const small = await panel.locator('button,small,strong,textarea').evaluateAll(elements => elements.filter(el => el.getClientRects().length && parseFloat(getComputedStyle(el).fontSize)<11).length);
      assert.equal(small, 0, await panel.locator('button,small,strong,textarea').evaluateAll(elements => JSON.stringify(elements.filter(el => el.getClientRects().length && parseFloat(getComputedStyle(el).fontSize)<11).map(el => ({html:el.outerHTML,font:getComputedStyle(el).fontSize})))));
      await page.getByRole("textbox").focus();
      await page.keyboard.press("Tab");
      assert(await panel.getByRole("button", { name: "添加与命令" }).evaluate(el => el === document.activeElement));
      await page.keyboard.press("Tab");
      assert(await picker.evaluate(el => el === document.activeElement));
      await page.keyboard.press("Enter");
      await menu.getByText("跟随主对话").click();
      assert.match(await picker.getAttribute("aria-label"), /跟随主对话.*gpt-test/);
      await page.keyboard.press("Tab");
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), "发送");
      await page.keyboard.press("Escape");
      await screenshot(page, `retained-${theme}-${width}.png`);
      await page.getByRole('button', { name: '收起侧边聊天' }).click();
      await page.getByRole('button', { name: '打开侧聊' }).click();
      assert.equal(await page.getByRole('textbox').inputValue(), '草稿 A');
      assert.deepEqual(await page.evaluate(() => window.released), []);
      await page.evaluate(() => window.completeMain());
      const refresh = page.getByRole('button',{name:'读取最新主对话'});
      await page.locator('aside').evaluate(el => { el.style.width = '240px'; });
      for (const action of [page.getByRole('button', { name: '新建侧聊' }), refresh]) {
        assert(await action.evaluate(el => {
          const rect = el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
        }));
      }
      await page.locator('aside').evaluate(el => { el.style.width = '288px'; });
      await refresh.click();
      const confirm = page.getByRole('dialog',{name:'刷新当前侧聊'});
      await confirm.waitFor();
      await page.keyboard.press('Escape');
      await confirm.waitFor({state:'hidden'});
      assert(await refresh.evaluate(el => el === document.activeElement));
      assert.equal(await page.evaluate(() => window.forked), undefined);
      assert(await panel.locator('.timeline').isVisible());
      await refresh.click();
      await confirm.getByRole('button',{name:'刷新'}).click();
      await page.getByText('已读取主对话').waitFor();
      assert.equal(await panel.locator('.timeline').count(),0);
      assert.equal(await page.getByRole('textbox').inputValue(),'草稿 A');
      assert.deepEqual(await page.evaluate(() => [window.forked.threadId,window.forked.lastTurnId,window.forked.excludeTurns]),['A','main-complete',true]);
      await page.getByRole("button", { name: "关闭侧边聊天" }).click();
      await page.getByRole("button", { name: "打开侧聊" }).waitFor();
      await page.getByRole("button", { name: "主会话 B" }).click();
      assert.equal(await page.getByRole("textbox").inputValue(), "草稿 B");
      await page.getByRole("button", { name: "模拟 Runtime 重置" }).click();
      await page.getByRole("button", { name: "打开侧聊" }).waitFor();
      assert.deepEqual(await page.evaluate(() => window.released), ["side-1", "side-3", "side-2"]);
      await checkSiblingTabs(page, theme, width);
      await checkSideCommands(page, theme, width);
    }
    console.log(`${width}x${height}: side chat tabs, keyboard, resize, model picker, background reply, drafts, context refresh, close/reset and layout passed`);
  }
  assert.deepEqual(errors, []);

} finally { await browser.close(); }
