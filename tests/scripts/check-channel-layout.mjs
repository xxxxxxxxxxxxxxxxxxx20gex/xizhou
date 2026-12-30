import { screenshot } from './screenshot.mjs';
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

// 模型中转渠道设置与对话高级设置的四尺寸布局、字号、焦点与 reduced-motion 检查。
// 与 check-extension-layout.mjs 相同，需要外部提供 Playwright 模块和浏览器可执行文件：
//   pnpm dev --host 127.0.0.1 --port 1435
//   pnpm test:channel-layout <playwright/index.mjs 绝对路径> <浏览器可执行文件绝对路径> [端口]
const module = await import(pathToFileURL(process.argv[2]).href);
const { chromium } = module.default ?? module;
const browser = await chromium.launch({ executablePath: process.argv[3], headless: true });
const port = process.argv[4] ?? "1435";
const page = await browser.newPage();
page.setDefaultTimeout(9000);
page.setDefaultNavigationTimeout(45000);
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));

const fixture = `
const conversation = {modelId:"deepseek-flash",reasoningEffort:null,reasoningSummary:null,verbosity:null,serviceTier:"default"};
const providerSettings = {schemaVersion:2,activeChannelId:"openai-1",channels:[
 {id:"openai-1",vendor:"openai",name:"OpenAI 官方",baseUrl:"https://api.openai.com/v1",catalog:{kind:"vendorDefault"},conversation:{modelId:"gpt-5.6-sol",reasoningEffort:null,reasoningSummary:null,verbosity:null,serviceTier:"default"}},
 {id:"deepseek-2",vendor:"deepseek",name:"DeepSeek 官方直连备用路由",baseUrl:"https://api.deepseek.com",catalog:{kind:"vendorDefault"},conversation},
 {id:"gateway-3",vendor:"gateway",name:"备用中转",baseUrl:"https://gateway.doublell.online/v1/",catalog:{kind:"vendorDefault"},conversation},
]};
const models = [{id:"deepseek-flash",model:"deepseek-flash",upgrade:null,upgradeInfo:null,availabilityNux:null,displayName:"DeepSeek Flash",description:"",modelSpecialty:null,hidden:false,supportedReasoningEfforts:[{reasoningEffort:"low",description:""}],defaultReasoningEffort:"low",inputModalities:["text"],supportsPersonality:false,multiAgentVersion:null,additionalSpeedTiers:[],serviceTiers:[],defaultServiceTier:null,isDefault:true}];
function SettingsHost() {
  const [settings,setSettings] = React.useState(providerSettings);
  const session = {
    sideChat:{hasContent:()=>false},
    acquireRuntimeChange:()=>noop, listModels:async()=>models,
    restart:()=>new Promise(resolve=>{window.finishRestart=resolve;}),
  };
  const {save,syncFailure} = useProviderSettingsSave(settings,setSettings,session,true);
  return React.createElement(PreferencesPanel,{
    updates:useUpdateNotice(),acquireRuntimeChange:session.acquireRuntimeChange,settings:{customInstructions:"",theme:"dark",smartTitles:false,uiAnimations:true},
    providerSettings:syncFailure?.settings ?? settings,keyedChannels:settings.channels.map(item=>item.id),onSaveProviderSettings:save,providerSyncError:syncFailure?.message,initialSection:"providers",
    codexHome:"C:/cs",codexHomeDisabled:false,windowsSandboxReadiness:"notConfigured",
    noticeStore:new RuntimeNoticeStore(),logStore:new RuntimeLogStore(),onSetupWindowsSandbox:async()=>true,
    onClose:()=>{window.__closed=(window.__closed||0)+1;},
    onSave:()=>new Promise((_,reject)=>{window.failSave=()=>reject(new Error('偏好写入失败'));}),
  });
}
const routes = Array.from({length:1000}, (_, i)=>({id:"Relay-"+i,protocol:i % 2 ? "chat" : "responses"}));
const singleRelay = {...providerSettings, channels:[{...providerSettings.channels[0], name:"多模型中转", vendor:"gateway",
  catalog:{kind:"gateway", models:routes}, conversation:{...conversation,modelId:"Relay-0"}}]};
function AdvancedHost({relay}) {
  const [settings, setSettings] = React.useState(relay ? singleRelay : {...providerSettings,channels:[
    {...providerSettings.channels[0], catalog:{kind:"gateway",models:[
      {id:"gpt-5.6-sol",protocol:"responses"}, {id:"deepseek-flash",protocol:"responses"}
    ]}}, ...providerSettings.channels.slice(1)
  ]});
  const switching = React.useRef(false);
  const session = {
    sideChat:{hasContent:()=>false},
    acquireRuntimeChange() { switching.current = true; return () => { switching.current = false; }; },
    restart: () => new Promise(resolve => { window.finishRestart = resolve; }),
    listModels: async () => models,
  };
  const {save} = useProviderSettingsSave(settings, setSettings, session, true);
  const loadMetadata = React.useCallback(async () => {
    window.panelReads = (window.panelReads ?? 0) + 1;
    if (switching.current) throw new Error('运行环境正在切换，请稍后重试');
    return [...models, {...models[0],id:"gpt-5.6-sol",model:"gpt-5.6-sol",
      supportedReasoningEfforts:["low","medium","high","xhigh","max","ultra","persistent"].map(reasoningEffort=>({reasoningEffort,description:""})),
      serviceTiers:[{id:"priority",name:"Fast",description:""}]}];
  }, [settings]);
  return React.createElement(ModelSettingsPanel, {
    settings: createModelDirectory(settings).defaultModel,
    providerSettings: settings, loadModels:createModelDirectory(settings).choices, loadMetadata, onClose:noop,
    onManageChannels:()=>{window.__managed=(window.__managed||0)+1;},
    onSave: async ({channelId, conversation, requiresRestart}) => {
      await save({...settings, activeChannelId:channelId, channels: settings.channels.map(channel=>channel.id===channelId ? {...channel, conversation} : channel)}, requiresRestart);
      window.chosen = conversation.modelId;
      root.render(null);
    },
  });
}
function QuickHost({scope}) {
  const catalog = React.useMemo(() => createModelDirectory({...singleRelay,channels:[
    {...singleRelay.channels[0],id:"relay-two",name:"备用中转",catalog:{kind:"gateway",models:routes.slice(0,2)}},
    ...singleRelay.channels
  ]}), []);
  const [settings,setSettings] = React.useState(catalog.defaultModel);
  const loadModels = catalog.choices;
  const onChange = next => {window.chosen = next.modelId;setSettings(next);};
  const props = {settings,loadModels,onChange,protocol:scope==="工坊"?undefined:"responses"};
  return React.createElement("div",{className:"composer-actions",style:{position:"fixed",bottom:48,right:64}},
    scope ? React.createElement(ScopedModelPicker,{...props,scope,followsMain:false})
      : React.createElement("div",{className:"model-picker-anchor"},React.createElement(ModelQuickPicker,{...props,onClose:noop})));
}
window.show = (kind) => {
  window.chosen = null;
  window.finishRestart = null;
  if (kind === "effort") {
    window.changes = [];
    function EffortHost() {
      const [effort, setEffort] = React.useState();
      const settings = {...singleRelay, channels:[{...singleRelay.channels[0],
        conversation:{...conversation,modelId:"claude-opus-5-6"},
        catalog:{kind:"gateway",models:[{id:"claude-opus-5-6",protocol:"claude",effort}]}}]};
      return React.createElement("div",{className:"composer-actions",style:{position:"fixed",bottom:32,right:90}},
        React.createElement("div",{className:"model-picker-anchor"},
          React.createElement(EffortPicker,{model:createModelDirectory(settings).defaultModel,settings,
            onOpen:noop,onApply:async value=>{
              window.changes.push(value);
              await new Promise(resolve => setTimeout(resolve, 35));
              setEffort(value);
              return true;
            }})));
    }
    root.render(React.createElement(EffortHost));
    return;
  }
  if (kind === 'quick' || kind === '侧聊' || kind === '工坊') {
    root.render(React.createElement(QuickHost,{key:kind,scope:kind==="quick" ? "" : kind}));
    return;
  }
  localStorage.removeItem('xizhou.update-check');
  const content = kind === "providers"
    ? React.createElement(SettingsHost)
    : React.createElement(AdvancedHost,{key:kind,relay:kind==="relay"});
  root.render(content);
};
`;

