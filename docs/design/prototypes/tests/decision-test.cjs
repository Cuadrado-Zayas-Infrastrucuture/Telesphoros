const assert = require('node:assert/strict');
require('./run.cjs')(async (browser, axe) => {
  let passes = 0,
    runs = 0,
    issues = [];
  const ok = (v, m) => {
    assert.ok(v, m);
    passes++;
  };
  const url = require('url').pathToFileURL(process.cwd() + '/Telesphoros-V26.html').href;
  for (const width of [1280, 375, 320, 768, 1024, 1440]) {
    const p = await browser.newPage({ viewport: { width, height: 920 }, reducedMotion: 'reduce' });
    p.setDefaultTimeout(3800);
    p.on('pageerror', (e) => {
      issues.push(e.name);
      console.log(e.message.slice(0, 140));
    });
    p.on('request', (r) => {
      if (/^https?:/.test(r.url())) issues.push('external');
    });
    const l = (s) => p.locator(s),
      click = (s) => l(s).click(),
      txt = (s) => l(s).innerText(),
      pick = (s, v) => l(s).selectOption(v);
    const audit = async (name) => {
      await p.mouse.move(0, 0);
      await p.evaluate(() => document.activeElement?.blur());
      const scan = await p.evaluate(async () => {
        const result = await axe.run({ runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } });
        return {
          axe: result.violations.map((v) => [v.id, v.nodes[0].target, v.nodes[0].failureSummary]),
          overflow: document.documentElement.scrollWidth > innerWidth,
          clip: [...document.querySelectorAll('#decide24 button,#decide24 input:not([type=checkbox]),#decide24 select,#decide24 .panel')]
            .filter((e) => e.clientWidth > 0 && ((!['INPUT', 'SELECT'].includes(e.tagName) && e.scrollWidth > e.clientWidth + 2) || e.getBoundingClientRect().height < 44))
            .map((e) => e.id || e.className),
        };
      });
      if (scan.axe.length || scan.overflow || scan.clip.length) issues.push(name + width);
      console.log(name, width, JSON.stringify(scan));
      runs++;
      if ([1280, 375].includes(width)) await p.screenshot({ path: name + '-' + width + '.png', fullPage: true });
    };
    const choices = async (a) => {
      for (const [k, v] of Object.entries(a)) await pick('#q-' + k, v);
    };
    await p.goto(url + '#decision');
    await p.addScriptTag({ path: axe });
    await p.evaluate(() => document.fonts.ready);
    ok(await l('#decide24').isVisible(), 'decision support example');
    await audit('Alternatives');
    if (width <= 915) {
      await click('#jump24');
      ok(await l('#options24').evaluate((el) => document.activeElement === el), 'jump to comparison');
    }
    await click('#next-tic');
    ok(await l('#q-acs').evaluate((el) => document.activeElement === el), 'jump to required check');
    ok((await l('#choose-tic').isDisabled()) && !(await l('.dose24').count()), 'no eligibility assumed');
    await choices({ acs: 'yes', bleed: 'no', history: 'tia', weight: 'adult', risk: 'clear', ticCheck: 'clear', praCheck: 'clear' });
    ok((await l('#choose-tic').isEnabled()) && (await l('#choose-pra').isDisabled()), 'TIA excludes prasugrel');
    await audit('PriorTIA');
    await click('#evidence-tic summary');
    await click('#ask24');
    await audit('Evidence');
    await pick('#q-bleed', 'yes');
    ok(!(await l('.dose24').count()) && !(await l('.option24 button:enabled').count()), 'bleeding blocks both');
    await pick('#q-bleed', 'no');
    await click('#choose-tic');
    ok(await l('#saveChoice').isDisabled(), 'final review required');
    await l('#rationale24').fill('Reviewed for this demo');
    await click('#confirm24');
    await audit('Decision');
    await click('#edit24');
    await pick('#q-history', 'bleed');
    ok(!(await l('.dose24').count()) && (await l('#choose-tic').isDisabled()), 'changed answer removes dose');
    await pick('#q-history', 'none');
    await click('#choose-tic');
    ok((await l('#rationale24').inputValue()) === '' && !(await l('#confirm24').isChecked()), 'old selection invalidated');
    await l('#rationale24').fill('Reviewed for this demo');
    await click('#confirm24');
    await click('#saveChoice');
    ok((await txt('#med23')).includes('Ticagrelor'), 'saved alternative');
    await click('#next23');
    await click('#context23');
    await click('#compare24');
    ok(!(await l('.dose24').count()), 'checklist per medicine');
    await choices({ intensity: 'high', liver: 'no', muscle: 'no', kidney: 'normal', atoCheck: 'clear', pravCheck: 'clear' });
    ok((await l('#choose-ato').isEnabled()) && (await l('#choose-prav').isDisabled()), 'intensity filter');
    await audit('Statins');
    await pick('#q-intensity', 'moderate');
    await pick('#q-kidney', 'severe');
    ok((await txt('#card-prav')).includes('10 mg'), 'renal reference');
    await click('#theme');
    await audit('OptionsDark');
    await click('#back24');
    await click('#change24');
    await click('#unsure23');
    ok(!(await l('#compare24').count()), 'unknown indication holds');
    await click('#context23');
    await click('#compare24');
    ok((await l('#q-intensity').inputValue()) === '', 'context resets old answers');
    await click('#switch24');
    ok((await txt('#med23')).includes('Ticagrelor'), 'switch returns to saved decision');
    await click('[data-medicine="1"]');
    await click('#compare24');
    await click('#consult24');
    await click('#save23');
    await click('#summary23');
    ok((await txt('#plans23')).includes('Ticagrelor') && (await txt('#plans23')).includes('specialist'), 'handoff in plan summary');
    await pick('#example23', 'conflict');
    await click('#physicianMode');
    ok(!(await l('#compare24').count()) && !(await l('#decide24').count()), 'unverified report stays held');
    await p.close();
  }
  console.log(issues);
  assert.deepEqual(issues, []);
  console.log({ passes, runs, fail: 0 });
});
