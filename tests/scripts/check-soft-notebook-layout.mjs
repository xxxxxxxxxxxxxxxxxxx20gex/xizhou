import { screenshot } from './screenshot.mjs';
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

// Actual UI components with inert fixture data; no Runtime or credential access.
const { chromium } = await import(pathToFileURL(process.argv[2]).href);
async function checkThemePreview(page) {
  // Sample the background and the inside of the window on both sides of the seam.
  const samples = {};
  for (const mode of ['light', 'dark', 'system']) {
    const png = await page.locator(`.theme-swatch.${mode}`).screenshot();
    samples[mode] = await page.evaluate(async data => {
      const image = new Image();
      image.src = 'data:image/png;base64,' + data;
      await image.decode();
      const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d');
      ctx.drawImage(image, 0, 0);
      return [0.40, 0.65].map(x => [0.08, 0.55].map(y =>
        ctx.getImageData(image.width * x, image.height * y, 1, 1).data[0]));
    }, png.toString('base64'));
  }
  for (const [side, mode] of ['light', 'dark'].entries()) {
    samples.system[side].forEach((value, part) => {
      assert(samples.light[side][part] > samples.dark[side][part], 'theme swatches must differ');
      assert(Math.abs(value - samples[mode][side][part]) <= 3, `system preview: ${mode}, part ${part}`);
    });
  }
}
const browser = await chromium.launch({ executablePath: process.argv[3], headless: true });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", error => { errors.push(error.message); console.error(error.message); });
  await page.route("**/soft-notebook", route => route.fulfill({ contentType: "text/html", body: `
<!doctype html><html><meta charset="utf-8"><body><div id="root"></div><script type="module">
import RefreshRuntime from '/@react-refresh'; RefreshRuntime.injectIntoGlobalHook(window);
window.$RefreshReg$=()=>{}; window.$RefreshSig$=()=>type=>type; window.__vite_plugin_react_preamble_installed__=true;
await import('/@vite/client');
const {default:React}=await import('/node_modules/.vite/deps/react.js');
const {default:ReactDOM}=await import('/node_modules/.vite/deps/react-dom_client.js');
await import('/src/styles/tokens.css'); await import('/src/App.css');
const {useUpdateNotice}=await import("/src/features/preferences/useUpdateNotice.ts");
const {PreferencesPanel}=await import('/src/features/preferences/PreferencesPanel.tsx');
await import('/src/features/commands/ExtensionManagement.css');
const {SkillManagementPage}=await import('/src/features/commands/SkillManagementPage.tsx');
const {PluginAssistant}=await import('/src/features/commands/PluginAssistant.tsx');
const {SkillPicker}=await import('/src/features/commands/SkillPicker.tsx');
const {PackageRows}=await import('/src/features/commands/PackageRows.tsx');
const pkg={name:"example",skills:["find-docs","write-docs"],version:"1.0.0",digest:"a".repeat(64),resources:2,source:"C:/fixture/example.zip"};
const {SlashCommandMenu}=await import('/src/features/commands/SlashCommandMenu.tsx');
const {EmptyWorkspace}=await import('/src/features/layout/EmptyWorkspace.tsx');
const {RuntimeLogStore}=await import('/src/features/runtime/runtimeLogStore.ts');
const {RuntimeNoticeStore}=await import('/src/features/runtime/runtimeNoticeStore.ts');
const {ContextMenu}=await import('/src/shared/ContextMenu.tsx');
const {Copy}=await import('/node_modules/.vite/deps/lucide-react.js');
const h=React.createElement, noop=()=>{}, root=ReactDOM.createRoot(document.getElementById('root'));
const skills=['image-gen','amap','project-management-docs','cs-docs','code-review'].map((name,i)=>({name,description:'提供清楚的操作说明，保持控件与文档一致。',path:'C:/fixture/skills/'+name+'/SKILL.md',enabled:i!==1,scope:'user'}));
['Image Gen - Tuzi','高德地图','项目文档管理','栖舟文档'].forEach((displayName,i)=>{skills[i].interface={displayName}});
skills.push({name:'project-skill-with-a-very-long-name-for-narrow-windows',description:'项目范围的工具。',path:'C:/project/skills/tool/SKILL.md',enabled:true,scope:'repo'});
for (const [plugin, member, title] of [
  ['documents','documents','Documents'], ['spreadsheets','Spreadsheets','Spreadsheets'],
  ['spreadsheets','excel-live-control','Excel Live Control'], ['pdf','pdf','PDF'],
  ['presentations','Presentations','Presentations'], ['template-creator','template-creator','Template Creator'],
]) skills.push({name:plugin+':'+member,pluginId:plugin+'@openai-primary-runtime',scope:'user',enabled:member!=='excel-live-control',
  path:'C:/fixture/plugins/'+plugin+'/skills/'+member+'/SKILL.md',interface:{displayName:title},description:title+' tools'});
for (const member of pkg.skills) skills.push({name:pkg.name+':'+member,pluginId:pkg.name+'@xizhou-local',
  description:'管理文档。',path:'C:/fixture/plugins/example/skills/'+member+'/SKILL.md',enabled:true,scope:'user'});
const loadSkills=async()=>skills;
window.__TAURI_INTERNALS__={invoke:async (command,args)=>{
  if(command==='prepare_plugin_package')return args.source.endsWith('service.zip')
    ? {package:{...pkg,mcpServers:['docs-server']},marketplacePath:'C:/stage',
       services:{'docs-server':{command:'node',args:['C:/fixture/'+'long-path-'.repeat(18)+'/server.js']}}}
    : {package:pkg,marketplacePath:'C:/stage'};
  if(command==='discard_plugin_package'){window.discarded=true;return;}
  if(command==='storage_info'){
    if(window.deferUsage)await new Promise(resolve=>{window.loadUsage=()=>{window.deferUsage=false;resolve()};});
    return {path:'C:/fixture',defaultPath:'C:/default',conversations:1024,attachments:2048,other:512,canClean:true};
  }
  if(command==='cleanup_storage'){
    if(args.confirmation)window.cleaned=true;
    return {source:'C:/'+ 'long-source-'.repeat(10),files:3,bytes:2048,skipped:2,confirmation:args.confirmation?null:'preview'};
  }
  if(command==='plugin:dialog|open')return window.cancelPicker ? null : 'D:/'+ 'long-path-'.repeat(9);
  if(command==='set_default_project_directory'){
    window.workspaceWrites++;
    if(window.rejectWorkspace) throw Error('工作目录不可用');
    return {rootPath:args.path??'C:/Documents/Codex-Shell',custom:!!args.path};
  }
  if(command==='reveal_path_in_explorer'){window.revealed=args.path;return;}
  if(command==='builtin_skill_updates')return {
    'image-gen':{state:'available',installed:'old',bundled:'new'},
    amap:{state:'untracked',installed:'old',bundled:'new'},
    'project-management-docs':{state:'modified'},
  };
  throw Error('Unexpected IPC: '+command);
}};
const logStore=new RuntimeLogStore(), noticeStore=new RuntimeNoticeStore();
window.addDiagnostics=()=>{
  noticeStore.push({kind:'security',destination:'diagnostics',title:'模拟提示',message:'需要检查运行环境'});
  logStore.enqueue('WARN sample');
};
function Settings(props) {
 const [workspace,onWorkspaceChange]=React.useState({rootPath:'C:/Documents/Codex-Shell',custom:false});
 return h(PreferencesPanel,{...props,updates:useUpdateNotice(),workspace,onWorkspaceChange});
}
function Host({view}) {
 const [selected,setSelected]=React.useState('');
 const [closed,setClosed]=React.useState(false);
 const [sandboxSetup,setSandboxSetup]=React.useState({pending:false,error:''});
 const [sandboxReadiness,setSandboxReadiness]=React.useState('notConfigured');
 window.readySetup=()=>{setSandboxReadiness('ready');setSandboxSetup({pending:false,error:''})};
 if(closed)return h('button',{id:'reopen',onClick:()=>setClosed(false)},'重新打开');
 const close=()=>{window.closedCount=(window.closedCount||0)+1;setClosed(true)};
 if(view==='plugins')return h('div',{style:{margin:40}},
   h(PackageRows,{packages:[pkg],revision:0,scope:{cwd:'C:/work',threadId:'thread'},home:'C:/fixture',onManage:noop}),
   h(PluginAssistant,{ask:async({prompt,tools})=>{
     if(prompt!=='查看成员')throw Error('unexpected AI');
     const result=JSON.parse(tools[0].call({kind:'members'}));
     return result.items[0].name;
   },session:{codexHome:'C:/fixture',listSkills:loadSkills,extensions:{
     readMcpConfig:async()=>{throw Error('模拟读取失败')},
     listPackages:async()=>[],changePackage:async(home,op)=>{
       if(op.approvedMcpDigest!==pkg.digest)throw Error('Missing approval');
       if(!window.attempted){window.attempted=true;throw Error('模拟保存失败');}
       window.installed=true}},extensionsChanged:noop},onClose:noop}));
 if(view==='picker')return h('div',{className:'composer',style:{position:'absolute',bottom:12,left:'25%',width:'50%'}},
   h(SkillPicker,{codexHome:'C:/fixture',scope:{cwd:'C:/work',threadId:'thread'},selected:[],revision:0,onToggle:noop,onClose:close,
     loadSkills:async()=>[skills[0],...skills.filter(skill=>skill.pluginId)]}));
 if(view==='skills')return h('div',{style:{height:'100%',display:'grid',gridTemplateRows:'0 minmax(0,1fr) 0',gridTemplateColumns:'minmax(0,1fr)'}},h(SkillManagementPage,{catalog:{listPackages:async()=>[pkg],manage:item=>{window.managed=item.name},scope:{}},
   modules:{pages:[],library:{personal:[],pinned:[]},error:'',save:noop,reload:noop},onOpenModule:noop,
   mcp:{revision:0,onChanged:noop,readConfig:async()=>({version:"1",servers:{docs:{enabled:false},browser:{command:"npx"}}}),
     loadServers:async()=>[{name:"browser",runtimeStatus:"connected",authStatus:"unsupported",tools:{navigate:{},screenshot:{}},resources:[]},
       {name:"office",pluginId:"documents@openai-primary-runtime",runtimeStatus:"connected",authStatus:"unsupported",tools:{},resources:[]}],
     reloadServers:async()=>{},writeConfig:async()=>{},loginServer:noop,readResource:noop},
   loadSkills,revision:0,codexHome:'C:/fixture',setEnabled:async(_path,enabled)=>enabled,onChanged:noop,onClose:close,readSkillContent:async()=> '# 使用说明\\n\\n维护项目文档与当前实现。',onOpenSkillPath:noop}));
 if(view==='slash')return h('div',{className:'composer-wrap',style:{position:'absolute',bottom:0,left:'50%',transform:'translateX(-50%)'}},h('div',{className:'composer'},h('textarea',{defaultValue:'/', 'aria-label':'输入消息'}),h(SlashCommandMenu,{query:'',selectedIndex:0,hasThread:true,running:false,onHighlight:noop,usage:{modelContextWindow:10000,last:{totalTokens:2200},total:{totalTokens:5100}},onSelect:id=>{window.selectedCommand=id;setSelected(id)}}),h('span',null,selected)));
 if(view==='empty')return h(EmptyWorkspace);
 if(view==='context')return h(React.Fragment,null,h('button',{id:'anchor'},'操作'),h(ContextMenu,{label:'测试菜单',anchor:document.body,x:80,y:80,actions:[{label:'复制',icon:h(Copy),run:noop}],onClose:close,onError:noop}));
 return h(Settings,{initialSection:view,settings:{smartTitles:true,uiAnimations:true,customInstructions:'',theme:'light'},providerSettings:{schemaVersion:2,activeChannelId:null,channels:[]},onSaveProviderSettings:async()=>{},codexHome:'C:/fixture',codexHomeDisabled:false,windowsSandboxReadiness:sandboxReadiness,sandboxSetup,noticeStore,logStore,onSetupWindowsSandbox:async()=>{setSandboxSetup({pending:true,error:''});window.failSetup=()=>setSandboxSetup({pending:false,error:'沙箱配置服务不可用',detail:'orchestrator_helper_exit_nonzero: '+'long'.repeat(100)});return true},onChangeHome:async change=>{window.storageChange=change;if(change.migrate)throw Error('请选择空目录')},onClose:close,onSave:async()=>{}});
}
window.show=view=>root.render(h(Host,{key:view+Date.now(),view})); window.show('skills');
</script></body></html>` }));
  for (const [width, height] of [[1440, 900], [1280, 780], [1024, 720], [900, 700]]) {
    await page.setViewportSize({ width, height });
    await page.goto(`http://127.0.0.1:${process.argv[4] ?? 1435}/soft-notebook`);
    await page.waitForFunction(() => typeof window.show === "function");
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const theme of ["light", "dark"]) {
      await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
      if (theme === "dark") {
        const tinted = await page.evaluate(() => {
          const css = getComputedStyle(document.documentElement);
          return ['--surface-canvas','--surface-sidebar','--surface-panel','--surface-raised','--surface-selected','--surface-input','--surface-action','--accent-action'].filter(name => {
            const rgb = css.getPropertyValue(name).trim().slice(1).match(/../g).map(x => parseInt(x, 16));
            return Math.max(...rgb) - Math.min(...rgb) > 8;
          });
        });
        assert.deepEqual(tinted, [], 'dark surfaces and actions stay neutral gray');
      }
      const contrast = await page.evaluate(() => {
        const css = getComputedStyle(document.documentElement);
        const color = name => css.getPropertyValue(name).trim();
        const luminance = hex => {
          const values = hex.slice(1).match(/../g).map(x => parseInt(x, 16) / 255).map(x => x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4);
          return values[0] * .2126 + values[1] * .7152 + values[2] * .0722;
        };
        const ratio = (a, b) => (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
        const result = [];
        for (const foreground of ['--text-primary','--text-secondary','--text-muted','--accent-action','--text-conversation-primary']) {
          for (const background of ['--surface-canvas','--surface-panel','--surface-selected','--surface-input','--surface-reading','--surface-message','--surface-composer','--surface-code']) {
            result.push({foreground,background,ratio:ratio(luminance(color(foreground)),luminance(color(background)))});
          }
        }
        result.push({foreground:'action ink',ratio:ratio(luminance(color('--text-on-action')),luminance(color('--surface-action')))});
        for (const background of ['--accent-action','--accent-info']) {
          result.push({foreground:'marker ink',background,ratio:ratio(luminance(color('--text-on-accent')),luminance(color(background)))});
        }
        result.push({foreground:'danger ink',ratio:ratio(luminance(color('--text-on-danger')),luminance(color('--accent-danger')))});
        return result;
      });
      assert.deepEqual(contrast.filter(x => x.ratio < 4.5), [], `${theme} readable text contrast`);
      for (const view of ["skills", "slash", "appearance", "personalization", "runtime", "diagnostics", "empty", "context"]) {
        if (view === "runtime") await page.evaluate(()=>{window.deferUsage=true;});
        await page.evaluate(view => window.show(view), view);
        const locator = page.locator(view === "skills" ? ".skill-management-page" : view === "slash" ? ".slash-command-menu" : view === "empty" ? ".conversation-empty" : view === "context" ? ".explorer-context-menu" : ".preferences-modal");
        await locator.waitFor();
        assert(await locator.evaluate(el => {
          const r = el.getBoundingClientRect();
          return r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1;
        }), `${view} ${width} bounds`);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
        if (view === "empty") {
          assert.equal(await page.locator('.pet-player').count(), 0, 'no placeholder without local assets');
        }
        if (view === "skills") {
          const plugins = locator.getByRole("tab", { name: "插件包", exact: true });
          const mcp = locator.getByRole("tab", { name: "MCP" });
          const skills = locator.getByRole("tab", { name: "技能", exact: true });
          const builtinTab = locator.getByRole("tab", { name: "系统内置" });
          const personalTab = locator.getByRole("tab", { name: "个人" });
          const office = locator.getByRole("button",{name:/^栖舟办公/});
          await office.waitFor();
          const sourceBounds = () => locator.getByRole("tablist").last().evaluate(el => {
            const { left, top, height } = el.getBoundingClientRect();
            return [left, top, height];
          });
          const pluginBounds = await sourceBounds();
          await screenshot(page, `catalog-${theme}-${width}.png`);
          assert.match(await office.textContent(), /已启用 5 \/ 6/);
          await builtinTab.focus();
          await page.keyboard.press("ArrowRight");
          await locator.getByRole("tabpanel", { name: "个人" }).getByText("example", {exact:true}).waitFor();
          assert.equal(await page.getByText("code-review").count(), 0);
          assert(await personalTab.evaluate(el=>el===document.activeElement && el.matches(":focus-visible")));
          assert.equal(await office.count(), 0);
          assert.equal(await page.getByText(/openai-primary-runtime/).count(), 0);
          await screenshot(page, `personal-${theme}-${width}.png`);
          const installed = locator.getByRole("button", {name:/^example /});
          await installed.click();
          const members = locator.getByRole("region",{name:"包内技能"});
          await members.getByText("example:find-docs").waitFor();
          assert.equal(await members.getByText("由插件管理").count(), 2);
          assert.equal(await members.getByRole("switch").count(), 0);
          assert.equal(await members.getByRole("button",{name:/卸载/}).count(), 0);
          await locator.getByRole("button", {name:"管理插件"}).click();
          assert.equal(await page.evaluate(()=>window.managed), "example");
          await page.keyboard.press("Escape");
          assert(await installed.evaluate(el=>el===document.activeElement));
          await personalTab.focus();
          await page.keyboard.press("Home");
          const search = locator.getByRole("searchbox");
          const content = locator.locator('.workspace-page-content');
          await content.evaluate(el => el.style.width = "360px");
          assert(await locator.locator(".plugin-catalog-toolbar").evaluate(toolbar => {
            const [tabs, search] = toolbar.children;
            return toolbar.scrollWidth <= toolbar.clientWidth && search.clientWidth === toolbar.clientWidth &&
              tabs.getBoundingClientRect().bottom <= search.getBoundingClientRect().top;
          }), "narrow search fills a separate row below tabs");
          assert(await office.evaluate(el => el.scrollWidth <= el.clientWidth));
          await content.evaluate(el => el.style.removeProperty("width"));
          await search.fill("PPT");
          assert(await search.evaluate(el => getComputedStyle(el).outlineStyle === "none" &&
            getComputedStyle(el.parentElement).outlineStyle === "solid"), "search has a single focus ring");
          await office.focus();
          await page.keyboard.press("Enter");
          const back = locator.getByRole("button",{name:"返回内置插件"});
          await back.waitFor();
          assert(await back.evaluate(el=>el===document.activeElement));
          const member = locator.getByRole("button", {name:/^Excel 表格/});
          assert.equal(await locator.getByRole("switch").count(),6);
          await screenshot(page, `office-${theme}-${width}.png`);
          await content.evaluate(el => el.style.width = "360px");
          assert(await locator.locator(".package-members article").evaluateAll(rows => rows.every(row => {
            const toggle = row.querySelector('[role="switch"]');
            const bounds = toggle.getBoundingClientRect();
            return row.scrollWidth <= row.clientWidth && [-13.5, 13.5].every(offset => toggle.contains(
              document.elementFromPoint(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2 + offset)));
          })), "office switches have a 28px hit area in a narrow pane");
          const live = locator.getByRole("switch", { name: "Excel 实时控制 启用状态" });
          await live.focus();
          await page.keyboard.press("Space");
          await locator.locator(".package-heading").getByText("已启用 6 / 6").waitFor();
          assert(await live.evaluate(el => document.activeElement === el));
          await page.keyboard.press("Space");
          await locator.locator(".package-heading").getByText("已启用 5 / 6").waitFor();
          await content.evaluate(el => el.style.removeProperty("width"));
          await member.click();
          const skillDialog = page.getByRole("dialog");
          await skillDialog.getByRole("switch", {name:"Excel 表格 启用状态"}).waitFor();
          await page.keyboard.press("Escape");
          await skillDialog.waitFor({state:"detached"});
          assert(await member.evaluate(el=>el===document.activeElement));
          await page.keyboard.press("Escape");
          await office.waitFor();
          assert(await office.evaluate(el=>el===document.activeElement));
          assert.equal(await search.inputValue(),"PPT");
          await plugins.focus();
          await page.keyboard.press("ArrowRight");
          await locator.getByRole("region", { name: "MCP 服务器" }).waitFor();
          assert(await mcp.evaluate(el => el === document.activeElement));
          assert.equal(await page.getByRole("dialog").count(), 0);
          assert.equal(await search.inputValue(), "");
          await locator.getByRole("button", { name: "编辑 browser" }).waitFor();
          assert.deepEqual(await sourceBounds(), pluginBounds, "MCP and plugin sources align");
          assert.equal(await personalTab.getAttribute("aria-selected"), "true");
          assert.equal(await locator.locator('.mcp-connection-state[data-state="disabled"]').count(), 1);
          await screenshot(page, `mcp-${theme}-${width}.png`);
          await locator.getByRole("button", { name: "刷新", exact: true }).click();
          await locator.locator('.mcp-connection-state[data-state="connected"]').waitFor();
          await personalTab.press("Home");
          assert(await builtinTab.evaluate(el => el === document.activeElement && el.matches(":focus-visible")));
          await locator.getByText("office", {exact:true}).waitFor();
          assert.equal(await locator.getByRole("switch").count(), 0);
          assert.equal(await locator.getByRole("button", {name:"编辑 browser"}).count(),0);
          await screenshot(page, `mcp-system-${theme}-${width}.png`);
          await builtinTab.press("End");
          await search.fill("BRow");
          assert.equal(await locator.getByRole("switch").count(), 1);
          await content.evaluate(el => el.style.width = "360px");
          assert(await locator.locator(".mcp-workspace").evaluate(el => el.scrollWidth <= el.clientWidth));
          assert(await locator.locator(".plugin-source-toolbar").evaluate(el => {
            const [tabs, actions] = [...el.children].map(child => child.getBoundingClientRect());
            return tabs.right <= actions.left && actions.right <= el.getBoundingClientRect().right + 1;
          }), "MCP source tabs leave room for refresh and add");
          await locator.getByRole("button", { name: "编辑 browser" }).click();
          await page.getByLabel("可执行命令").fill("uvx");
          await page.getByRole("button", {name:"添加环境变量"}).click();
          await page.getByLabel("环境变量 1 变量名").fill("MODE");
          await page.getByLabel("环境变量 1 值").fill("local");
          await page.getByRole("button",{name:"流式 HTTP"}).click();
          await page.getByRole("button",{name:"添加请求头"}).click();
          assert(await locator.locator(".mcp-config-form").evaluate(el => el.scrollWidth <= el.clientWidth));
          await page.getByRole("button",{name:"STDIO"}).click();
          assert.equal(await page.getByLabel("环境变量 1 值").inputValue(),"local");
          assert(await locator.locator(".mcp-config-form").evaluate(el => el.scrollWidth <= el.clientWidth));
          await content.evaluate(el => el.style.removeProperty("width"));
          await skills.click();
          await page.getByText("Image Gen - Tuzi", { exact: true }).waitFor();
          assert.equal(await search.inputValue(), "");
          assert.equal(await office.count(),0);
          assert.equal(await locator.getByRole("region", { name:"MCP 服务器" }).count(),0);
          assert.deepEqual(await sourceBounds(), pluginBounds, "skills and plugin sources align");
          assert.equal(await page.getByText("code-review").count(),0);
          assert.equal(await page.getByText("example:find-docs").count(),0);
          await builtinTab.press("ArrowRight");
          assert(await personalTab.evaluate(el=>el===document.activeElement && el.matches(":focus-visible")));
          assert.equal(await page.getByText("code-review").count(),1);
          assert.equal(await page.getByText("Image Gen - Tuzi", {exact:true}).count(),0);
          assert.equal(await page.getByText("example:find-docs").count(),0);
          await screenshot(page, `personal-skills-${theme}-${width}.png`);
          await content.evaluate(el => el.style.width = "360px");
          assert(await locator.locator("article").evaluateAll(rows => rows.length === 2 && rows.every(el => el.scrollWidth <= el.clientWidth)));
          await content.evaluate(el => el.style.removeProperty("width"));
          await mcp.click();
          assert(await search.isDisabled());
          assert.equal(await search.inputValue(), "BRow");
          assert.equal(await page.getByLabel("可执行命令").inputValue(), "uvx");
          await locator.getByRole("button", { name: "取消", exact: true }).click();
          assert(await search.isEnabled());
          await plugins.click();
          assert.equal(await search.inputValue(), "PPT");
          await search.fill("");
          await skills.click();
          assert.equal(await personalTab.getAttribute("aria-selected"),"true");
          await personalTab.press("ArrowLeft");
          const update = locator.getByRole('button',{name:'更新为通用生图'});
          await update.waitFor();
          await locator.getByText('本地已修改').waitFor();
          const legacy = locator.getByRole('button',{name:'更新高德地图'});
          await legacy.click();
          const confirm = page.getByRole('dialog',{name:'更新高德地图？'});
          await confirm.waitFor();
          assert(await confirm.getByText('取消').evaluate(el => el === document.activeElement));
          await page.keyboard.press('Escape');
          await confirm.waitFor({state:'hidden'});
          assert(await legacy.evaluate(el => el === document.activeElement));
          assert.equal(await page.locator('.skill-management-icon svg').first().evaluate(el => el.getBoundingClientRect().width), 16);
          assert.equal(await page.locator('.skill-management-card').first().evaluate(el => getComputedStyle(el).borderTopWidth), '0px');
          for (const size of ['', '360px']) {
            await content.evaluate((el, size) => el.style.width = size, size);
            const rows = await locator.locator('article').evaluateAll(cards => cards.map(card => {
              const title = card.querySelector('strong').getBoundingClientRect();
              const actions = card.querySelector('.skill-management-actions');
              const button = actions.lastElementChild;
              const last = button.getBoundingClientRect();
              const hit = [-13.5, 13.5].every(offset => button.contains(document.elementFromPoint(
                last.left + last.width / 2, last.top + last.height / 2 + offset)));
              const rect = card.getBoundingClientRect();
              return { x: title.left, right: last.right, overlap: title.right > actions.getBoundingClientRect().left,
                centered: Math.abs(last.top + last.bottom - rect.top - rect.bottom) < 1,
                fits: card.scrollWidth <= card.clientWidth, hit };
            }));
            assert.equal(new Set(rows.map(row => row.x)).size, 1, 'skill titles align');
            assert.equal(new Set(rows.map(row => row.right)).size, 1, 'switch right edges align');
            assert(rows.every(row => row.fits && !row.overlap && row.centered), 'skill actions fit');
            const builtins = locator.getByRole('tabpanel', {name: '技能'});
            assert.equal(await builtins.getByRole('switch', {name: 'project-doc-audit 启用状态'}).count(), 1);
            assert(rows.slice(0, 6).every(row => row.hit), 'builtin controls have a 28px hit area');
          }
          await content.evaluate(el => el.style.removeProperty('width'));
          const first = locator.locator('article').first();
          await first.locator('.skill-management-main').focus();
          await page.keyboard.press('Tab');
          assert(await update.evaluate(el => el.matches(':focus-visible')));
          await page.keyboard.press('Tab');
          assert.equal(await locator.getByRole('button', { name: /^(安装|卸载)/ }).count(), 0);
          assert(await first.getByRole('switch').evaluate(el => el.matches(':focus-visible')));
          await page.getByRole('button', {name:/项目文档管理/}).first().click();
          await page.getByRole('dialog').waitFor();
          await page.getByText('维护项目文档与当前实现。',{exact:true}).waitFor();
          await screenshot(page, `skill-detail-${theme}-${width}.png`);
          await page.keyboard.press('Escape');
          await page.getByRole('dialog').waitFor({state:'detached'});
          await page.getByRole('button', {name:/项目文档管理/}).first().click();
          await page.getByRole('dialog').waitFor();
          await page.mouse.click(2,2);
          await page.getByRole('dialog').waitFor({state:'detached'});
          await screenshot(page, `independent-skills-${theme}-${width}.png`);
          await plugins.click();
          const create = page.getByRole("button", {name:"添加",exact:true});
          await create.focus();
          await page.keyboard.press("Enter");
          const menu = page.getByRole("menu",{name:"添加与管理"});
          await menu.waitFor();
          assert(await menu.getByText("安装插件").evaluate(el=>el===document.activeElement));
          await screenshot(page, `plugins-menu-${theme}-${width}.png`);
          await page.keyboard.press("End");
          assert(await menu.getByText("新建组合").evaluate(el=>el===document.activeElement));
          await page.keyboard.press("Escape");
          await menu.waitFor({state:"detached"});
          assert(await create.evaluate(el=>el===document.activeElement));
          await create.click();
          await page.mouse.click(2,2);
          await menu.waitFor({state:"detached"});
          await create.click();
          await page.keyboard.press("ArrowDown");
          await page.keyboard.press("Enter");
          const group = page.getByRole("dialog", {name:"新建组合"});
          await group.getByRole("checkbox", {name:/docs MCP/}).waitFor();
          assert(await group.getByLabel("组合名称").evaluate(el => el === document.activeElement));
          await group.getByLabel("组合名称").fill("项目助手");
          await group.getByRole("checkbox", {name:/项目文档管理/}).check();
          await group.getByRole("checkbox", {name:/docs MCP/}).check();
          assert(await group.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().bottom <= innerHeight));
          await screenshot(page, `plugin-group-${theme}-${width}.png`);
          await page.keyboard.press("Escape");
          await group.waitFor({state:"detached"});
          assert(await create.evaluate(el => el === document.activeElement));
          assert.equal(await page.getByText("项目助手", {exact:true}).count(),0);
        }
        if (view === "slash") {
          assert.equal(await page.getByRole('option').count(), 8);
          assert(await locator.getByText("当前已使用 22%").isVisible());
          assert(await locator.getByRole("option").evaluateAll(rows=>rows.every(row=>row.offsetHeight<=40)));
          assert.equal(await locator.locator("header").count(),0);
          assert.equal(await page.getByRole('option').first().evaluate(el=>getComputedStyle(el).borderTopWidth),'0px');
          await page.getByRole('option').first().click();
          assert.equal(await page.evaluate(()=>window.selectedCommand),'skills');
        }
        if (view === "diagnostics") {
          const clearNotices = page.getByRole('button',{name:'清空提示'});
          const clearLogs = page.getByRole('button',{name:'清空日志'});
          assert(await clearNotices.isDisabled() && await clearLogs.isDisabled());
          await page.evaluate(()=>window.addDiagnostics());
          await page.getByText('WARN sample').waitFor();
          await clearNotices.press('Enter');
          assert(await clearNotices.isDisabled() && await clearLogs.isEnabled());
          await clearLogs.click();
          assert(await clearLogs.isDisabled());
        }
        if (view === "runtime") {
          const home=page.locator('.codex-home-card');
          const choose=home.getByRole('button',{name:'更改位置'});
          const workspace=page.getByRole('region',{name:'普通对话工作目录'});
          const change=workspace.getByRole('button',{name:'更改位置'});
          const reset=workspace.getByRole('button',{name:'恢复默认'});
          await page.getByText('正在统计…').waitFor();
          const positions = () => Promise.all([choose.boundingBox(),change.boundingBox()]);
          const initial = await positions();
          await page.evaluate(()=>window.loadUsage());
          await home.getByRole('button',{name:'清理原目录'}).waitFor();
          assert.deepEqual(await positions(),initial,'storage usage must not move directory controls');
          assert.equal(initial[0].x,initial[1].x);
          const setup = page.getByRole('button',{name:'使用管理员权限配置'});
          const setupBox = await setup.boundingBox();
          assert.equal(setupBox.x+setupBox.width,initial[0].x+initial[0].width);
          await screenshot(page,`directories-${theme}-${width}.png`);
          await page.evaluate(()=>{window.workspaceWrites=0; window.cancelPicker=true;});
          await change.click();
          assert.equal(await page.evaluate(()=>window.workspaceWrites),0);
          await page.evaluate(()=>{window.cancelPicker=false; window.rejectWorkspace=true;});
          await change.click();
          await workspace.getByRole('alert').waitFor();
          assert.equal(await reset.count(),0);
          await page.evaluate(()=>{window.rejectWorkspace=false;});
          await change.press('Enter');
          await reset.waitFor();
          assert(await workspace.evaluate(el=>el.scrollWidth<=el.clientWidth));
          assert.equal(await home.locator('strong').first().innerText(),'C:/fixture');
          await workspace.getByRole('button',{name:'打开目录'}).click();
          assert.equal(await page.evaluate(()=>window.revealed),'D:/'+'long-path-'.repeat(9));
          await reset.click();
          await workspace.getByText('C:/Documents/Codex-Shell').waitFor();
          await page.waitForFunction(()=>document.activeElement?.innerText==='更改位置');
          assert(await change.evaluate(el=>el===document.activeElement));
          await page.getByText('附件 2.0 KB').waitFor();
          const cleanup=page.getByRole('button',{name:'清理原目录'});
          const preview=page.getByRole('dialog',{name:'清理原目录'});
          const ink=button=>button.evaluate(el=>getComputedStyle(el).color);
          await page.mouse.move(0,0);
          assert.equal(await ink(cleanup),await ink(choose));
          await cleanup.hover();
          const dangerInk=await ink(cleanup);
          assert.notEqual(dangerInk,await ink(choose));
          await page.evaluate(()=>window.cleaned=false);
          await cleanup.click();
          await preview.getByText(/可清理 3 个/).waitFor();
          assert.equal(await ink(preview.getByText('永久清理')),dangerInk);
          assert(await preview.evaluate(el=>el.scrollWidth<=el.clientWidth && el.getBoundingClientRect().bottom<=innerHeight));
          await page.keyboard.press('Escape');
          await preview.waitFor({state:'hidden'});
          assert(!await page.evaluate(()=>window.cleaned));
          assert(await cleanup.evaluate(el=>el===document.activeElement));
          await cleanup.click();
          await preview.getByText('永久清理').click();
          await preview.getByText(/已清理 3 个/).waitFor();
          await preview.getByText('关闭').click();
          await choose.click();
          const dialog=page.locator('.storage-dialog[aria-labelledby="storage-title"]');
          await dialog.waitFor({timeout:3000});
          assert(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth && el.getBoundingClientRect().bottom<=innerHeight));
          assert(await dialog.getByRole('radio',{name:/迁移现有/}).isChecked());
          await page.keyboard.press('Escape');
          await dialog.waitFor({state:'hidden'});
          await choose.click();
          await dialog.getByText('迁移并切换').click();
          await dialog.getByText('请选择空目录').waitFor();
          await dialog.getByText('仅切换目录').click();
          await dialog.getByText('确认切换').click();
          assert.equal(await page.evaluate(()=>window.storageChange.migrate),false);
          await home.getByRole('button',{name:'恢复默认'}).click();
          await dialog.getByText('确认切换').click();
          assert.equal(await page.evaluate(()=>window.storageChange.path),null);
          await setup.click();
          assert.deepEqual(await page.getByRole('button',{name:'正在配置…'}).boundingBox(),setupBox);
          assert(await choose.isDisabled());
          assert(await change.isDisabled());
          assert(await cleanup.isDisabled());
          assert(await page.getByRole('button',{name:'正在配置…'}).isDisabled());
          await page.evaluate(()=>window.failSetup());
          assert.deepEqual(await page.getByRole('button',{name:'重新配置'}).boundingBox(),setupBox);
          await page.getByRole('alert').filter({hasText:'沙箱配置服务不可用'}).waitFor();
          assert(await page.getByRole('button',{name:'重新配置'}).isEnabled());
          const sandbox = page.locator('.sandbox-preferences-card');
          const details = sandbox.locator('details');
          assert.equal(await details.evaluate(el=>el.open),false);
          await page.getByRole('button',{name:'重新配置'}).focus();
          await page.keyboard.press('Tab');
          assert(await details.locator('summary').evaluate(el=>el===document.activeElement));
          await page.keyboard.press('Enter');
          assert(await details.evaluate(el=>el.open && el.scrollWidth<=el.clientWidth));
          await sandbox.getByRole('button',{name:'重新配置'}).click();
          const retrying=sandbox.getByRole('button',{name:'正在配置…'});
          assert(await retrying.isDisabled());
          assert.deepEqual(await retrying.boundingBox(),setupBox);
          assert.equal(await sandbox.locator('details,[role="alert"]').count(),0);
          assert(await choose.isDisabled() && await change.isDisabled() && await cleanup.isDisabled());
          await page.evaluate(()=>window.readySetup());
          await sandbox.getByText('已就绪').waitFor();
          assert.equal(await sandbox.locator('button,details,[role="alert"]').count(),0);
        }
        if (view === "personalization") {
          const reminders=page.getByRole('switch',{name:'后台任务提醒'});
          assert.equal(await reminders.getAttribute('aria-checked'),'true');
          await reminders.click();
          assert.equal(await reminders.getAttribute('aria-checked'),'false');
          await reminders.click();
          const toggle=page.getByRole('switch',{name:'智能命名'});
          await toggle.focus();
          assert.equal(await toggle.getAttribute('aria-checked'),'true');
          await page.keyboard.press('Space');
          assert.equal(await toggle.getAttribute('aria-checked'),'false');
          assert(await toggle.evaluate(el=>el.getBoundingClientRect().width>=28 && el.getBoundingClientRect().bottom<=innerHeight));
          await toggle.click();
          assert.equal(await toggle.getAttribute('aria-checked'),'true');
        }
        if (view === "appearance") {
          await page.keyboard.press('Tab');
          await page.getByRole('radio',{name:/浅色/}).focus();
          assert.equal(await page.getByRole('radio',{name:/浅色/}).evaluate(el=>getComputedStyle(el.closest('label')).outlineStyle),'solid');
          await page.getByRole('radio',{name:/深色/}).click();
          assert.equal(await page.getByRole('radio',{name:/深色/}).isChecked(),true);
          const system = page.getByRole('radio',{name:'跟随系统'});
          await system.check();
          await checkThemePreview(page);
          await page.getByRole('radio',{name:theme === 'light' ? /浅色/ : /深色/}).click();
        }
        const undersized = await locator.locator('button,input,textarea,small,p,strong,span').evaluateAll(elements => elements.filter(el=>el.getClientRects().length && el.textContent.trim() && parseFloat(getComputedStyle(el).fontSize)<11).map(el=>el.textContent));
        assert.deepEqual(undersized, [], `${view} minimum typography`);
        await screenshot(page, `${view}-${theme}-${width}.png`);
        if (!["skills","slash","empty"].includes(view)) {
          await page.keyboard.press('Escape');
          await page.getByRole('button',{name:'重新打开'}).waitFor();
        }
      }
      await page.evaluate(() => {window.discarded=false;window.installed=false;window.show("plugins");});
      const assistant = page.getByRole("dialog");
      await assistant.getByLabel("插件需求").fill("C:/fixture/example.zip");
      await assistant.getByRole("button",{name:"检查来源"}).click();
      await assistant.getByText("确认安装").waitFor();
      await assistant.locator("summary").click();
      assert(await assistant.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().bottom <= innerHeight));
      await screenshot(page, `plugin-preview-${theme}-${width}.png`);
      await assistant.getByText("取消").click();
      await assistant.getByLabel("插件需求").waitFor();
      assert(await page.evaluate(()=>window.discarded && !window.installed));
      await assistant.getByLabel("插件需求").fill("查看成员");
      await assistant.getByText("询问 AI").click();
      await assistant.getByText("image-gen",{exact:true}).waitFor();
      await assistant.getByRole("alert").filter({hasText:"MCP"}).waitFor();
      await page.evaluate(()=>{window.attempted=false;});
      for (const cancel of [true,false]) {
        await assistant.getByLabel("插件需求").fill("C:/fixture/service.zip");
        await assistant.getByRole("button",{name:"检查来源"}).click();
        const allow = assistant.getByRole("checkbox");
        const confirm = assistant.getByText("确认安装");
        await allow.waitFor();
        assert(!await allow.isChecked() && await confirm.isDisabled());
        assert(await assistant.evaluate(el=>el.scrollWidth<=el.clientWidth && el.getBoundingClientRect().top>=0));
        await allow.focus();
        await page.keyboard.press("Space");
        assert(await confirm.isEnabled());
        if(cancel) {
          await screenshot(page,`plugin-service-${theme}-${width}.png`);
          await assistant.getByText("取消").click();
          assert(!await page.evaluate(()=>window.attempted));
        } else {
          await confirm.click();
          await assistant.getByText("模拟保存失败").waitFor();
          assert(!await page.evaluate(()=>window.installed));
          await confirm.click();
          await assistant.getByText("安装成功。").waitFor();
          assert(await page.evaluate(()=>window.installed));
        }
      }
      assert(await assistant.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().bottom <= innerHeight));
      await page.keyboard.press("Escape");
      await page.getByLabel("设置范围").selectOption("project:c:/work");
      const mode=page.getByLabel("example 使用方式");
      await mode.selectOption("off");
      await page.getByText(/当前禁用/).waitFor();
      await page.getByLabel("设置范围").selectOption("thread:thread");
      await mode.selectOption("always");
      await page.getByText(/当前始终可用/).waitFor();
      await mode.selectOption("");
      await page.getByText(/当前禁用/).waitFor();
      await page.evaluate(() => window.show("picker"));
      await page.getByText("Image Gen - Tuzi").waitFor();
      assert.equal(await page.getByText("example:find-docs").count(),0);
      const search=page.getByPlaceholder("搜索技能或组合");
      await search.fill("栖舟办公");
      await search.press("ArrowDown");
      assert(await page.locator(".skill-picker .command-panel-list button").first().evaluate(el=>el===document.activeElement));
      await page.keyboard.press("ArrowUp");
      assert(await search.evaluate(el=>el===document.activeElement));
      await screenshot(page, `picker-${theme}-${width}.png`);
      assert.equal(await page.locator(".skill-picker .command-panel-list button").count(), 5);
      assert.equal(await page.getByText("Excel 实时控制").count(), 0);
    }
    await page.evaluate(()=>document.documentElement.dataset.theme='system');
    await page.emulateMedia({colorScheme:'dark'});
    assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--surface-canvas').trim()),'#181818');
    await page.emulateMedia({colorScheme:'light'});
    assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--surface-canvas').trim()),'#F8F8FA');
    console.log(`${width}x${height}: skills, menus, settings, empty state, portals, contrast and system theme passed`);
  }
  assert.deepEqual(errors, []);

} finally { await browser.close(); }
