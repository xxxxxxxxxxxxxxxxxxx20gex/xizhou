import assert from "node:assert/strict";
import { screenshot } from "./screenshot.mjs";

export async function checkFileReader(browser, port) {
  const page = await browser.newPage();
  page.setDefaultTimeout(4500);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const body = [
    "# 栖舟设计规范",
    "栖舟是一个为个人开发者设计的 Windows 工作台。界面应当让你专注在手里的工作，随时可以在对话、项目文件和任务之间切换。",
    "## 阅读与导航",
    "从当前任务出发，**保留阅读位置**。更多信息请参阅 [开发指南](./docs/guide.md)。",
    "- 首先展示读者需要的内容。\n- 让常用操作触手可及，低频操作按需展开。\n- 使用同一套名称、图标和交互。",
    "## 视觉层次",
    "| 区域 | 操作 |\n| --- | --- |\n| 对话 | 发送、引用文件 |\n| 项目文件 | 预览、复制、定位 |",
    "~~~ts\nconst title = '项目文件'\n~~~",
    "workspace".repeat(55),
    "这一段用于验证在不同宽度下的内容换行。\n\n".repeat(20),
  ].join("\n\n");
  await page.route("**/file-reader", route => route.fulfill({ contentType: "text/html", body: `
    <meta charset="utf-8"><div id="root" style="height:100vh;margin-left:auto;overflow:hidden"></div><script type="module">
    import RefreshRuntime from "/@react-refresh";
    RefreshRuntime.injectIntoGlobalHook(window); window.$RefreshReg$=()=>{}; window.$RefreshSig$=()=>type=>type; window.__vite_plugin_react_preamble_installed__=true;
    await import("/@vite/client");
    const {default:React}=await import("/node_modules/.vite/deps/react.js");
    const {default:ReactDOM}=await import("/node_modules/.vite/deps/react-dom_client.js");
    await import("/src/styles/tokens.css"); await import("/src/App.css");
    const {WorkspaceExplorer}=await import("/src/features/workspaces/WorkspaceExplorer.tsx");
    const files = ["AGENTS.md","DESIGN.md","README.md","index.html","package.json","tsconfig.json","vite.config.ts"];
    const entries = (names,dir) => names.map(fileName=>({fileName,isFile:!dir,isDirectory:dir}));
    const props = {
      rootPath:"C:/xizhou",initialFile:{path:"C:/xizhou/DESIGN.md"},conversationTitle:"项目规范与代码结构分析",
      readDirectory:async path=> path.endsWith("docs") ? entries(["guide.md"],false) :
        [...entries(["assets","docs","scripts","src","src-tauri","tests"],true),...entries(files,false)],
      readFile:async path=>btoa(String.fromCharCode(...new TextEncoder().encode(path.endsWith("DESIGN.md") ? ${JSON.stringify(body)} : "# 开发指南"))),
      watchPath:async()=>()=>{},onAddToConversation:path=>{window.draft=path},onRevealPath:async()=>{},onClose:()=>{},
      searchFiles:async()=>[{root:"C:/xizhou",path:"docs/guide.md",file_name:"guide.md",match_type:"file"}],
      onReturnToConversation:()=>{window.returned=true}
    };
    function Reader(){
      const [maximized,set]=React.useState(false);
      return React.createElement(WorkspaceExplorer,{...props,maximized,onToggleMaximize:()=>set(!maximized)});
    }
    ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(Reader));
  </script>` }));
  await page.goto(`http://127.0.0.1:${port}/file-reader`);
  const button = name => page.getByRole("button", { name, exact:true });
  const doc = page.getByRole("region", { name:"文档正文" });
  const tree = page.getByRole("complementary", { name:"文件树" });
  await doc.waitFor();
  for (const [width,height] of [[1440,900],[1280,780],[1024,720],[900,700]]) {
    await page.setViewportSize({width,height});
    for (const theme of ["light","dark"]) {
      for (const size of [240,400,740,width-224]) {
        if (size===width-224) await button("扩大右侧功能区").click();
        await page.evaluate(({theme,size})=>{
          document.documentElement.dataset.theme=theme;
          document.querySelector("#root").style.width=size+"px";
        }, {theme,size});
        const reader = page.locator(".workspace-explorer-layer");
        await tree.waitFor({state: size < 600 ? "hidden" : "visible"});
        const checkContent = async selector => {
          const metrics = await page.locator(selector).evaluate(el => {
            const r=el.getBoundingClientRect();
            return [r.width, el.scrollWidth-el.clientWidth, el.contains(document.elementFromPoint(r.left+16,r.top+40))];
          });
          assert.equal(metrics[0],size<600 ? size : size-224);
          assert.equal(metrics[1],0,selector+" overflows at "+size);
          assert(metrics[2],"tree covers the document");
          assert.equal(await reader.evaluate(el=>el.scrollWidth-el.clientWidth),0);
          assert.equal(await page.locator(".explorer-preview-bar").evaluate(el=>el.scrollWidth-el.clientWidth),0);
        };
        await checkContent(".explorer-document");
        await screenshot(reader, `reader-${width}-${size}-${theme}.png`);
        await button("查看源码").click();
        await checkContent(".explorer-code-preview");
        await button("阅读文档").click();
        if (size === width-224) {
          await button("返回对话").click();
          assert.equal(await page.evaluate(()=>window.returned),true);
          await button("恢复右侧功能区宽度").click();
        }
      }
    }
  }
  const divider = page.getByRole("separator", { name:"调整文件树宽度" });
  const bounds=await divider.boundingBox();
  await page.mouse.move(bounds.x+4, bounds.y+100);
  await page.mouse.down();
  await page.mouse.move(bounds.x-28, bounds.y+100);
  await page.mouse.up();
  assert.equal((await tree.boundingBox()).width,256);
  await divider.press("ArrowRight");
  assert.equal((await tree.boundingBox()).width,240);
  await button("收起文件树").click();
  assert(!(await tree.isVisible()));
  await page.evaluate(()=>{ document.querySelector("#root").style.width="400px"; });
  await page.waitForFunction(()=>document.querySelector(".explorer-document").clientWidth===400);
  await doc.evaluate(el=>el.scrollTop=340);
  await button("打开其他文件").click();
  const input=page.getByRole("textbox",{name:"搜索项目文件"});
  await input.waitFor();
  await page.waitForFunction(()=>document.activeElement.tagName==="INPUT");
  assert(!(await doc.isVisible()));
  await input.fill("guide");
  await page.locator(".explorer-tree-row.match").click();
  await page.getByRole("heading",{name:"开发指南"}).waitFor();
  assert(!(await tree.isVisible()));
  await page.getByRole("tab",{name:"guide.md"}).press("ArrowLeft");
  await doc.getByRole("heading",{name:"栖舟设计规范"}).waitFor();
  assert.equal(await doc.evaluate(el=>el.scrollTop),340);
  await button("显示文件树").click();
  await button("收起文件树").click();
  assert.equal(await doc.evaluate(el=>el.scrollTop),340);
  await button("文件操作").click();
  await page.getByRole("menuitem",{name:"添加到当前对话"}).click();
  assert.equal(await page.evaluate(()=>window.draft),"C:/xizhou/DESIGN.md");
  await page.getByRole("link",{name:"开发指南"}).click();
  await page.getByRole("heading",{name:"开发指南"}).waitFor();
  assert.equal(await page.getByRole("tab").count(),2);
  await button("关闭 guide.md").click();
  await button("关闭 DESIGN.md").click();
  await tree.waitFor();
  assert.deepEqual(errors,[]);
  await page.close();
  console.log("Project files passed (4 sizes, light/dark, source, split, search, tabs, draft)");
}
