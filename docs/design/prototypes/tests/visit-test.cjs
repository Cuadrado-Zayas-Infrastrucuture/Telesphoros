const assert = require('node:assert/strict'),
  { pathToFileURL } = require('url');
require('./run.cjs')(async (browser, axe) => {
  let passes = 0,
    runs = 0;
  const errors = [];
  const ok = (c, t) => {
    assert.ok(c, t);
    console.log(t);
    passes++;
  };
  const url = pathToFileURL(process.cwd() + '/Telesphoros-V26.html').href;
  for (const w of [1280, 375, 320, 768]) {
    const p = await browser.newPage({ viewport: { width: w, height: w === 320 ? 650 : 900 } });
    p.setDefaultTimeout(2700);
    p.on('pageerror', (e) => {
      errors.push(e.name);
      console.log('error', e.message.slice(0, 110));
    });
    p.on('request', (r) => {
      if (/^https?:/.test(r.url())) errors.push('external');
    });
    const loc = (s) => p.locator(s),
      click = (s) => loc(s).click(),
      fill = (s, v) => loc(s).fill(v),
      text = (s) => loc(s).innerText(),
      pick = (s, v) => loc(s).selectOption(v);
    async function audit(s) {
      await p.mouse.move(0, 0);
      await p.evaluate(() => document.activeElement.blur());
      const a = await p.evaluate(async () => {
        const scan = await axe.run({ runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } });
        return {
          axe: scan.violations.map((v) => [v.id, v.nodes.slice(0, 2).map((n) => n.target)]),
          small: [...document.querySelectorAll('button,a,summary,select,.opt')].filter((b) => b.offsetHeight && b.offsetHeight < 44).map((b) => b.id || b.className),
          clips: [...document.querySelectorAll('dialog[open],.flowBody,.visitChoice,.opt,.panel')].filter((n) => n.scrollWidth > n.clientWidth + 1).map((n) => n.id || n.className),
          overflow: document.documentElement.scrollWidth > innerWidth,
        };
      });
      console.log(w, s, JSON.stringify(a));
      await p.screenshot({ path: s + '-' + w + '.png' });
      assert.deepEqual(a, { axe: [], small: [], clips: [], overflow: false });
      runs++;
    }
    await p.goto(url + '#followups');
    await p.addScriptTag({ path: axe });
    await p.evaluate(() => document.fonts.ready);
    ok(await loc('#open0').isVisible(), 'direct link');
    await audit('Queue');
    await click('#open0');
    await audit('Review');
    await click('#questionnaire');
    await audit('Patient');
    await click('#openSms26');
    await click('#start26');
    for (const v of ['no', 'improved', 'no', 'yes', 'Fatigue', 'today', 'Mild', 'none', '2', 'all']) {
      await click('#a-' + v);
      await click('#next26');
    }
    await click('#sendAnswers');
    await click('#handoff26');
    ok(await loc('#useAnswers').isVisible(), 'unreviewed questionnaire');
    await click('#useAnswers');
    await audit('Assess');
    await click('#as-response-1');
    await click('#toMeasure');
    await audit('Measure');
    await fill('#m0', '6.5');
    await click('#toConfirm');
    await audit('Confirm');
    ok((await text('#dialog')).includes('Unchanged'), 'edited response shown');
    await click('#flowBack');
    ok((await loc('#m0').inputValue()) === '6.5', 'draft intact');
    await click('#toConfirm');
    await click('#saveFollow');
    ok(await loc('#plan').isVisible(), 'requires plan');
    await pick('#plan', 'No further follow-up needed');
    await click('#saveFollow');
    await click('#open0');
    await click('#timeline > summary');
    await audit('Timeline');
    await click('#structured summary');
    const event = JSON.parse(await text('#eventPreview'));
    ok(event.assessment.response === 'unchanged' && event.patientSubmission.answers.response === 'improved', 'independent sources');
    ok(event.measurements[0].value === 6.5 && event.measurements[0].unit === '%' && event.version === 1, 'typed value, unit and version');
    ok(!JSON.stringify(event).includes('Elena') && !JSON.stringify(event).includes('DEMO-0042'), 'no identifiers in preview');
    await p.keyboard.press('Escape');
    await click('#openFilter');
    await click('#open1');
    await click('#document');
    await click('#as-response-0');
    await click('#toMeasure');
    await fill('#m0', '121');
    await click('#toConfirm');
    ok(await loc('#m1').isVisible(), 'incomplete pair stopped');
    await fill('#m1', '72');
    await click('#toConfirm');
    await pick('#plan', 'Schedule next follow-up');
    await click('[data-days="7"]');
    await click('#saveFollow');
    await click('#open1');
    await click('#document');
    await click('#as-response-2');
    await click('#toMeasure');
    await click('#toConfirm');
    await pick('#plan', 'No further follow-up needed');
    await click('#saveFollow');
    await click('#open1');
    await click('#timeline > summary');
    ok((await loc('.visitEvent').count()) === 2, 'two visits in one thread');
    await p.keyboard.press('Escape');
    await click('#profile');
    await pick('#role', 'Admin');
    await click('#done');
    if (w > 900) await click('#ad-outcomes');
    else await pick('#adminSection', 'outcomes');
    await click('#visitView');
    await pick('#period', '1');
    ok((await text('#totalRecords')).startsWith('3 assessments'), 'one observation per visit');
    ok((await text('#reportBody')).includes('2 threads'), 'distinct thread denominator');
    await p.goto('about:blank');
    await p.goto(url + '#statin');
    await p.addScriptTag({ path: axe });
    await click('#document');
    await click('#as-response-0');
    await click('#as-symptoms-1');
    await click('#as-adherence-0');
    await audit('Quick');
    await click('#skipMeasure');
    await click('#flowBack');
    await click('#toMeasure');
    ok((await text('#dialog')).includes('LDL cholesterol'), 'statin-specific detail');
    await click('.comparisonMeasure summary');
    await fill('#repeatScore', '0');
    await click('#toConfirm');
    await pick('#plan', 'No further follow-up needed');
    await click('#saveFollow');
    await click('#open4');
    ok((await text('.scoreTrend')).includes('0'), 'repeat score zero preserved');
    await p.goto('about:blank');
    await p.goto(url + '#patient-form');
    await click('#start26');
    await click('#next26');
    ok(await loc('#patientCheck').isVisible(), 'patient form requires answers');
    await click('#flowBack');
    await click('#document');
    await click('#as-response-1');
    await click('#as-symptoms-1');
    await click('#as-adherence-0');
    await click('#skipMeasure');
    await pick('#plan', 'No further follow-up needed');
    await click('#saveFollow');
    await click('#open0');
    await click('#timeline > summary');
    await click('#structured summary');
    const fast = JSON.parse(await text('#eventPreview'));
    ok(fast.measurements[0].value === null && fast.details.cost === null && fast.assessment.response === 'unchanged', 'short path preserves missingness');
    await p.close();
  }
  ok(!errors.length, 'no external calls or JS errors');
  console.log({ passes, runs, fail: 0 });
});
