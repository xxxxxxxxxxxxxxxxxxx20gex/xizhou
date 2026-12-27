import { screenshot } from "./screenshot.mjs";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const module = await import(pathToFileURL(process.argv[2]).href);
const { chromium } = module.default ?? module;
const browser = await chromium.launch({ executablePath: process.argv[3], headless: true });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/terminal-interaction-check", (route) => route.fulfill({ contentType: "text/html; charset=utf-8", body: `<!doctype html>
    <div id="root"></div><script type="module">
    import RefreshRuntime from '/@react-refresh';
    RefreshRuntime.injectIntoGlobalHook(window); window.$RefreshReg$=()=>{}; window.$RefreshSig$=()=>type=>type; window.__vite_plugin_react_preamble_installed__=true;
    await import('/@vite/client');
    const {default:React}=await import('/node_modules/.vite/deps/react.js');
    const {default:ReactDOM}=await import('/node_modules/.vite/deps/react-dom_client.js');
    await import('/src/styles/tokens.css');
    await import('/src/App.css');
    const {TurnProcessEvents}=await import('/src/features/threads/TurnProcessEvents.tsx');
    const {ConversationTurn}=await import('/src/features/threads/ConversationTurn.tsx');
    const {TurnActivityGroup}=await import("/src/features/threads/TurnActivityGroup.tsx");
    const events=Array.from({length:20},(_,index)=>({kind:'terminalInteraction',itemId:'command-'+index,processId:String(index),stdinLength:1}));
    const command={type:'commandExecution',id:'command-complete',pluginId:null,scriptPath:null,command:'pnpm exec vitest run src/features/threads/ConversationTimeline.test.tsx --reporter=verbose',cwd:'C:\\work',processId:null,source:'agent',status:'completed',commandActions:[],aggregatedOutput:'26 tests passed',exitCode:0,durationMs:1200};
    const tool={type:'mcpToolCall',id:'tool-complete',server:'docs',tool:'search',status:'completed',arguments:{query:'app-server'},appContext:null,pluginId:null,readOnlyHint:true,result:{content:[],structuredContent:null,_meta:null},error:null,durationMs:500};
    const fileChange={type:'fileChange',id:'file-complete',status:'completed',changes:[{path:'src/App.tsx',kind:{type:'update',move_path:null},diff:'@@ -1 +1 @@\\n-old\\n+new'}]};
    const answer={type:'agentMessage',id:'answer-complete',text:'已完成检查。',phase:'final_answer',memoryCitation:null,questions:null,delivery:null};
    const turn={id:'turn-complete',items:[tool,fileChange,command,answer],itemsView:'full',status:'completed',error:null,startedAt:100,completedAt:108,durationMs:8000};
    const root=ReactDOM.createRoot(document.getElementById('root'));
    window.showActivity = () => {
      const items=[
        {...answer, id:'first', phase:'commentary', text:'已核对当前型号的推理档位，接下来检查浅色和深色界面。'},
        ...Array.from({length:15},(_,i)=>({...command,id:'cmd-'+i})),
        {type:'contextCompaction',id:'compact'},
        {...answer,id:'second',phase:'commentary',text:'两个主题的滑杆都可以直接选择，松手后才会应用。'},
        {type:'imageView',id:'light',path:'C:/work/浅色预览.png'},
        {type:'imageView',id:'dark',path:'C:/work/深色预览.png'},
        {type:'reasoning',id:'summary',summary:['检查键盘操作'],content:[]},
        {...command,id:'running',status:'inProgress',durationMs:null},
      ];
      window.reads = 0;
      const readFile=async path=>{
        window.reads++;
        const dark=path.includes('深色');
        const canvas=document.createElement('canvas');
        canvas.width=300;
        canvas.height=200;
        const ctx=canvas.getContext('2d');
        ctx.fillStyle=dark?'#232323':'#f5f5f7';
        ctx.fillRect(0,0,300,200);
        ctx.fillStyle=dark?'#91c9f0':'#526fa6';
        [2,4,3,5,6,7,9].forEach((v,i)=>ctx.fillRect(30+36*i,165-14*v,22,v*14));
        return canvas.toDataURL().split(',')[1];
      };
      root.render(React.createElement('main',{style:{maxWidth:'680px',margin:'32px auto',padding:'12px 24px'}},
        React.createElement(TurnActivityGroup,{items,active:true,turnId:'t',activeItemTurnIds:{running:'t'},mcpProgressByItemId:{},readFile})));
    };
    root.render(React.createElement('main',{style:{maxWidth:'760px',margin:'32px auto'}},React.createElement(TurnProcessEvents,{events}),React.createElement(ConversationTurn,{turn,active:false,canFork:false,activeItemTurnIds:{},mcpProgressByItemId:{}})));
    </script>` }));

  for (const [width, height] of [[1440, 900], [1280, 780], [1024, 720], [900, 700]]) {
    await page.setViewportSize({ width, height });
    await page.goto(`http://127.0.0.1:${process.argv[4] ?? 1435}/terminal-interaction-check`);
    const disclosure = page.locator(".terminal-interaction-disclosure");
    const summary = disclosure.locator("summary");
    assert.equal(await disclosure.getAttribute("open"), null);
    assert.equal(await page.getByText("终端交互 · 20 次").count(), 1);
    await summary.focus();
    await page.keyboard.press("Enter");
    assert.notEqual(await disclosure.getAttribute("open"), null);
    await page.keyboard.press("Enter");
    assert.equal(await disclosure.getAttribute("open"), null);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    assert(Number.parseFloat(await summary.evaluate((element) => getComputedStyle(element).fontSize)) >= 11);
    const processDisclosure = page.locator(".turn-process-disclosure");
    const processSummary = processDisclosure.locator(":scope > summary");
    assert.equal(await processSummary.textContent(), "调用了工具、编辑了文件并运行了命令 · 8秒");
    await processSummary.focus();
    await page.keyboard.press("Enter");
    const commandSummary = page.locator(".command-drawer > summary");
    assert.equal(await commandSummary.textContent(), "已执行 1 条命令");
    assert.equal(await commandSummary.evaluate((element) => element.scrollWidth <= element.clientWidth), true);
    assert.equal(await commandSummary.locator(".command-drawer-label").evaluate((element) => element.scrollWidth <= element.clientWidth), true);
    await processSummary.focus();
    await page.keyboard.press("Enter");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.evaluate(() => window.showActivity());
    const images = page.locator(".image-drawer > summary");
    await images.waitFor();
    assert.equal(await page.evaluate(() => window.reads), 0);
    assert.equal(await images.textContent(), "已查看 2 张图片");
    assert.deepEqual(await page.locator(".command-drawer-label").allTextContents(), ["已执行 15 条命令","正在执行 1 条命令"]);
    await images.press("Enter");
    await page.locator(".viewed-images img").last().waitFor();
    await images.blur();
    assert.equal(await page.getByText("检查键盘操作").count(), 1);
    for (const theme of ["light", "dark"]) {
      await page.evaluate(t => document.documentElement.dataset.theme = t, theme);
      assert(await page.locator(".turn-activity-list").evaluate(el => el.scrollWidth <= el.clientWidth));
      await screenshot(page.locator("main"), `activity-${theme}-${width}.png`);
    }
    await images.press("Enter");
    await page.locator(".viewed-images").waitFor({state:"hidden"});
    await images.press("Enter");
    assert.equal(await page.evaluate(() => window.reads), 2);
    await page.locator(".viewed-images button").first().click();
    await page.getByRole("dialog").waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({state:"hidden"});
    assert.equal(errors.length, 0);
    console.log(`${width}x${height} passed`);
  }
} finally {
  await browser.close();
}
