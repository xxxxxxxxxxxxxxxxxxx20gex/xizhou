import { screenshot } from './screenshot.mjs';
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const module = await import(pathToFileURL(process.argv[2]).href);
const { chromium } = module.default ?? module;
const browser = await chromium.launch({ executablePath: process.argv[3], headless: true });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/mcp-layout-check", route => route.fulfill({ contentType: "text/html", body: `<!doctype html><html><head><meta charset="utf-8"><style>
    .fixture {position:absolute; top:80px; bottom:16px; left:280px; width:min(760px,calc(100% - 320px)); overflow:auto; container-type:inline-size}
    .composer.command-fixture {position:absolute; bottom:40px; left:280px; width:min(760px,calc(100% - 320px))}
    @media(max-width:960px){.fixture,.composer.command-fixture{width:360px}}
  </style></head><body><div id="root"></div><script type="module">
    import RefreshRuntime from "/@react-refresh";
    RefreshRuntime.injectIntoGlobalHook(window);
    window.$RefreshReg$=()=>{}; window.$RefreshSig$=()=>(type)=>type;
    window.__vite_plugin_react_preamble_installed__=true;
    await import("/@vite/client");
    const {default:React}=await import("/node_modules/.vite/deps/react.js");
    const {default:ReactDOM}=await import("/node_modules/.vite/deps/react-dom_client.js");
    await import("/src/styles/tokens.css"); await import("/src/App.css");
    await import("/src/features/commands/CommandPanels.css");
    const {McpStatusPanel}=await import("/src/features/commands/McpStatusPanel.tsx");
    const config={version:"v1",servers:{browser:{command:"npx",args:["browser-tools"]},"long-server-name-that-needs-truncation-in-a-narrow-window-123456789":{url:"https://example.com/mcp",enabled:false}}};
    window.queries=[];
    const servers=[{name:"browser",pluginId:null,runtimeStatus:"connected",authStatus:"unsupported",tools:{navigate:{},screenshot:{}},resources:[],resourceTemplates:[]}];
    const props={loadServers:async query=>{window.queries.push(query);if(window.delay)await new Promise(resolve=>{window.finish=resolve;});return servers;},readConfig:async()=>config,writeConfig:async(name,value)=>{window.__writes=(window.__writes??0)+1; config.servers[name]=value;},reloadServers:async()=>{},loginServer:async()=>"",readResource:async()=>[]};
    const {McpCommandList}=await import("/src/features/commands/McpCommandList.tsx");
    const {enabledMcpServers}=await import("/src/features/extensions/mcpConfig.ts");
    const workspace={active:true,source:"个人",query:"",onSource:()=>{},onFormChange:()=>{},onAdded:()=>{}};
    const command={home:"C:/demo",revision:0,load:async()=>enabledMcpServers({mcp_servers:{...config.servers,
      "docs-reader":{url:"https://example.com/mcp"},"file-index":{command:"index"}}},[],"C:/demo",{})};
    function Fixture(){
      const [revision,setRevision]=React.useState(0);
      window.configChanged=()=>setRevision(n=>n+1);
      const [menu,setMenu]=React.useState(false);
      window.openMenu=()=>setMenu(true);
      return menu
        ? React.createElement("div",{className:"composer command-fixture"},React.createElement(McpCommandList,command),
            React.createElement("textarea",{className:"composer-input",placeholder:"描述任务…"}))
        : React.createElement("div",{className:"fixture"},React.createElement(McpStatusPanel,{...props,workspace,revision,onChanged:window.configChanged}));
    }
    ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(Fixture));
  </script></body></html>` }));
  for (const [width,height] of [[1440,900],[1280,780],[1024,720],[900,700]]) for (const theme of ['light','dark']) {
    await page.setViewportSize({width,height});
    const url=`http://127.0.0.1:${process.argv[4]??1435}/mcp-layout-check`;
    await page.goto(url);
    await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);
    const panel=page.getByRole("region",{name:"MCP 服务器",exact:true});
    await page.getByRole("button",{name:"编辑 browser",exact:true}).waitFor();
    assert.equal(await page.locator(".mcp-server-entry").count(),2);
    assert.equal(await panel.evaluate(el=>{const r=el.getBoundingClientRect();return r.x>=0&&r.y>=0&&r.right<=innerWidth&&r.bottom<=innerHeight&&el.scrollWidth<=el.clientWidth;}),true);
    assert(await page.locator(".mcp-server-heading strong").last().evaluate(el=>el.scrollWidth<=el.clientWidth));
    if(width===900) assert(await page.locator(".mcp-server-heading strong").last().evaluate(el=>el.offsetHeight>parseFloat(getComputedStyle(el).lineHeight)));
    const add=page.getByRole("button",{name:"添加服务器",exact:true});
    await add.focus();
    assert.equal(await add.evaluate(el=>getComputedStyle(el).outlineStyle),"solid");
    await page.evaluate(()=>document.documentElement.toggleAttribute('data-animations-off',true));
    assert.equal(await page.locator('[role="switch"] span').first().evaluate(el=>parseFloat(getComputedStyle(el).transitionDuration)<=0.001),true);
    await screenshot(page, `list-${theme}-${width}.png`);
    assert.deepEqual(await page.evaluate(()=>window.queries),[]);
    const details=panel.locator("summary").first();
    await details.click();
    await panel.getByText("navigate",{exact:true}).waitFor();
    assert.deepEqual(await page.evaluate(()=>window.queries.map(q=>q.name)),["browser"]);
    await details.click();
    await panel.getByText("navigate",{exact:true}).waitFor({state:"detached"});
    await panel.getByText("已连接",{exact:true}).waitFor();
    const bounds = await panel.boundingBox();
    await page.evaluate(()=>{window.delay=true;});
    await page.getByRole('button',{name:'刷新',exact:true}).click();
    await page.waitForFunction(()=>!!window.finish);
    assert.deepEqual(await page.evaluate(()=>window.queries.slice(1)),["discover"]);
    assert.deepEqual(await panel.boundingBox(),bounds);
    await page.evaluate(()=>{window.delay=false;window.finish();});
    await page.getByRole("button",{name:"编辑 browser",exact:true}).click();
    await page.getByLabel("可执行命令",{exact:true}).fill("uvx");
    await page.evaluate(()=>window.configChanged());
    assert.equal(await page.getByLabel("可执行命令",{exact:true}).inputValue(),"uvx");
    assert.equal(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth),true);
    assert.equal(await page.getByRole("button",{name:"保存修改",exact:true}).evaluate(el=>{const r=el.getBoundingClientRect(),p=el.closest('.fixture').getBoundingClientRect();return r.y>=p.y&&r.bottom<=p.bottom;}),true);
    assert.equal(await page.getByLabel("可执行命令",{exact:true}).evaluate(el=>parseFloat(getComputedStyle(el).fontSize)>=11),true);
    await page.locator(".fixture").evaluate(el=>{el.scrollTop=0;});
    await screenshot(page, `editor-${theme}-${width}.png`);
    await page.getByRole("button",{name:"流式 HTTP"}).click();
    await page.getByLabel("HTTP 地址").fill("https://example.com/mcp");
    await page.getByLabel("认证方式").selectOption("variable");
    await page.getByLabel("Bearer 令牌环境变量").fill("TOOLS_TOKEN");
    await page.getByRole("button",{name:"添加请求头"}).click();
    await page.getByLabel("请求头 1 请求头名称",{exact:true}).fill("X-Workspace");
    await page.getByLabel("请求头 1 值").fill("demo");
    await page.getByRole("button",{name:"添加变量",exact:true}).click();
    await page.getByLabel("来自环境变量的请求头 1 环境变量名").fill("TOOLS_KEY");
    assert(await panel.locator("fieldset").evaluate(el=>el.scrollWidth<=el.clientWidth));
    await page.locator(".fixture").evaluate(el=>{el.scrollTop=0;});
    await screenshot(page, `http-${theme}-${width}.png`);
    await page.getByRole("button",{name:"STDIO"}).click();
    assert.equal(await page.getByLabel("可执行命令").inputValue(),"uvx");
    const save = page.getByRole('button',{name:'保存修改',exact:true});
    await page.getByRole("button",{name:"添加变量",exact:true}).click();
    await page.getByLabel("传递环境变量 1 环境变量名").fill("123");
    const button = await save.boundingBox();
    const editor = await panel.boundingBox();
    await save.click();
    await panel.getByRole('alert').waitFor();
    assert.deepEqual(await save.boundingBox(),button);
    assert.deepEqual(await panel.boundingBox(),editor);
    await screenshot(page, `invalid-${theme}-${width}.png`);
    await page.getByRole("button",{name:"取消",exact:true}).click();
    await add.waitFor();
    await page.waitForFunction(()=>document.activeElement?.textContent==="添加服务器");
    await page.getByRole("button",{name:"删除 browser",exact:true}).click();
    const confirm=page.getByRole("dialog",{name:"删除 browser？",exact:true});
    await confirm.waitFor();
    await page.keyboard.press("Escape");
    await confirm.waitFor({state:"hidden"});
    assert.equal(await panel.count(),1);
    assert.equal(await page.evaluate(()=>window.__writes??0),0);
    await page.evaluate(()=>window.openMenu());
    const list=page.getByRole("region",{name:"可用 MCP 服务"});
    await list.getByText("browser").waitFor();
    assert.equal(await list.getByRole("listitem").count(),3);
    assert.equal(await list.locator("button, input, form, a").count(),0);
    assert.equal(await list.getByText(/long-server/).count(),0);
    assert(await list.evaluate(el=>{
      const menu=el.getBoundingClientRect(),editor=el.parentElement.getBoundingClientRect();
      return menu.y>=40 && menu.bottom<editor.top && menu.left===editor.left && menu.width===editor.width && el.scrollWidth<=el.clientWidth;
    }));
    await screenshot(page, `command-${theme}-${width}.png`);
    assert.deepEqual(errors,[]);
    console.log(width+"x"+height+" "+theme+" passed");
  }

} finally {await browser.close();}
