import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { screenshot } from './screenshot.mjs';

export async function checkModules(browser, port) {
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  page.setDefaultTimeout(5500);
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem('xizhou.desktop-pet', 'off'));
  const loaded = new Set();
  page.on("request", req => loaded.add(new URL(req.url()).pathname));
  const hasLoaded = name => [...loaded].some(path => path.endsWith('/' + name + '.tsx'));
  const nav = page.getByRole("navigation", { name: "主要操作" });
  const button = name => page.getByRole("button", { name, exact: true });
  const pet = nav.getByRole("button", { name: "桌宠", exact: true });
  const pin = button("固定桌宠到侧栏");
  const open = async () => {
    await nav.getByRole("button", { name: "插件", exact: true }).click();
    await page.getByRole("tab", { name: "插件包" }).press("End");
    await pin.waitFor();
  };
  const importButton = button("导入清单");
  const choose = async file => {
    const [picker] = await Promise.all([page.waitForEvent("filechooser"), importButton.click()]);
    await picker.setFiles(file);
  };
  const send = data => choose({
    name: "release.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(data)),
  });
  const data = { format: 1, type: "checklist", id: "pet", version: 1, name: "发布前检查",
    items: [{ id: "review", text: "核对变更和发布说明" }, { id: "backup", text: "确认备份与恢复" }] };
  const row = page.locator('.module-open');
  const tab = name => page.getByRole("tab", { name, exact: true });
  const status = page.locator('.module-checklist [role=status]');
  const checkbox = page.getByRole("checkbox", { name: data.items[0].text });
  const fileLink = nav.getByRole("button", { name: data.name, exact: true });

  await page.goto('http://127.0.0.1:' + port);
  await open();
  assert.equal(await pin.getAttribute("aria-pressed"), "true");
  await pin.press("Space");
  assert.equal(await pet.count(), 0);
  assert(await pin.evaluate(el => el === document.activeElement && el.matches(':focus-visible')));
  await page.reload();
  await open();
  assert.equal(await pet.count(), 0);
  assert(!hasLoaded('PetProvider') && !hasLoaded('PetPage') && !hasLoaded('ChecklistPage'));
  await send({ ...data, script: "unsupported" });
  await page.locator(".skill-management-page [role=alert]").waitFor();
  await choose(fileURLToPath(new URL("../../docs/examples/release-check.json", import.meta.url)));
  await button("安装清单").waitFor();
  await page.getByRole("dialog").getByText(/release-check/).waitFor();
  await page.keyboard.press('Escape');
  assert(await importButton.evaluate(el => document.activeElement === el));
  await tab("个人").click();
  assert.equal(await row.count(), 0);
  await send(data);
  await button("安装清单").click();
  await button("固定发布前检查到侧栏").click();
  assert(!hasLoaded('ChecklistPage'));
  await fileLink.click();
  await checkbox.check();
  assert.equal(await status.textContent(), "1 / 2");
  await page.reload();
  await fileLink.click();
  assert(await checkbox.isChecked());
  await open();
  await send({ ...data, version: 2 });
  await button("更新清单").waitFor();
  await page.evaluate(() => {
    window.setItemForTest = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key === "xizhou.modules.v1") throw new Error("空间不足");
      window.setItemForTest.call(this, key, value);
    };
  });
  await button("更新清单").click();
  await page.getByRole("dialog").getByText(/空间不足/).waitFor();
  await page.evaluate(() => { Storage.prototype.setItem = window.setItemForTest; });
  await button("取消").click();
  await tab("个人").click();
  await row.filter({hasText:"v1"}).waitFor();
  await send({ ...data, version: 2, items: [...data.items].reverse().concat({id:"test",text:"回归测试"}) });
  await button("更新清单").click();
  await row.filter({hasText:"v2"}).waitFor();
  await send(data);
  await page.getByText(/请选择更新的版本/).waitFor();
  await row.click();
  assert(await checkbox.isChecked());
  assert.equal(await status.textContent(), "1 / 3");
  assert(!hasLoaded('PetProvider'));
  await open();
  await pin.click();
  for (const [width,height] of [[1440,900],[1280,780],[1024,720],[900,700]]) {
    await page.setViewportSize({ width, height });
    for (const theme of ["light","dark"]) {
      await page.evaluate(value => {
        document.documentElement.dataset.theme = value;
        document.querySelector('.app-shell').dataset.theme = value;
      }, theme);
      await tab("系统内置").click();
      const area = page.locator(".workspace-page-content");
      assert(await area.evaluate(el => el.scrollWidth <= el.clientWidth));
      await pin.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)));
      const contrast = await area.evaluate(el => {
        const luminance = rgb => rgb.match(/\d+/g).slice(0,3).reduce((sum, value, i) => {
          const s = Number(value) / 255;
          return sum + [0.2126,0.7152,0.0722][i] * (s <= .04045 ? s / 12.92 : ((s+.055)/1.055)**2.4);
        }, 0);
        const ratio = selector => {
          const ink = luminance(getComputedStyle(el.querySelector(selector)).color);
          const paper = luminance(getComputedStyle(el.closest('.conversation')).backgroundColor);
          return (Math.max(ink, paper) + .05) / (Math.min(ink, paper) + .05);
        };
        return [ratio('.module-open span'), ratio('.module-row [aria-pressed]')];
      });
      assert(contrast[0] >= 4.5 && contrast[1] >= 3, theme + " modules contrast " + contrast);
      assert(await pin.evaluate(el => {
        const rect = el.getBoundingClientRect();
        return [-1,1].every(d => el.contains(document.elementFromPoint(rect.left + rect.width / 2 + d * 10, rect.top + rect.height / 2)));
      }));
      await screenshot(area, 'modules-' + theme + '-' + width + '.png');
      await tab("个人").click();
      await screenshot(area, 'personal-modules-' + theme + '-' + width + '.png');
      await row.click();
      await checkbox.waitFor();
      assert(await area.evaluate(el => el.scrollWidth <= el.clientWidth));
      await screenshot(area, 'checklist-' + theme + '-' + width + '.png');
      await open();
    }
  }
  await tab("个人").click();
  await button("管理发布前检查").click();
  await button("恢复到 v1").click();
  await row.click();
  assert(await checkbox.isChecked());
  assert.equal(await status.textContent(), "1 / 2");
  await open();
  await tab("个人").click();
  await button("管理发布前检查").click();
  await button("移除…").click();
  assert(await button("取消").evaluate(el => document.activeElement === el));
  await page.keyboard.press('Escape');
  assert(await button("管理发布前检查").evaluate(el => document.activeElement === el));
  await button("管理发布前检查").click();
  await button("移除…").click();
  await button("移除").click();
  await page.waitForFunction(() => document.activeElement?.textContent === "导入清单");
  assert.equal(await fileLink.count(), 0);
  assert.equal(await pet.count(), 1);
  await send({ ...data, name: "发布".repeat(24), id:"a".repeat(64) });
  await button("安装清单").click();
  const content = page.locator(".workspace-page-content");
  await content.evaluate(el => el.style.width = "360px");
  assert(await row.evaluate(el => el.parentElement.scrollWidth <= el.parentElement.clientWidth));
  await content.evaluate(el => el.style.removeProperty("width"));
  await tab("系统内置").click();
  await pin.click();
  await row.click();
  await page.getByRole("region", {name:"桌宠管理"}).waitFor();
  assert(hasLoaded('PetProvider') && hasLoaded('PetPage'));
  assert.deepEqual(errors, []);
  await page.close();
  console.log("Module navigation, pinning, lazy activation, import, upgrade, rollback and removal passed");
}