await page.route("**/channel-check", (route) => route.fulfill({ contentType: "text/html", body: `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body><div id="root"></div><script type="module">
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
await import("/src/features/commands/ExtensionManagement.css");
await import("/src/features/preferences/PreferencesPanel.css");
const {useUpdateNotice} = await import("/src/features/preferences/useUpdateNotice.ts");
window.updateIPC = {
  transformCallback:()=>1,
  invoke:async (command, args) => {
    if (command === "plugin:updater|check") return {rid:42,version:"1.2.3",date:"2026-12-19",body:"升级前请备份完整的数据目录。\\n• 优化会话切换和文件预览。\\n• 支持关闭设置后继续下载。"};
    if (command === "download_update") {
      args.onProgress.onmessage([25,100]);
      return new Promise(resolve=>{window.finishDownload=()=>resolve(43);});
    }
    if (command === "cancel_update") {window.finishDownload();return;}
    if (command === "install_update") throw Error("安装器启动失败");
    if (command === "plugin:resources|close") return;
    throw Error("Unexpected IPC: " + command);
  }
};
const {PreferencesPanel} = await import("/src/features/preferences/PreferencesPanel.tsx");
const {ModelQuickPicker} = await import("/src/features/models/ModelQuickPicker.tsx");
const {ScopedModelPicker} = await import("/src/features/models/ScopedModelPicker.tsx");
const {createModelDirectory} = await import("/src/features/models/modelDirectory.ts");
const {EffortPicker} = await import("/src/features/models/EffortPicker.tsx");
const {ModelSettingsPanel} = await import("/src/features/models/ModelSettingsPanel.tsx");
const {useProviderSettingsSave} = await import("/src/features/models/useProviderSettingsSave.ts");
const {RuntimeLogStore} = await import("/src/features/runtime/runtimeLogStore.ts");
const {RuntimeNoticeStore} = await import("/src/features/runtime/runtimeNoticeStore.ts");
const root = ReactDOM.createRoot(document.getElementById("root"));
const noop = () => {};
${fixture}
window.show("providers");
</script></body></html>` }));

const modelTrigger = page.getByRole("button", { name: /^新对话默认模型：/ });
const modelList = page.getByRole("dialog", { name: "新对话默认模型", exact: true });

