import { screenshot } from './screenshot.mjs';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
const {chromium} = await import(pathToFileURL(process.argv[2]).href);
async function checkFooters(page, visibleIndex = -1) {
  await page.waitForFunction(index => [...document.querySelectorAll('.message-meta')].every((row, i) =>
    [...row.querySelectorAll('.message-timing, .message-actions')].every(el => {
      const style = getComputedStyle(el);
      return i === index ? style.opacity === '1' && style.pointerEvents === 'auto'
        : style.opacity === '0' && style.pointerEvents === 'none';
    })), visibleIndex, { timeout: 2500 });
}

const browser = await chromium.launch({executablePath:process.argv[3],headless:true});
try {
 const page=await browser.newPage(); const errors=[];
 page.on('pageerror',e=>{errors.push(e.message);console.log(e.message);});
 await page.route('**/workbench-review',route=>route.fulfill({contentType:'text/html',body:`<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div><script type="module">
 import RefreshRuntime from '/@react-refresh'; RefreshRuntime.injectIntoGlobalHook(window);
 window.$RefreshReg$=()=>{}; window.$RefreshSig$=()=>(type)=>type; window.__vite_plugin_react_preamble_installed__=true;
 await import('/@vite/client');
 const {default:React}=await import('/node_modules/.vite/deps/react.js');
 const {default:ReactDOM}=await import('/node_modules/.vite/deps/react-dom_client.js');
 await import('/src/styles/tokens.css'); await import('/src/App.css');
 await import('/src/features/threads/ConversationTimeline.css');
 const {ThreadHistoryList:HistoryList}=await import('/src/features/threads/ThreadHistoryList.tsx');
 const {useSidebarProjects}=await import('/src/features/threads/useSidebarProjects.ts');
 function ThreadHistoryList(props){const projects=useSidebarProjects(props.orderScope??'default');return React.createElement(HistoryList,{...props,projects});}
 const {ConversationTurn}=await import('/src/features/threads/ConversationTurn.tsx');
 const {ComposerAddMenu}=await import('/src/features/composer/ComposerAddMenu.tsx');
 const {PermissionModeSelector}=await import('/src/features/approvals/PermissionModeSelector.tsx');
 const {ComposerGoalStatus}=await import('/src/features/composer/ComposerGoalStatus.tsx');
 const {CompactIconButton}=await import('/src/shared/CompactIconButton.tsx');
 const {WindowTitleBar}=await import('/src/features/window/WindowTitleBar.tsx');
 const {ContentWidthMenu}=await import('/src/features/layout/ContentWidthMenu.tsx');
 const {PanelLeft,PanelRight,Plus,Settings,Folder}=await import('/node_modules/.vite/deps/lucide-react.js');
 const h=React.createElement,noop=()=>{};
 const threads=Array.from({length:9},(_,i)=>({id:'thread-'+i,name:i===0?'优化工作台布局、统一按钮及提示信息并检查长标题显示':'检查项目界面与交互 '+(i+1),preview:'',path:null,updatedAt:1786334400-i*1000,cwd:i<5?'C:/projects/新池-网关':'D:/projects/栖舟',source:'cli',modelProvider:'openai'}));
 const fence=String.fromCharCode(96).repeat(3);
 const content=['已完成界面调整。菜单与操作按钮使用统一尺寸，长文本在空间不足时截断。','','检查当前改动：',fence+'powershell','git status',fence].join('\\n');
 const startedAt=new Date(2026,11,16,11,44,18).getTime()/1000;
 const turn={id:'turn',status:'completed',startedAt,completedAt:startedAt+6,durationMs:6000,items:[
   {type:'userMessage',id:'question',content:[{type:'text',text:'请优化工作台的 UI 设计',text_elements:[]}]},
   {type:'agentMessage',id:'answer',text:content,phase:'final_answer'}
 ]};
 const {threadButtonState}=await import('/src/shared/threadButtonState.ts');
 function Workbench(){
 const [switching,setSwitching]=React.useState(false);
 window.setSwitching=setSwitching;
 const history=h(ThreadHistoryList,{threads,archived:false,openingThreadId:switching?'thread-1':null,activeThreadId:'thread-0',loading:false,error:'',disabled:false,actionThreadId:null,runningThreadIds:new Set(['thread-2']),hasMore:false,onOpen:noop,onRename:noop,onTogglePin:noop,onArchive:noop,onUnarchive:noop,onDelete:noop,onShowArchived:noop,onLoadMore:noop});
 const iconButton=(label,Icon,cls)=>h(CompactIconButton,{className:cls,label,icon:h(Icon)});
 return h('div',{className:'app-shell'},h(WindowTitleBar,null,
 iconButton('显示左侧',PanelLeft,'drawer-toggle-left'),iconButton('显示右侧',PanelRight,'drawer-toggle-right'),
 h(ContentWidthMenu,{value:'standard',busy:false,onChange:noop})),h('div',{className:'workspace-grid'+(innerWidth<1180?' inspector-hidden':''),style:{'--sidebar-width':'248px','--inspector-width':'288px'}},
 h('aside',{className:'sidebar panel'},h('div',{className:'sidebar-actions'},h('button',{className:'sidebar-action sidebar-action-new',...threadButtonState(switching)},h(Plus),'新建对话')),history,h('div',{className:'sidebar-footer'},h('button',{className:'sidebar-settings'},h(Settings),h('strong',null,'设置')))),
 h('section',{className:'conversation panel'},h('header',{className:'conversation-header'},h('strong',null,'工作台 UI 优化')),
 h('div',{className:'timeline-shell'},h('div',{className:'timeline'},h('div',{className:'conversation-turn-frame first'},h(ConversationTurn,{turn,active:false,canFork:true,onEditMessage:noop,onFork:noop,activeItemTurnIds:{},mcpProgressByItemId:{}})))),
 h('div',{className:'composer-wrap'},h(ComposerGoalStatus,{goal:{objective:'统一交互与视觉层级'.repeat(30),status:'active',tokensUsed:0,tokenBudget:null,timeUsedSeconds:80},onClear:noop,onEdit:noop,onToggle:noop}),h('div',{className:'composer'},h('textarea',{placeholder:'交给 Codex 一个任务…'}),h('div',{className:'composer-toolbar'},h('div',{className:'composer-tools'},h(ComposerAddMenu,{hasThread:true,running:false,onSelectPaths:noop,onCommand:noop,onError:noop,onOpen:noop})),h('div',{className:'composer-actions'},h(PermissionModeSelector,{switching,loadProfiles:async()=>[":read-only",":workspace",":danger-full-access"].map(id=>({id,allowed:true})),onError:console.error,value:'read',reviewer:'user',onChange:noop,onReviewerChange:noop}),h('button',{className:'model-button'},'GPT-6')))))),
 h('aside',{className:'inspector panel'},h('header',{className:'inspector-heading'},h('strong',null,'工作区')),h('div',{className:'inspector-home'},h('button',{className:'inspector-feature-entry'},h('span',{className:'inspector-feature-icon'},h(Folder)),h('span',null,h('strong',null,'项目文件'),h('small',null,'浏览项目目录')))))));
 }
 ReactDOM.createRoot(document.getElementById('root')).render(h(Workbench));
 </script></body></html>`}));
 for(const [width,height] of [[1440,900],[1280,780],[1024,720],[900,700]]) {
  await page.setViewportSize({width,height});
  await page.goto(`http://127.0.0.1:${process.argv[4] ?? 1435}/workbench-review`);
  const title=page.locator('.thread-title').first(); await title.waitFor();
  for (const theme of ['light','dark']) {
    await page.evaluate(value=>document.documentElement.dataset.theme=value,theme);
    const controls = page.locator('.sidebar-action-new, .permission-trigger');
    const colors = () => controls.evaluateAll(buttons => buttons.map(button => {
      const style = getComputedStyle(button);
      return [style.color, style.backgroundColor, getComputedStyle(button.querySelector('svg')).color];
    }));
    await controls.evaluateAll(buttons => Promise.all(buttons.flatMap(b => b.getAnimations().map(a => a.finished))));
    const idle = await colors();
    await page.evaluate(() => window.setSwitching(true));
    await page.locator('.permission-trigger:disabled').waitFor();
    assert.equal(await controls.evaluateAll(buttons => buttons.filter(button => button.disabled).length), 2);
    await controls.evaluateAll(buttons => Promise.all(buttons.flatMap(b => b.getAnimations().map(a => a.finished))));
    assert.deepEqual(await colors(), idle, 'new conversation and permission controls must not dim while switching');
    await page.evaluate(() => window.setSwitching(false));
    await page.locator('.permission-trigger:enabled').waitFor();
    const rows=page.locator('.message-meta');
    const answer=page.locator('.agent-response');
    assert.equal((await answer.boundingBox()).x,(await page.locator('.composer').boundingBox()).x);
    assert.deepEqual(await answer.evaluate(el=>[getComputedStyle(el).fontSize,getComputedStyle(el).lineHeight]),['15px','26px']);
    assert.equal(await rows.count(),2);
    for (const row of await rows.all()) {
      assert.equal((await row.boundingBox()).height,24,'message actions must fit beside the timestamp');
      assert.equal(await row.locator('.message-timing').evaluate(el=>getComputedStyle(el).fontSize),'12px');
      const buttons=row.getByRole('button');
      assert.equal(await buttons.count(),2);
      for (const button of await buttons.all()) {
        const box=await button.boundingBox(),icon=await button.locator('svg').boundingBox();
        assert.deepEqual([box.width,box.height,icon.width,icon.height],[24,24,12,12]);
        assert.equal(await button.getAttribute('aria-label'),await button.getAttribute('title'));
      }
    }
    await page.mouse.move(1,1);
    await checkFooters(page);
    const before = await rows.evaluateAll(els => els.map(el => el.getBoundingClientRect().toJSON()));
    await screenshot(page.locator('.conversation-turn-frame'), 'messages-'+theme+'-'+width+'.png');
    await page.locator('.user-message').hover();
    await checkFooters(page, 0);
    await rows.first().getByRole('button').first().hover();
    await checkFooters(page, 0);
    await answer.locator('p').first().hover();
    await checkFooters(page, 1);
    await rows.last().getByRole('button').last().hover();
    await checkFooters(page, 1);
    assert.deepEqual(await rows.evaluateAll(els => els.map(el => el.getBoundingClientRect().toJSON())), before);
  }
  const userCopy=page.getByRole('button',{name:'复制消息',exact:true});
  await page.locator('.user-message').hover();
  await userCopy.hover(); assert.equal(await userCopy.evaluate(el=>getComputedStyle(el).borderTopWidth),'0px');
  await page.keyboard.press('Tab'); await userCopy.focus();
  assert.equal(await userCopy.evaluate(el=>getComputedStyle(el).outlineStyle),'solid');
  await page.mouse.move(width-1,height-1);
  await checkFooters(page, 0);
  await userCopy.blur();
  await checkFooters(page);
  await page.evaluate(()=>{
    document.execCommand=()=>false;
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async()=>{throw new Error('denied');}}});
  });
  const answerCopy=page.getByRole('button',{name:'复制回答',exact:true});
  await answerCopy.focus();
  await checkFooters(page, 1);
  assert.equal(await answerCopy.evaluate(el=>getComputedStyle(el).outlineStyle),'solid');
  await page.keyboard.press('Enter');
  const retry=page.getByRole('button',{name:'复制失败，点击重试'});
  await retry.locator('.lucide-circle-alert').waitFor();
  await page.evaluate(()=>{navigator.clipboard.writeText=async text=>{window.copied=text;};});
  await retry.press('Enter');
  await page.getByRole('button',{name:'已复制回答'}).locator('.lucide-check').waitFor();
  assert.match(await page.evaluate(()=>window.copied),/git status/);
  await page.locator('.user-message').hover();
  await userCopy.click();
  await page.getByRole('button',{name:'已复制消息'}).locator('.lucide-check').waitFor();
  assert.equal(await page.evaluate(()=>window.copied),'请优化工作台的 UI 设计');
  await page.mouse.move(1,1);
  await checkFooters(page);
  const project=page.locator('.history-project').first();
  const historyRow=project.locator('.thread-row').first();
  const heading=project.locator('summary');
  await page.locator('.history-project').nth(1).locator('summary').click();
  assert.equal(await heading.locator('.lucide-chevron-down').count(),0);
  for (const theme of ['light','dark']) {
    await page.evaluate(value=>document.documentElement.dataset.theme=value,theme);
    assert.equal(await heading.locator('.history-folder-open').isVisible(),true);
    assert.equal(await heading.locator('.history-folder-closed').isVisible(),false);
    await heading.click();
    assert.equal(await project.evaluate(el=>el.open),false);
    assert.equal(await heading.locator('.history-folder-closed').isVisible(),true);
    assert.equal(await heading.locator('.history-folder-open').isVisible(),false);
    assert.equal(await historyRow.isVisible(),false);
    assert.equal(await page.locator('.history-project').nth(1).locator('.thread-row').first().isVisible(),true);
    await heading.focus();
    await page.keyboard.press('Enter');
    await historyRow.waitFor();
    assert.equal(await heading.locator('.history-folder-open').isVisible(),true);
    await page.keyboard.press('Space');
    assert.equal(await historyRow.isVisible(),false);
    await page.keyboard.press('Escape');
    assert.equal(await project.evaluate(el=>el.open),false);
    await page.keyboard.press('Tab');
    assert(await heading.locator('[aria-haspopup=menu]').evaluate(el=>el===document.activeElement));
    await page.keyboard.press('Tab');
    assert.equal(await page.locator('.history-project').nth(1).locator('summary').evaluate(el=>el===document.activeElement),true);
    await heading.focus();
    assert.equal(await heading.evaluate(el=>getComputedStyle(el).outlineStyle),'solid');
    await page.keyboard.press('Space');
    await historyRow.waitFor();
    await heading.blur();
  }
  await page.mouse.move(width-1,height-1);
  const actions=historyRow.locator('.thread-actions');
  for (const theme of ['light','dark']) {
    await page.evaluate(value=>document.documentElement.dataset.theme=value,theme);
    for (const action of await actions.locator('button').all()) {
      await historyRow.hover();
      await action.hover();
      const buttonBox=await action.boundingBox(),iconBox=await action.locator('svg').boundingBox();
      assert(Math.abs(buttonBox.x+buttonBox.width/2-iconBox.x-iconBox.width/2)<0.5,'history icon is not horizontally centered in its hover background');
      assert(Math.abs(buttonBox.y+buttonBox.height/2-iconBox.y-iconBox.height/2)<0.5,'history icon is not vertically centered in its hover background');
      await action.focus();
      assert.equal(await action.evaluate(el=>getComputedStyle(el).outlineStyle),'solid');
      await action.blur();
    }
    await heading.click({button:'right'});
    assert.equal(await page.getByRole('menuitem',{name:'从侧栏移除'}).isVisible(),true);
    await page.keyboard.press('Escape');
    assert.equal(await heading.evaluate(el=>el===document.activeElement),true);
  }
  await page.mouse.move(width-1,height-1);
  for (const action of await actions.locator('button').all()) {
    assert.equal(await action.evaluate(el=>el.getBoundingClientRect().width),28,'history action hit target shrank');
    assert.equal(await action.locator('svg').evaluate(el=>el.getBoundingClientRect().width),14,'history action icon is not compact');
    assert.equal(await action.locator('svg').evaluate(el=>el.getBoundingClientRect().height),14);
  }
  const before=await title.boundingBox(); const rowBefore=await historyRow.boundingBox();
  await page.waitForFunction(()=>getComputedStyle(document.querySelector('.thread-actions')).opacity==='0');
  assert.equal(await actions.evaluate(el=>getComputedStyle(el).opacity),'0');
  assert(rowBefore.x+rowBefore.width-before.x-before.width<=12,'hidden actions reserve a blank column');
  assert.equal(rowBefore.height,32,'history is not compact');
  assert.equal(await historyRow.evaluate(el=>getComputedStyle(el).boxShadow),'none');
  assert.equal(await page.locator('.history-project-heading').count(),2);
  const running=page.locator('.history-project .thread-row.running .thread-indicator');
  assert.equal(await running.getAttribute("title"),'运行中');
  assert.equal(await running.textContent(),"");
  await title.hover(); const after=await title.boundingBox();
  assert(after.width<before.width,'visible actions need title space');
  assert(after.x+after.width<=(await actions.boundingBox()).x,'actions cover title');
  assert.equal((await historyRow.boundingBox()).height,rowBefore.height,'hover changes row height');
  await screenshot(historyRow, 'history-actions-'+width+'.png');
  await page.mouse.move(width-1,height-1);
  assert.equal((await title.boundingBox()).width,before.width,'title width not restored');
  await actions.locator('button').first().focus();
  assert((await title.boundingBox()).width<before.width,'keyboard focus does not reserve action space');
  await actions.locator('button').first().blur();
  assert.equal(await title.locator('.thread-title-text').evaluate(el=>getComputedStyle(el).textOverflow),'ellipsis');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  const trigger=page.getByRole('button',{name:'添加与命令',exact:true});
  await trigger.click(); const menu=page.getByRole('menu',{name:'添加与命令',exact:true}); await menu.waitFor();
  assert(await menu.evaluate(el=>{const r=el.getBoundingClientRect();return r.x>=0&&r.y>=0&&r.right<=innerWidth&&r.bottom<=innerHeight;}),'menu overflow');
  await page.keyboard.press('End'); assert(await menu.getByRole('menuitem').last().evaluate(el=>el===document.activeElement));
  await page.keyboard.press('Home'); assert(await menu.getByRole('menuitem').first().evaluate(el=>el===document.activeElement));
  await page.keyboard.press('Escape'); assert.equal(await menu.count(),0); assert(await trigger.evaluate(el=>el===document.activeElement));
  await trigger.click(); await page.locator('.conversation-header strong').click(); assert.equal(await menu.count(),0);
  await trigger.click(); await page.keyboard.press('Tab'); assert.equal(await menu.count(),0);
  assert(await page.locator('.permission-trigger').evaluate(el=>el===document.activeElement));
  const row=page.locator('.thread-main').first(); await row.focus(); await page.keyboard.press('Shift+F10');
  const context=page.getByRole('menu',{name:'会话操作'}); await context.waitFor();
  assert(await context.evaluate(el=>{const r=el.getBoundingClientRect();return r.x>=0&&r.y>=0&&r.right<=innerWidth&&r.bottom<=innerHeight;}));
  await page.keyboard.press('Escape'); assert(await row.evaluate(el=>el===document.activeElement));
  const permission=page.locator('.permission-trigger'); await permission.click();
  const permissionMenu=page.getByRole('menu',{name:'权限模式'}); await permissionMenu.waitFor();
  await page.keyboard.press('End'); assert(await permissionMenu.locator('button').last().evaluate(el=>el===document.activeElement));
  await page.keyboard.press('Escape'); assert(await permission.evaluate(el=>el===document.activeElement));
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.evaluate(()=>document.documentElement.dataset.theme='dark');
  await page.waitForFunction(()=>getComputedStyle(document.querySelector('.thread-title')).color === 'rgb(245, 245, 245)');
  await screenshot(page, 'workbench-'+width+'.png');
  const geometry=await page.evaluate(()=>{
   const f=document.querySelector('.conversation-turn-frame'),c=document.querySelector('.composer'),t=document.querySelector('.timeline');
   const box=f.getBoundingClientRect(),style=getComputedStyle(f),composer=c.getBoundingClientRect();
   if(c.closest('.conversation').clientWidth < c.closest('.composer-wrap').offsetWidth ||
      t.clientWidth > c.closest('.conversation').clientWidth) throw Error('Long goal widened the conversation');
   return {left:box.left+parseFloat(style.paddingLeft),right:box.right-parseFloat(style.paddingRight),composerLeft:composer.left,composerRight:composer.right,header:document.querySelector('.conversation-header').getBoundingClientRect().height,overflow:getComputedStyle(t).overflowX};
  });
  assert(Math.abs(geometry.left-geometry.composerLeft)<1,'message/composer left alignment');
  assert(Math.abs(geometry.right-geometry.composerRight)<1,'message/composer right alignment');
  assert.equal(geometry.header,48); assert.equal(geometry.overflow,'hidden');
  assert.equal(await title.locator('.thread-title-text').evaluate(el=>el.scrollWidth>el.clientWidth),true,'long title truncation');
  await page.evaluate(()=>document.documentElement.dataset.theme='light');
  await trigger.click();
  assert(await menu.getByRole('menuitem').first().evaluate(el=>parseFloat(getComputedStyle(el).fontSize)>=11));
  await screenshot(page, 'workbench-light-'+width+'.png');
  await page.keyboard.press('Escape');
  console.log(width+'x'+height+' passed');
 }
 assert.deepEqual(errors,[]);
}finally{await browser.close();}
