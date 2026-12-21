import assert from 'node:assert/strict';
import { screenshot } from './screenshot.mjs';

// Capture the bytes crossing the IPC boundary, including the PNG timing chunk.
export async function exportFile(page, trigger, extension, layouts = false) {
  const name = 'D:/导出目录/' + '较长的文件夹名称/'.repeat(5) + '栖舟.' + extension;
  await page.evaluate(path => { window.exportPath=path; window.revealed=null; }, name);
  await trigger.click();
  const result = page.locator('.pet-notice').filter({hasText:name});
  await result.waitFor();
  const reveal = result.getByRole('button',{name:'在文件夹中显示'});
  if (layouts) {
    const size = page.viewportSize();
    const theme = await page.evaluate(()=>document.documentElement.dataset.theme);
    for(const [width,height] of [[1440,900],[1280,780],[1024,720],[900,700]]) {
      await page.setViewportSize({width,height});
      for(const value of ['light','dark']) {
        await page.evaluate(t=>{document.documentElement.dataset.theme=t;document.querySelector('.app-shell').dataset.theme=t;},value);
        await screenshot(page,`${value}-export-${extension}-${width}.png`);
        assert(await result.evaluate(el=> {
          const box=el.getBoundingClientRect();
          return box.top>=0 && box.bottom<=innerHeight && box.left>=0 && box.right<=innerWidth && el.scrollWidth<=el.clientWidth;
        }));
        await reveal.click({trial:true});
      }
    }
    await page.setViewportSize(size);
    await page.evaluate(t=>{document.documentElement.dataset.theme=t;document.querySelector('.app-shell').dataset.theme=t;},theme);
  }
  await reveal.click();
  assert.deepEqual(await page.evaluate(()=>window.revealed),[name]);
  await result.getByRole('button',{name:'关闭提示'}).click();
  await result.waitFor({state:'detached'});
  const data = await page.evaluate(async () => {
    const bytes = window.exportBytes;
    delete window.exportBytes;
    const reader = new FileReader();
    return new Promise(resolve=>{
      reader.onload=()=>resolve(reader.result.split(',')[1]);
      reader.readAsDataURL(new Blob([bytes]));
    });
  });
  return Buffer.from(data,'base64');
}