function recordOpenedUrls() {
  return page.evaluate(() => {
    window.opened = [];
    window.__TAURI_INTERNALS__ = {invoke:async (method, args) => window.opened.push([method, args.url])};
  });
}

function modelLayout() {
  return page.locator(".settings-modal").evaluate(modal => {
    const body = modal.querySelector(".settings-body");
    const controls = modal.querySelectorAll("header, .channel-model-trigger, .model-settings-group h3, footer button");
    return {
      bounds: [modal, ...controls].map(el => el.getBoundingClientRect().toJSON()),
      scroll: [body.scrollTop, body.scrollHeight, body.clientHeight],
    };
  });
}

async function assertSurface(kind, viewport) {
  const label = kind === "providers" ? "模型渠道" : "模型与回答偏好";
  await page.getByText(label).first().waitFor();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  assert.equal(overflow, false, `${kind} ${viewport} horizontal overflow`);
  const smallText = await page.locator("button,input,label,small,p,strong,span").evaluateAll((elements) => elements
    .filter((element) => element.offsetParent !== null && element.textContent.trim() !== "" && parseFloat(getComputedStyle(element).fontSize) < 11)
    .map((element) => `${getComputedStyle(element).fontSize}:${element.textContent.trim().slice(0, 24)}`));
  assert.deepEqual(smallText, [], `${kind} ${viewport} text minimum`);
  const modalOutside = await page.evaluate(() => {
    const modal = document.querySelector(".preferences-modal, .settings-modal");
    if (!modal) return "missing modal";
    const rect = modal.getBoundingClientRect();
    return rect.left < 0 || rect.top < 0 || rect.right > innerWidth + 0.5 || rect.bottom > innerHeight + 0.5
      ? `modal ${JSON.stringify(rect)} in ${innerWidth}x${innerHeight}`
      : "";
  });
  assert.equal(modalOutside, "", `${kind} ${viewport} modal bounds`);
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement !== document.body), true, `${kind} ${viewport} focus`);
}

