const assert = require('node:assert/strict');
require('./run.cjs')(async (browser, axe) => {
  let passes = 0,
    runs = 0,
    fail = 0,
    errors = [];
  const ok = (condition, t) => {
    assert.ok(condition, t);
    passes++;
  };
  for (const width of [1440, 375, 1024, 1920]) {
    const p = await browser.newPage({ viewport: { width, height: 940 } });
    p.setDefaultTimeout(4500);
    p.on('pageerror', (e) => {
      errors.push(e.name);
      console.log(e.message.slice(0, 130));
    });
    p.on('request', (r) => {
      if (/^https?:/.test(r.url())) errors.push('external');
    });
    p.on('console', (e) => {
      if (e.type() === 'error') console.log(e.text().slice(0, 140));
    });
    await p.goto('file://' + process.cwd() + '/Compare.html');
    await p.addScriptTag({ path: axe });
    const a = p.frameLocator('#v25 iframe'),
      b = p.frameLocator('#v26 iframe');
    await b.locator('#sms26').waitFor();
    ok((await b.locator('#sms26 h1').innerText()).includes('SMS invitation'), 'V26 loaded');
    await p.waitForTimeout(600);
    await p.screenshot({ path: 'Comparison-' + width + '.png' });
    const [one, two] = await p.locator('section').evaluateAll((sections) => sections.map((s) => s.getBoundingClientRect().toJSON()));
    ok(width > 1080 ? one.right <= two.left : one.bottom <= two.top, 'no overlap');
    await b.locator('#p-es').click();
    await p.locator('[data-version="25"]').click();
    ok(await p.locator('#v26').isHidden(), 'V25 only');
    await a.locator('#lang-es').click();
    ok(await a.locator('#date25').isVisible(), 'V25 loaded');
    await a.locator('#preview25').click();
    await p.locator('[data-version="26"]').click();
    ok(await p.locator('#v25').isHidden(), 'V26 only');
    await p.locator('[data-version="both"]').click();
    ok((await b.locator('#p-es').getAttribute('aria-pressed')) === 'true' && (await a.locator('#close25').isVisible()), 'comparison state preserved');
    await b.locator('#openSms26').click();
    ok(await b.locator('#start26').isVisible(), 'check-in from comparison');
    await b.locator('#flowBack').click();
    ok(await b.locator('#questionnaire').isVisible(), 'visit entry');
    ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'width');
    const scan = await p.evaluate(async () =>
      (await axe.run({ runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } })).violations.map((v) => v.id),
    );
    console.log(width, scan);
    assert.deepEqual(scan, []);
    runs++;
    await p.close();
  }
  ok(!errors.length, 'no browser errors or remote requests');
  console.log({ passes, runs, fail });
});
