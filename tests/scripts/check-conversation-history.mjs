import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const { chromium } = await import(pathToFileURL(process.argv[2]).href);
const browser = await chromium.launch({ executablePath: process.argv[3], headless: true });
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(4500);
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.route("**/conversation-history", route => route.fulfill({ contentType: "text/html; charset=utf-8", body: `<!doctype html>
    <div id="root" style="height:100vh"></div><script type="module">
    import RefreshRuntime from '/@react-refresh'; RefreshRuntime.injectIntoGlobalHook(window);
    window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>(type)=>type;window.__vite_plugin_react_preamble_installed__=true;
    await import('/@vite/client');
    const {default:React}=await import('/node_modules/.vite/deps/react.js');
    const {default:ReactDOM}=await import('/node_modules/.vite/deps/react-dom_client.js');
    await import('/src/styles/tokens.css');await import('/src/App.css');
    const {ConversationTimeline}=await import('/src/features/threads/ConversationTimeline.tsx');
    const {HistorySearch}=await import("/src/features/threads/HistorySearch.tsx");
    const {useHistoryWindow}=await import('/src/features/runtime/useHistoryWindow.ts');
    const h=React.createElement;
    const message=i=>({id:'u'+i,type:'userMessage',content:[{type:'text',text:'记录 '+i+' 栖舟',text_elements:[]}]});
    const answer=i=>({id:'a'+i,type:'agentMessage',text:'示例回答 '+i,phase:null});
    const command={id:'cmd',type:'commandExecution',command:'echo example',cwd:'work',exitCode:0,status:'completed',durationMs:10,aggregatedOutput:null};
    const turn=i=>({id:String(i),items:[message(i),answer(i)],itemsView:'summary',status:'completed',error:null});
    const state={thread:{id:"a"},turns:Array.from({length:16},(_,i)=>turn(224+i)),history:{older:'223'}};
    window.outputs=0;
    const client={
      listThreadItems:async ({turnId})=>({data:[message(turnId),...(turnId==='239'?[command]:[]),answer(turnId)].map(item=>({item,turnId,outputDeferred:item===command})),nextCursor:null}),
      readThreadItems:async ({turnId})=>{window.outputs++;if(window.outputs===1)throw Error('读取中断');return {data:[{turnId,item:{...command,aggregatedOutput:'输出回读成功'}}]}},
      listThreadTurns:async ({cursor,sortDirection,limit})=>{
        const step=sortDirection==='asc'?1:-1, next=Number(cursor)+step*limit;
        const data=Array.from({length:limit},(_,i)=>Number(cursor)+step*i).filter(n=>n>=0&&n<240).map(turn);
        return {data,nextCursor:next>=0&&next<240?String(next):null,backwardsCursor:cursor};
      }
    };
    const api={titles:async()=>({data:[],nextCursor:null}),body:async()=>({data:[{thread:{id:"a",name:"示例会话",cwd:"C:/work"},snippet:"🔎 栖舟"}],nextCursor:null}),
      matches:async()=>({data:[{turnId:"0",itemId:"u0",turnCursor:"0"}],nextCursor:null}),read:async()=>turn(0)};
    function Fixture(){
      const [session,update]=React.useState(state);
      const historyWindow=useHistoryWindow(client,session);
      return h('section',{className:'conversation panel'},h('header',{className:'conversation-header'},'测试会话',
        h(HistorySearch,{api,hidden:[],archived:false,disabled:false,onOpen:async(id,focus)=>{update({...state,history:{...state.history,focus}});return true;}})),
        h(ConversationTimeline,{turns:historyWindow.turns,historyWindow,threadId:"a",running:false}),
        h('div',{className:'composer-wrap'},h('div',{className:'composer'},h('textarea',{'aria-label':'主草稿'}))));
    }
    ReactDOM.createRoot(document.getElementById('root')).render(h(Fixture));
    </script>` }));
  for (const [width,height] of [[1440,900],[1280,780],[1024,720],[900,700]]) {
    await page.setViewportSize({width,height});
    for (const theme of ["light","dark"]) {
      await page.goto("http://127.0.0.1:"+(process.argv[4] ?? 1435)+"/conversation-history");
      await page.evaluate(t => document.documentElement.dataset.theme = t, theme);
      await page.getByText("示例回答 239",{exact:true}).waitFor();
      const frame = page.locator('[data-turn-id="239"]');
      await frame.locator(".turn-process-disclosure").waitFor({ state:"attached" });
      assert.equal(await frame.locator(".command-drawer").count(),0);
      assert.equal(await page.evaluate(()=>window.outputs),0);
      for (const selector of [".turn-process-disclosure",".command-drawer",".activity-command-card"]) {
        const summary = frame.locator(selector+" > summary");
        assert.equal(await page.evaluate(()=>window.outputs),0);
        await summary.click();
      }
      await frame.getByText("重试",{exact:true}).click();
      await frame.getByText("输出回读成功").waitFor();
      const disclosure = frame.locator(".turn-process-disclosure > summary");
      await disclosure.click();
      await disclosure.click();
      await frame.getByText("输出回读成功").waitFor();
      assert.equal(await page.evaluate(()=>window.outputs),2);
      await page.locator(".timeline").evaluate(el=>el.scrollTop=0);
      await page.locator('[data-turn-id="208"]').waitFor({state:"attached"});
      const original = await page.locator('[data-turn-id="224"]').boundingBox();
      assert(original.y>=-2 && original.y<155, "lost anchor at "+original.y);
      await page.getByLabel("返回最新").click();
      await page.waitForFunction(()=>{const el=document.querySelector(".timeline");return el.scrollHeight-el.scrollTop-el.clientHeight<5;});
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await page.getByLabel("主草稿").fill("保留输入");
      await page.getByRole("button",{name:"搜索历史会话"}).click();
      await page.getByLabel("搜索标题或正文").fill("栖舟");
      await page.getByText("示例会话").waitFor();
      await page.keyboard.press("Enter");
      await page.locator(".search-original mark").waitFor();
      await page.keyboard.press("Escape");
      assert.equal(await page.getByLabel("搜索标题或正文").inputValue(), "栖舟");
      await page.locator(".search-result").click();
      await page.getByText("打开会话").click();
      await page.locator('[data-turn-id="0"] [data-message-id="u0"].history-match').waitFor();
      assert.equal(await page.getByLabel("主草稿").inputValue(), "保留输入");
      await page.getByLabel("返回最新").click();
      await page.locator('[data-turn-id="239"]').waitFor();
      assert.deepEqual(errors, []);
    }
    console.log(width,height,"passed");
  }
} finally { await browser.close(); }
