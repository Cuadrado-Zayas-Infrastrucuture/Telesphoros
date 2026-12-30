const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const fs = require('node:fs');
const catalog = require('../catalog.cjs');
require('./run.cjs')(async (browser) => {
  let passes = 0,
    runs = 0;
  const check = (value, why) => {
    assert.ok(value, why);
    passes++;
  };
  const url = pathToFileURL(process.cwd() + '/index.html').href;
  const errors = [];
  for (const width of [375, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    page.on('pageerror', (e) => errors.push(e.name));
    page.on('request', (r) => {
      if (/^https?:/.test(r.url())) errors.push('network');
    });
    await page.goto(url);
    const links = await page.locator('section a').evaluateAll((nodes) => nodes.map((a) => a.getAttribute('href')));
    check(links.length === 26 && catalog.every((x) => links.includes(x.url)), 'all catalog entries');
    for (const { id, url: target } of catalog) {
      await page.goto(new URL(target, url).href);
      await page.waitForFunction(() => document.body.innerText.trim().length > 100);
      await page.evaluate(() => document.fonts.ready);
      const state = await page.evaluate(() => ({
        content: document.body.innerText.trim().length,
        overflow: document.documentElement.scrollWidth > innerWidth,
        actions: [...document.querySelectorAll('button')].filter((b) => b.offsetHeight && !b.disabled).length,
      }));
      console.log(width, id, state);
      check(!state.overflow && state.actions > 0, 'V' + id + ' did not fit or has no actions');
      check(errors.length === 0, 'V' + id + ' browser error or external request');
      if (width === 1280) {
        // Some feature links open a modal. Exercise settings on the default workspace.
        if (target.includes('#')) {
          await page.goto(url);
          await page.goto(new URL(target.split('#')[0], url).href);
        }
        await page.locator('#profile').click();
        const label = '<em>Example</em>';
        await page.locator('#role').evaluate((select, text) => {
          select.selectedOptions[0].textContent = text;
          select.selectedOptions[0].value = text;
        }, label);
        await page.locator('#done').click();
        check((await page.locator('#profile').textContent()).includes(label), 'V' + id + ' role stays literal text');
      }
      runs++;
    }
    await page.goto(new URL('Compare.html', url).href);
    const left = page.locator('select').first();
    await left.selectOption('1');
    await page.frameLocator('#v25 iframe').locator('#theme').waitFor();
    check((await page.locator('#v25 a').getAttribute('href')) === 'Telesphoros-V1.html', 'changed left workspace');
    await page.close();
  }
  check(!fs.readFileSync('Patient-V26.html', 'utf8').includes('id="desk"'), 'no workspace shell');
  console.log({ passes, runs, fail: 0 });
});