try {
  await page.goto(`http://127.0.0.1:${port}/channel-check`);
  await page.waitForFunction(() => typeof window.show === "function");
  for (const [width, height] of [[1440, 900], [1280, 780], [1024, 720], [900, 700]]) {
    const viewport = `${width}x${height}`;
    await page.setViewportSize({ width, height });
    for (const theme of ["light", "dark"]) {
      await page.evaluate(value => document.documentElement.dataset.theme = value, theme);
      await page.evaluate(() => window.show("effort"));
      const trigger = page.locator(".effort-trigger");
      await trigger.click();
      const slider = page.getByRole("slider", {name:"推理强度"});
      assert.equal(await page.locator(".effort-popup footer").count(), 0);
      await slider.focus();
      await slider.press("ArrowRight");
      await slider.press("ArrowRight");
      await page.keyboard.down("End");
      assert.equal(await slider.getAttribute("aria-valuetext"), "最大");
      assert.deepEqual(await page.evaluate(() => window.changes), []);
      await page.keyboard.up("End");
      await page.getByRole("button", {name:"推理强度：最大"}).waitFor();
      assert.deepEqual(await page.evaluate(() => window.changes), ["max"]);
      await page.keyboard.press("Escape");
      await trigger.click();
      assert.equal(await slider.getAttribute("aria-valuetext"), "最大");
      const track = await page.locator(".effort-track").boundingBox();
      const y = track.y + track.height/2;
      await page.mouse.move(track.x + track.width, y);
      await page.mouse.down();
      await page.mouse.move(track.x + track.width * 0.4, y, {steps:12});
      assert.equal(await slider.getAttribute("aria-valuetext"), "中");
      assert.deepEqual(await page.evaluate(() => window.changes), ["max"]);
      await screenshot(page, `effort-popup-${theme}-${width}.png`);
      await page.mouse.up();
      await page.getByRole("button", {name:"推理强度：中"}).waitFor();
      assert.deepEqual(await page.evaluate(() => window.changes), ["max","medium"]);
      assert.equal(await slider.getAttribute("aria-valuetext"), "中");
      await page.locator(".effort-popup").getByTitle("恢复默认").click();
      await page.getByRole("button", {name:"推理强度：默认"}).waitFor();
      assert.deepEqual(await page.evaluate(() => window.changes), ["max","medium",null]);
      assert.equal(await slider.getAttribute("aria-valuetext"), "默认");
      await slider.press("ArrowRight");
      await page.keyboard.press("Tab");
      await page.getByRole("button", {name:"推理强度：低"}).waitFor();
      assert.deepEqual(await page.evaluate(() => window.changes), ["max","medium",null,"low"], "Tab keeps released keys");
      assert.equal(await page.evaluate(() => document.activeElement.title), "恢复默认", "saving respects the new focus");
      await slider.press("ArrowRight");
      await page.mouse.click(10, 10);
      await page.locator(".effort-popup").waitFor({ state: "hidden" });
      assert.deepEqual(await page.evaluate(() => window.changes), ["max","medium",null,"low","medium"], "outside click commits once");
      await trigger.click();
      await slider.press("End");
      await page.keyboard.press("Escape");
      await trigger.click();
      assert.equal(await slider.getAttribute("aria-valuetext"), "中");
      await slider.press("ArrowRight");
      await page.locator(".effort-popup").getByTitle("low").click();
      await page.waitForTimeout(400);
      assert.deepEqual(await page.evaluate(() => window.changes), ["max","medium",null,"low","medium","low"], "Escape cancels and a click supersedes pending keys");
      assert.equal(await slider.getAttribute("aria-valuetext"), "低");
      await trigger.click();
      assert.equal(await slider.count(), 0);
      for (const kind of ["providers", "advanced"]) {
        await page.evaluate((view) => window.show(view), kind);
        await assertSurface(kind, viewport);
        await screenshot(page, `${kind}-${theme}-${width}.png`);
        if (kind === "advanced") {
          const dialog = page.getByRole("dialog", { name: "模型与回答偏好" });
          await dialog.getByRole("button", { name: "保存配置" }).focus();
          await page.keyboard.press("Tab");
          assert.equal(await dialog.getByRole("button", { name: "关闭高级设置" }).evaluate(el => el === document.activeElement), true);
          await dialog.getByRole("button", { name: "持续" }).click();
          await dialog.getByRole("button", { name: "快速" }).waitFor();
          const levels = dialog.getByRole("group", { name: "推理强度" });
          assert(await levels.locator(".effort-labels button").evaluateAll(buttons=>buttons.length===8 && buttons.every(button=>
            button.scrollWidth<=button.clientWidth && button.getBoundingClientRect().top===buttons[0].getBoundingClientRect().top
            && getComputedStyle(button).boxShadow==="none")));
          await screenshot(page, `efforts-${theme}-${width}.png`);
          const manage = page.getByRole("button", { name: "管理渠道", exact: true });
          assert.equal(await manage.evaluate(el => el.closest(".channel-picker")), null);
          assert.equal((await manage.boundingBox()).height, 28);
          await manage.focus();
          const managed = await page.evaluate(() => window.__managed ?? 0);
          await page.keyboard.press("Enter");
          assert.equal(await page.evaluate(() => window.__managed), managed + 1);
          const layout = await modelLayout();
          await modelTrigger.click();
          assert.deepEqual(await modelLayout(), layout, "opening the list must not move the dialog or its actions");
          assert.equal(await dialog.getByRole("searchbox").count(),0);
          const choice = modelList.getByRole("button", { name: "deepseek-flash" });
          assert.equal((await choice.boundingBox()).height, 32);
          assert.equal(await dialog.getByText(/DeepSeek 官方|备用中转|OpenAI 官方/).count(),0);
          assert.deepEqual(await dialog.locator(".model-choice-name").allTextContents(),["gpt-5.6-sol","deepseek-flash"]);
          assert.equal(await dialog.getByText(/#\d|xz-/).count(),0);
          await page.keyboard.press("ArrowDown");
          assert(await choice.evaluate(el => el === document.activeElement));
          await page.keyboard.press("Escape");
          assert(await modelTrigger.evaluate(el => el === document.activeElement));
          assert.deepEqual(await modelLayout(), layout, "dismissing the list must preserve positions");
          for (const key of ["Tab", "Shift+Tab"]) {
            await modelTrigger.press("Enter");
            await modelList.waitFor();
            await page.keyboard.press(key);
            await modelList.waitFor({ state: "hidden" });
            assert(await dialog.evaluate(el => el.contains(document.activeElement)), `${key} must stay in settings`);
          }
          await modelTrigger.click();
          await dialog.getByRole("heading", { name: "模型与回答偏好" }).click();
          assert.equal(await modelList.count(), 0);
          await modelTrigger.click();
          await choice.click();
          assert.equal(await modelTrigger.innerText(), "deepseek-flash");
          assert.deepEqual(await modelLayout(), layout, "fewer preference rows must not move the footer");
          await assertSurface(kind, viewport);
          const save = dialog.locator('footer .primary-button');
          assert.equal(await dialog.getByRole("status").count(), 0);
          assert.equal(await dialog.getByText(/回答详细程度|推理摘要|服务层级/).count(),0);
          await modelTrigger.click();
          await modelList.getByRole("button", { name: "gpt-5.6-sol" }).click();
          assert.deepEqual(await modelLayout(), layout, "restoring all preferences must keep the dialog anchored");
          await dialog.getByRole("button", {name:"适中"}).click();
          const reads = await page.evaluate(() => window.panelReads);
          const bounds = await dialog.boundingBox();
          const button = await save.boundingBox();
          await save.click();
          await dialog.getByRole('button', { name: '正在保存' }).waitFor();
          assert(await save.isDisabled());
          await page.keyboard.press('Escape');
          await screenshot(page, `saving-${theme}-${width}.png`);
          assert.deepEqual({errors: await dialog.getByRole('alert').allTextContents(), bounds: await dialog.boundingBox(), button: await save.boundingBox()},
            {errors: [], bounds, button}, `${viewport} ${theme} channel save`);
          if (width === 900) {
            await page.evaluate(() => window.finishRestart(false));
            await dialog.getByText(/配置已保存，但运行状态同步失败/).waitFor();
            assert.deepEqual(await dialog.boundingBox(), bounds, 'restart failure must not shift the dialog');
            assert.deepEqual(await save.boundingBox(), button, 'restart failure must not shift the button');
            await screenshot(page, `failed-${theme}-${width}.png`);
            await save.click();
            await dialog.getByRole('button', { name: '正在保存' }).waitFor();
            assert.equal(await dialog.getByRole('alert').count(), 0);
          }
          await page.evaluate(() => window.finishRestart(true));
          await dialog.waitFor({state:'detached'});
          assert.equal(await page.evaluate(() => window.panelReads), reads, 'panel must not reload the catalog during a switch or retry');
        }
        if (kind === "providers") {
          const row = page.getByRole('article', {name:'DeepSeek 官方直连备用路由'});
          const actions = row.getByRole('button');
          const actionBoxes = await actions.evaluateAll(buttons => buttons.map(button => {
            const {left,top,width,height} = button.getBoundingClientRect();
            const hit = x => button.contains(document.elementFromPoint(x,top + height/2));
            return {left,top,width,height,reachable:hit(left+2) && hit(left+width-2)};
          }));
          assert.equal(actionBoxes.length,2);
          assert(actionBoxes.every(box=>box.reachable && box.height>=28 && box.width>=28 && box.top===actionBoxes[0].top));
          assert.equal(await page.getByRole("button",{name:"激活"}).count(),0);
          const primary = page.getByLabel("使用渠道 OpenAI 官方");
          const backup = page.getByLabel("使用渠道 备用中转");
          assert(await primary.isChecked());
          assert.equal(await page.locator(".channel-row").getByText(/#\d/).count(),0);
          const website = page.getByRole("link", {name:"gateway.doublell.online"});
          await recordOpenedUrls();
          await website.click();
          await website.press("Enter");
          assert.deepEqual(await page.evaluate(() => window.opened), Array(2).fill(["plugin:opener|open_url", "https://gateway.doublell.online/"]));
          assert(await primary.isChecked());
          await page.evaluate(() => { delete window.__TAURI_INTERNALS__; });
          await backup.check();
          assert(await backup.isChecked());
          await primary.check();
          assert.equal(await page.evaluate(()=>window.finishRestart),null);
          const add = page.getByRole('button',{name:'新增渠道',exact:true});
          assert.equal(await add.count(),1);
          await add.click();
          await page.getByRole('heading',{name:'新增渠道'}).waitFor();
          assert.equal(await page.getByLabel('渠道预设').inputValue(), 'gateway');
          await page.getByLabel('渠道预设').selectOption('deepseek');
          assert.equal(await page.getByLabel('Base URL').inputValue(), 'https://api.deepseek.com');
          await page.getByRole('button',{name:'取消',exact:true}).click();
          await add.click();
          await page.getByLabel('渠道预设').selectOption('yunyi');
          assert.equal(await page.getByLabel("Base URL").inputValue(), "https://gateway.doublell.online/v1");
          assert.equal(await page.getByRole("link", {name:"云驿官网"}).getAttribute("href"), "https://gateway.doublell.online/");
          await page.evaluate(() => {
            window.directoryReads = 0;
            window.__TAURI_INTERNALS__ = { invoke: async method => {
              if (method !== "test_channel_connection") throw Error("unexpected IPC " + method);
              window.directoryReads++;
              const models = [
                {id:"gpt-6.3-astra",category:"language",toolOnly:false,owner:"Example"},
                {id:"gateway/"+"long-alias".repeat(12),category:"language",toolOnly:false},
                {id:"unknown",category:"other",toolOnly:false},
                {id:"picture",category:"image",toolOnly:true},
                {id:"clip",category:"video",toolOnly:true},
                {id:"voice",category:"audio",toolOnly:true},
              ];
              return { status:200,modelCount:models.length,models,message:"已读取模型目录" };
            }};
          });
          await page.getByLabel("API Key").fill("fixture-only");
          const saveChannel = page.getByRole("button",{name:"保存渠道",exact:true});
          const saveBounds = await saveChannel.boundingBox();
          await page.getByRole("button",{name:"全部 6"}).waitFor();
          const earlySearch = page.getByLabel("搜索或添加模型");
          await earlySearch.fill("astra");
          await page.getByLabel("gpt-6.3-astra", {exact:true}).check();
          assert(await saveChannel.isEnabled());
          assert.equal(await earlySearch.inputValue(),"astra");
          assert.equal(await page.evaluate(() => window.directoryReads),1);
          await earlySearch.clear();
          const view = name => page.getByRole("button",{name,exact:true});
          assert.equal(await view("大语言 2").getAttribute("aria-pressed"), "true");
          assert(await page.locator(".gateway-views").evaluate(el=>el.scrollWidth<=el.clientWidth));
          assert.equal(await page.locator(".gateway-row input:checked").count(),1);
          assert(await page.getByLabel("gpt-6.3-astra", {exact:true}).isChecked());
          const currentStar = view("gpt-6.3-astra 默认模型");
          const currentHint = currentStar.getByRole("tooltip");
          await currentStar.hover();
          await currentHint.waitFor();
          assert.equal(await currentHint.innerText(), "已是该渠道的默认模型");
          assert.deepEqual(await saveChannel.boundingBox(), saveBounds);
          await view("大语言 2").hover();
          await currentHint.waitFor({ state: "hidden" });
          for (const [tab, id] of [["图片 1","picture"],["视频 1","clip"],["音频 1","voice"]]) {
            await view(tab).press("Enter");
            assert(await page.getByLabel(id, {exact:true}).isDisabled());
            assert(await view("全选").isDisabled());
            assert.deepEqual(await saveChannel.boundingBox(),saveBounds);
          }
          await view("其他 1").click();
          await view("全选").click();
          await view("取消本类").click();
          assert(await view("已选 1").isVisible());
          await view("全选").click();
          await view("全部 6").click();
          assert(await page.getByLabel("unknown", {exact:true}).isChecked());
          assert.equal(await page.getByText("权限待确认").count(), 0);
          assert.equal(await saveChannel.innerText(),"保存渠道");
          await screenshot(page, `models-${theme}-${width}.png`);
          await page.getByRole("button",{name:"已选 2"}).click();
          const otherStar = view("unknown 设为默认");
          await otherStar.hover();
          await otherStar.getByRole("tooltip").waitFor();
          assert.equal(await otherStar.getByRole("tooltip").innerText(), "设为渠道默认模型");
          await otherStar.click();
          assert.equal(await view("unknown 默认模型").getByRole("tooltip").innerText(), "已是该渠道的默认模型");
          const protocol = page.getByLabel("gpt-6.3-astra 接入方式");
          assert.equal(await protocol.inputValue(), "responses");
          await protocol.click();
          const picker = await protocol.evaluate(el => {
            const style = getComputedStyle(el, "::picker(select)");
            return { open: el.matches(":open"), radius: style.borderRadius,
              panel: getComputedStyle(el).getPropertyValue("--radius-panel").trim(),
              bounds: Array.from(el.options, opt => opt.getBoundingClientRect().toJSON()) };
          });
          assert(picker.open && picker.radius === picker.panel);
          assert(picker.bounds.every(r => r.height >= 28 && r.top >= 0 && r.bottom <= height && r.right <= width));
          assert.deepEqual(await saveChannel.boundingBox(), saveBounds);
          await screenshot(page, `protocol-${theme}-${width}.png`);
          await page.mouse.move(picker.bounds[0].left + 10, picker.bounds[0].top + 12);
          await page.keyboard.press("ArrowDown");
          assert(await protocol.evaluate(el => el.options[1] === document.activeElement
            && getComputedStyle(el.options[1]).outlineStyle === "solid"));
          await page.keyboard.press("Escape");
          assert.equal(await protocol.inputValue(), "responses");
          assert(await protocol.evaluate(el => el === document.activeElement && !el.matches(":open")));
          await page.keyboard.press("Space");
          await page.keyboard.press("ArrowDown");
          await page.keyboard.press("Enter");
          assert.equal(await protocol.inputValue(), "chat");
          assert.equal(await page.getByRole("button",{name:"unknown 默认模型"}).isDisabled(),true);
          assert.equal(await page.locator(".gateway-list").evaluate(el=>el.scrollWidth<=el.clientWidth),true);
          await assertSurface(kind,viewport);
          await screenshot(page, `gateway-${theme}-${width}.png`);
          await protocol.press("Escape");
          await page.getByRole("button",{name:"选择模型",exact:true}).click();
          await page.evaluate(() => {
            window.__TAURI_INTERNALS__.invoke = async () => ({
              status:200, modelCount:1, models:[{id:"gpt-6.3-astra",protocols:["chat"],toolOnly:false}], message:"已更新",
            });
          });
          await page.getByRole("button",{name:"刷新模型"}).click();
          await page.getByRole("button",{name:"已选 2"}).click();
          assert.equal(await protocol.inputValue(), "chat");
          assert.deepEqual(await protocol.locator("option:enabled").evaluateAll(options => options.map(o => o.value)), ["responses","chat"]);
          await screenshot(page, `refreshed-${theme}-${width}.png`);
          await protocol.selectOption("responses");
          assert.equal(await protocol.inputValue(), "responses");
          await page.evaluate(() => {
            window.__TAURI_INTERNALS__.invoke = async () => {
              const models = Array.from({length:1000}, (_, i)=>({id:i ? "relay-"+i : "unknown", category:"language",toolOnly:false}));
              return { status:200,modelCount:models.length,models,message:"连接正常，模型目录返回 1000 个模型。" };
            };
          });
          await page.getByRole("button",{name:"刷新模型"}).click();
          await page.getByRole("button",{name:"全部 1001"}).waitFor();
          assert(await page.locator(".gateway-row").count() <= 50);
          assert.deepEqual(await saveChannel.boundingBox(),saveBounds);
          assert(await page.locator(".gateway-list").evaluate(el=>{
            const outer = el.closest(".preferences-content");
            const footer = document.querySelector(".channel-editor-actions");
            return el.scrollHeight>el.clientHeight && el.getBoundingClientRect().bottom<=footer.getBoundingClientRect().top
              && outer.scrollHeight<=outer.clientHeight;
          }), `${viewport} ${theme} model list and footer must not overlap or cause outer scrolling`);
          const search = page.getByLabel("搜索或添加模型");
          await search.fill("RELAY-999");
          await search.press("Enter");
          assert(await page.getByLabel("relay-999",{exact:true}).isChecked());
          await search.clear();
          await screenshot(page, `large-${theme}-${width}.png`);
          await search.fill("relay-999");
          await search.press("Escape");
          assert.equal(await search.inputValue(), "");
          await search.press("Escape");
          const reopen = page.getByRole("button",{name:"选择模型", exact:true});
          assert(await reopen.evaluate(el=>el===document.activeElement));
          assert.equal(await page.getByLabel("API Key").inputValue(),"fixture-only");
          assert.equal(await page.locator(".gateway-row input:checked").count(),3);
          assert.deepEqual(await saveChannel.boundingBox(),saveBounds);
          await screenshot(page, `returned-${theme}-${width}.png`);
          await reopen.click();
          await page.getByRole("button",{name:"已选 3"}).click();
          assert(await page.getByLabel("relay-999",{exact:true}).isChecked());
          await page.getByRole("button",{name:"返回编辑"}).click();
          await page.getByRole('button',{name:'取消',exact:true}).click();
          await page.evaluate(()=>{delete window.__TAURI_INTERNALS__;});
          await page.getByRole("button", { name: "编辑 DeepSeek 官方直连备用路由" }).click();
          await page.getByLabel("名称", { exact: true }).fill("未保存的渠道名称");
          const key = page.getByLabel("API Key", { exact: true });
          await key.fill("fixture-only");
          await page.getByLabel("Base URL").fill("https://other.example.test/v1");
          assert.equal(await key.inputValue(), "");
          assert.equal(await key.getAttribute("placeholder"), "填写此地址的 API Key");
          await assertSurface(kind, viewport);
          await screenshot(page, `editor-${theme}-${width}.png`);
          assert.equal(await page.getByRole("button", { name: /最大化设置|最小化设置|恢复设置|还原设置窗口/ }).count(), 0);
          const bounds = await page.getByRole("dialog").boundingBox();
          assert.equal(bounds.width, Math.min(1040, width - 32));
          assert.equal(bounds.height, Math.min(760, height - 32));
          const before = await page.evaluate(() => window.__closed ?? 0);
          assert.equal(await page.getByLabel("名称", { exact: true }).inputValue(), "未保存的渠道名称");
          await page.getByRole("button", { name: "取消", exact: true }).click();
          await page.getByRole("button", { name: "关闭设置", exact: true }).focus();
          await page.keyboard.press("Tab");
          assert.equal(await page.getByRole("button", { name: "个性化" }).evaluate(el => el === document.activeElement), true);
          assert.equal(await page.locator('.preferences-modal > footer').count(), 0);
          await page.keyboard.press("Shift+Tab");
          await page.keyboard.press("Shift+Tab");
          assert(await page.locator('.preferences-content :focus').count());
          await page.keyboard.press("Tab");
          assert.equal(await page.getByRole("button", { name: "关闭设置", exact: true }).evaluate(el => el === document.activeElement), true);
          await page.getByRole('button',{name:"删除 备用中转"}).click();
          await page.getByRole('button',{name:"确认删除"}).click();
          await page.waitForFunction(() => !!window.finishRestart);
          await page.keyboard.press('Escape');
          await page.mouse.click(2,2);
          assert.equal(await page.evaluate(()=>window.__closed ?? 0),before);
          await page.evaluate(()=>window.finishRestart(false));
          await page.getByText('待同步').waitFor();
          await screenshot(page, `channel-retry-${theme}-${width}.png`);
          await page.getByRole('button',{name:'重试同步'}).click();
          await page.getByText('同步中…',{exact:true}).waitFor();
          await page.evaluate(()=>window.finishRestart(true));
          await page.getByText('待同步').waitFor({state:'hidden'});
          assert.equal(await page.getByRole('alert').count(),0);
          await page.getByRole('button',{name:'个性化'}).click();
          const footer = page.locator('.preferences-modal > footer');
          const buttons = () => footer.locator('button').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().toJSON()));
          const initial = await buttons();
          await footer.getByRole('button',{name:'保存'}).click();
          await page.keyboard.press('Escape');
          assert.deepEqual(await buttons(),initial);
          await page.evaluate(()=>window.failSave());
          await footer.getByRole('alert').waitFor();
          assert.deepEqual(await buttons(),initial);
          await page.getByRole('button',{name:'外观',exact:true}).click();
          assert.equal(await page.getByRole('alert').count(),0);
          await page.getByRole('button', {name:'关于', exact:true}).click();
          await page.getByRole('heading', {name:'关于栖舟'}).waitFor();
          assert.equal(await page.getByRole('link').count(),1);
          const repository = page.getByRole('link', {name:'GitHub 项目仓库', exact:true});
          const repositoryUrl = 'https://github.com/xxxxxxxxxxxxxxxxxxx20gex/xizhou';
          assert.equal(await repository.getAttribute('href'),repositoryUrl);
          assert(await page.getByText(/点个 Star/).isVisible());
          await repository.focus();
          assert(await repository.evaluate(el=>el===document.activeElement));
          await screenshot(page, `about-${theme}-${width}.png`);
          await page.keyboard.press('Tab');
          assert(await page.getByRole('button',{name:'关闭设置'}).evaluate(el=>el===document.activeElement));
          await page.keyboard.press('Shift+Tab');
          assert(await repository.evaluate(el=>el.matches(':focus-visible')));
          await recordOpenedUrls();
          await page.keyboard.press('Enter');
          assert.deepEqual(await page.evaluate(() => window.opened), [['plugin:opener|open_url',repositoryUrl]]);
          await page.evaluate(() => { delete window.__TAURI_INTERNALS__; });
          const hourly = page.getByRole("switch",{name:"每小时自动检查更新"});
          const auto = page.getByRole("switch",{name:"自动下载新版本"});
          assert((await hourly.boundingBox()).height >= 20);
          assert(await hourly.isChecked());
          assert(!(await auto.isChecked()));
          await hourly.press("Space");
          assert(await auto.isDisabled());
          await hourly.press("Space");
          assert(await auto.isEnabled());
          await page.evaluate(()=>{window.__TAURI_INTERNALS__ = window.updateIPC;});
          await page.getByRole('button',{name:'检查更新'}).click();
          await page.getByText('新版本 v1.2.3').waitFor();
          const about = page.getByRole('button',{name:'关于 新版'});
          assert(await about.evaluate(el=>el.scrollWidth<=el.clientWidth));
          await assertSurface(kind, viewport);
          await screenshot(page, `update-${theme}-${width}.png`);
          const download = page.getByRole('button',{name:'下载更新'});
          await download.click();
          await page.getByText('正在下载 25%').waitFor();
          await page.getByRole('button',{name:'取消下载'}).click();
          await download.click();
          await page.getByRole('button',{name:'运行环境'}).click();
          await page.evaluate(()=>window.finishDownload());
          await page.getByRole('button',{name:'关于 待更新'}).click();
          await screenshot(page, `ready-${theme}-${width}.png`);
          await page.getByRole('button',{name:'重启更新'}).click();
          await page.getByText('安装器启动失败').waitFor();
          await download.waitFor();
          await page.evaluate(()=>{delete window.__TAURI_INTERNALS__;});
          await page.mouse.click(2, 2);
          assert.equal(await page.evaluate(() => window.__closed ?? 0), before + 1);
        }
      }
      await page.evaluate(() => window.show("relay"));
      await modelTrigger.waitFor();
      const relayLayout = await modelLayout();
      await modelTrigger.click();
      assert.equal(await page.getByRole("searchbox").count(),0);
      assert.equal(await page.locator(".model-choice-name").count(),50);
      await page.getByText("显示更多模型").click();
      assert.deepEqual(await modelLayout(), relayLayout, "long lists must scroll independently");
      const menu = await modelList.boundingBox();
      assert(menu.y + menu.height <= (await page.locator(".settings-modal footer").boundingBox()).y, "list must clear the footer");
      await screenshot(page, `advanced-models-${theme}-${width}.png`);
      await page.getByRole("button",{name:"Relay-90",exact:true}).press("Enter");
      assert.equal(await modelTrigger.innerText(), "Relay-90");
      assert(await modelTrigger.evaluate(el=>el===document.activeElement));
      assert.deepEqual(await modelLayout(), relayLayout);
      await page.getByRole('button',{name:'保存配置'}).click();
      await page.waitForFunction(() => window.chosen === "Relay-90" && !window.finishRestart);
      for (const scope of ["quick","侧聊","工坊"]) {
        await page.evaluate(value => window.show(value), scope);
        if (scope !== "quick") await page.locator(".model-button").click();
        const popup = page.locator(".model-picker-popover");
        await popup.waitFor();
        assert.equal(await popup.locator("input,select").count(),0);
        assert.equal(await popup.getByText(/同协议|切换协议|推理强度/).count(),0);
        assert.equal(await popup.getByText("Relay-1",{exact:true}).count(),scope==="工坊"?1:0);
        assert.equal(await popup.getByText("Relay-0",{exact:true}).count(),1);
        assert.equal(await popup.getByText(/#\d|xz-/).count(),0);
        assert.equal(await page.evaluate(()=>window.chosen),null);
        assert(await page.locator(".model-picker-popover").evaluate(el=>{
          const rect = el.getBoundingClientRect();
          return rect.top>=0 && rect.right<=innerWidth && rect.bottom<=innerHeight && el.scrollWidth<=el.clientWidth;
        }));
        if (scope==="quick") await screenshot(page, `picker-${theme}-${width}.png`);
        assert.equal(await popup.getByText(/备用中转|多模型中转/).count(),0);
        const button = popup.getByRole("button",{name:"Relay-0",exact:true});
        await button.focus();
        await button.press("ArrowDown");
        const id = scope==="工坊" ? 1 : 2;
        await page.keyboard.press("Enter");
        await page.waitForFunction(id => window.chosen === "xz-openai-1/Relay-"+id,id);
        if (scope!=="quick") await popup.waitFor({state:"hidden"});
      }
    }
  }

  await page.setViewportSize({ width: 1024, height: 720 });
  await page.evaluate(() => window.show("providers"));
  await page.getByRole("button", { name: "编辑 DeepSeek 官方直连备用路由" }).waitFor();
  await page.getByRole("button", { name: "删除 备用中转" }).click();
  await page.getByRole("button", { name: "确认删除" }).waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, "delete confirmation overflow");
  await screenshot(page, "providers-delete-confirm-1024.png");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => (window.__closed ?? 0) > 0, null, { timeout: 3000 });

  await page.evaluate(() => document.documentElement.toggleAttribute('data-animations-off',true));
  await page.evaluate(() => window.show("providers"));
  const transition = await page.getByRole("button", { name: /模型渠道/ }).first().evaluate((element) => getComputedStyle(element).transitionDuration);
  assert.ok(parseFloat(transition) <= 0.001, `reduced motion transition ${transition}`);
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ result: "PASS", viewports: 4, views: 2 }));
} catch (error) {
  console.error(JSON.stringify({ pageErrors: errors }));
  throw error;
} finally {
  await browser.close();
}
