import { screenshot } from './screenshot.mjs';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';

const {chromium} = await import(pathToFileURL(process.argv[2]).href);
const browser = await chromium.launch({executablePath: process.argv[3], headless: true});
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/async-question-review', route => route.fulfill({contentType: 'text/html', body: `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div><script type="module">
    import RefreshRuntime from '/@react-refresh'; RefreshRuntime.injectIntoGlobalHook(window);
    window.$RefreshReg$=()=>{}; window.$RefreshSig$=()=>(type)=>type; window.__vite_plugin_react_preamble_installed__=true;
    await import('/@vite/client');
    const {default:React}=await import('/node_modules/.vite/deps/react.js');
    const {default:ReactDOM}=await import('/node_modules/.vite/deps/react-dom_client.js');
    await import('/src/styles/tokens.css'); await import('/src/App.css'); await import('/src/features/threads/ConversationTimeline.css');
    const {ConversationTimeline}=await import('/src/features/threads/ConversationTimeline.tsx');
    const {ServerInteractionDialog}=await import('/src/features/interactions/ServerInteractionDialog.tsx');
    const {ServerInteractionStore}=await import('/src/features/interactions/serverInteractionStore.ts');
    const {ReviewPanel}=await import('/src/features/commands/ReviewPanel.tsx');
    await import('/src/features/commands/CommandPanels.css');
    window.sent=[];
    const h=React.createElement;
    const root=ReactDOM.createRoot(document.getElementById('root'));
    window.ask=()=>{
      const store=new ServerInteractionStore();
      const questions=['行程长度','目的地','交通方式'].map((header,i)=>({id:'q'+i,header,question:'请选择'+header,
        options:i===1?null:[{label:'第一项 (Recommended)',description:'建议的选择'},{label:'第二项',description:'备选'}],isOther:true}));
      store.request(1,{kind:'userInput',params:{threadId:'trip',questions}}).then(answer=>{window.result=answer});
      root.render(h(ServerInteractionDialog,{store}));
    };
    window.review=()=>root.render(h('div',{className:'composer',style:{position:'absolute',bottom:80,width:'50vw',left:'25vw'}},h(ReviewPanel,{startReview:async target=>{window.target=target;return true},onStarted:()=>root.render(null),onClose:()=>root.render(null)})));
    const questions=[{title:'需要哪种项目？请选择或填写自己的需求。',options:['成品工具','可部署或二次开发的开源项目，包含中文说明和本地运行方式']},{title:'补充说明',options:null}];
    const text=questions.map(q=>[q.title,...(q.options??[]).map(s=>'- '+s)].join('\\n')).join('\\n\\n');
    const user=(id,text)=>({type:'userMessage',id,clientId:null,content:[{type:'text',text,text_elements:[]}]});
    const agent={type:'agentMessage',id:'probe-question',text,phase:'final_answer',delivery:'async',questions,moderation:null,memoryCitation:null};
    const turn={id:'ask',items:[user('start','帮我选择一个项目'),agent],itemsView:'full',startedAt:1760000000,completedAt:1760000005,durationMs:5000,status:'completed',error:null};
    const onAnswerQuestions=text=>{window.sent.push(text);return new Promise(resolve=>{window.finish=resolve})};
    const timeline=(turns,running=false)=>root.render(h('main',{style:{height:'100vh'}},h(ConversationTimeline,{threadId:'thread',turns,running,onAnswerQuestions})));
    timeline([turn]);
    window.receive=()=>timeline([turn,{...turn,id:'answered',items:[user('reply',window.sent[0]),{...agent,id:'next',text:'好的，下面是几个选择。',questions:null}],startedAt:1760000006,completedAt:1760000008}]);
    window.stream=()=>timeline([{...turn,status:'inProgress',completedAt:null,startedAt:Math.floor(Date.now()/1000)-11,durationMs:null,
      items:[turn.items[0],{...agent,id:'preamble',text:'我会先查看目录，再核对项目要求。',questions:null},
        {type:'commandExecution',source:'agent',command:'pnpm test',cwd:'C:/project',id:'cmd',processId:'1',commandActions:[],exitCode:null,durationMs:null,aggregatedOutput:null,status:'inProgress'}]}],true);
  </script></body></html>`}));
  for (const [width,height] of [[1440,900],[1280,780],[1024,720],[900,700]]) {
    for (const theme of ['dark','light']) {
      await page.setViewportSize({width,height});
      await page.goto(`http://127.0.0.1:${process.argv[4] ?? 1436}/async-question-review`);
      await page.locator('.async-question-card').waitFor();
      await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
      const first=page.getByRole('textbox').first();
      await page.getByRole('button',{name:'成品工具',exact:true}).click();
      assert.equal(await first.inputValue(),'成品工具');
      await first.fill('自定义方向');
      await page.getByRole('textbox').last().fill('中文资料');
      await page.keyboard.press('Tab');
      assert.equal(await page.getByRole('button',{name:'发送回答',exact:true}).evaluate(el=>getComputedStyle(el).outlineStyle),'solid');
      await page.keyboard.press('Escape');
      await page.locator('body').click({position:{x:2,y:2}});
      assert.equal(await first.inputValue(),'自定义方向','non-modal draft lost');
      await page.emulateMedia({reducedMotion:'reduce'});
      assert(await page.locator('.async-question-card').evaluate(el=>{
        const r=el.getBoundingClientRect(); return r.left>=0&&r.right<=innerWidth&&r.bottom<=innerHeight&&el.scrollWidth<=el.clientWidth;
      }),'card overflow');
      assert(await page.locator('.async-question legend').first().evaluate(el=>parseFloat(getComputedStyle(el).fontSize)>=11));
      await screenshot(page, `${theme}-${width}.png`);
      await page.getByRole('button',{name:'发送回答',exact:true}).click();
      assert(await first.isDisabled());
      assert.equal(await page.evaluate(()=>window.sent.length),1);
      const wire=await page.evaluate(()=>window.sent[0]);
      assert(wire.includes('questionItemId'));
      await page.evaluate(()=>window.finish(true));
      await page.getByText('回答已发送',{exact:true}).waitFor();
      await page.evaluate(()=>window.receive());
      const reply=page.locator('.user-question-reply');
      await reply.waitFor();
      assert.equal(await page.locator('.async-question-card').count(),0);
      assert.deepEqual(await reply.locator('dd').allTextContents(),['自定义方向','中文资料']);
      assert.equal(await page.getByText('补充说明',{exact:true}).count(),1);
      assert(!await page.locator('body').innerText().then(text=>text.includes('questionItemId')));
      assert(await reply.evaluate(el=>el.scrollWidth<=el.clientWidth && el.getBoundingClientRect().right<=innerWidth));
      await screenshot(page, `answered-${theme}-${width}.png`);
      await page.evaluate(()=>window.stream());
      await page.locator('.turn-generating').waitFor();
      const positions=await page.evaluate(()=>['.user-message','.turn-work-status','.agent-response','.command-drawer','.turn-generating']
        .map(selector=>document.querySelector(selector).getBoundingClientRect().top));
      assert(positions.every((y,i)=>!i || y>positions[i-1]), positions.join(' '));
      await screenshot(page, `running-${theme}-${width}.png`);
      await page.evaluate(()=>window.ask());
      const board=page.getByRole('dialog');
      await board.getByText('行程长度',{exact:true}).waitFor();
      assert.equal(await board.getByRole('heading').count(),1);
      assert(await board.evaluate(el=>el.clientWidth<500 && el.clientHeight<innerHeight*0.7 && el.scrollWidth<=el.clientWidth));
      const previousBounds=await board.boundingBox();
      await page.keyboard.press('1');
      await screenshot(page, `questions-${theme}-${width}.png`);
      await page.keyboard.press('ArrowRight');
      assert.deepEqual(await board.boundingBox(),previousBounds);
      await board.getByRole('textbox').fill('自定义目的地');
      await page.keyboard.press('ArrowLeft');
      await board.getByText('目的地',{exact:true}).waitFor();
      await page.keyboard.press('Escape');
      await page.getByText(/继续回答/).click();
      assert.equal(await board.getByRole('textbox').inputValue(),'自定义目的地');
      await board.getByRole('button',{name:'下一题'}).click();
      await board.getByText('第二项').click();
      await board.getByRole('button',{name:'提交回答'}).click();
      await board.waitFor({state:'hidden'});
      assert.deepEqual(await page.evaluate(()=>window.result),{answers:{
        q0:{answers:['第一项 (Recommended)']},q1:{answers:['自定义目的地']},q2:{answers:['第二项']},
      }});
      await page.evaluate(()=>window.review());
      const target=page.getByRole('combobox',{name:'审查目标'});
      await target.waitFor();
      assert.equal(await page.getByRole('combobox').count(),1);
      await target.selectOption('custom');
      await page.getByRole('textbox',{name:'审查要求'}).fill('check');
      assert(await page.locator('.review-panel').evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight&&el.scrollWidth<=el.clientWidth;}));
      await page.getByRole('button',{name:'开始审查'}).click();
      assert.deepEqual(await page.evaluate(()=>window.target),{type:'custom',instructions:'check'});
    }
    console.log(`${width}x${height} passed (dark/light)`);
  }
  assert.deepEqual(errors,[]);

} finally { await browser.close(); }
