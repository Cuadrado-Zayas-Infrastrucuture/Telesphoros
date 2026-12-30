const assert = require('node:assert/strict'),
  { pathToFileURL } = require('url');
require('./run.cjs')(async (browser, axe) => {
  let passes = 0,
    runs = 0;
  const ok = (value, why) => {
    assert.ok(value, why);
    passes++;
  };
  for (const width of [375, 1280]) {
    const p = await browser.newPage({ viewport: { width, height: 850 }, reducedMotion: 'reduce' });
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.name));
    p.on('request', (r) => {
      if (/^https?:/.test(r.url())) errors.push('external');
    });
    p.setDefaultTimeout(4000);
    const url = pathToFileURL(process.cwd() + '/Telesphoros-V26.html').href;
    const l = (s) => p.locator(s),
      click = (s) => l(s).click(),
      txt = (s) => l(s).innerText();
    await p.goto(url + '#plan-es');
    await p.addScriptTag({ path: axe });
    await click('#confirm24');
    await click('#saveChoice');
    await click('#openFollow25');
    await click('#questionnaire');
    await click('#openSms26');
    ok((await txt('#checkin')).includes('Sangrado') && (await txt('#checkin')).includes('Ticagrelor'), 'linked plan');
    await click('#start26');
    for (const v of ['no', 'unchanged', 'no', 'missed', '1', 'Cost']) {
      await click('#a-' + v);
      if (v === 'missed') await p.screenshot({ path: 'Adherence-' + width + '.png', fullPage: true });
      await click('#next26');
    }
    ok(!(await l('#edit-score,#edit-measurement').count()), 'no irrelevant measurements');
    await click('#sendAnswers');
    await click('#handoff26');
    ok((await l('#useAnswers').isVisible()) && !(await l('#questionnaire').count()), 'only one pending submission');
    await p.screenshot({ path: 'ClinicianReview-' + width + '.png' });
    ok(await l('#dialog .flowBody>.summaryLine span').evaluateAll((nodes) => nodes.every((el) => el.getBoundingClientRect().width > 60)), 'readable clinical labels');
    const violations = await p.evaluate(async () =>
      (await axe.run({ runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } })).violations.map((v) => v.id),
    );
    assert.deepEqual(violations, []);
    runs++;
    await click('#useAnswers');
    await click('#skipMeasure');
    await l('#plan').selectOption('No further follow-up needed');
    await click('#saveFollow');
    await click('#open4');
    await click('#timeline > summary');
    await click('#structured summary');
    const saved = JSON.parse(await txt('#eventPreview'));
    ok(saved.context.drug === 'Ticagrelor' && saved.context.gene === 'CYP2C19' && saved.patientSubmission.language === 'es', 'same medication and language');
    ok(saved.patientSubmission.details.missed === '1' && saved.patientSubmission.details.barriers[0] === 'Cost', 'adherence detail on short clinical path');
    ok(!JSON.stringify(saved.patientSubmission).includes('DEMO-') && !JSON.stringify(saved.patientSubmission).includes('Rivera'), 'no chart identity in responses');
    await click('#reopen25');
    ok((await txt('.handout25 .next25')).includes('completado'), 'plan reflects completed review');
    await p.goto('about:blank');
    await p.goto(url.replace('Telesphoros-V26', 'Patient-V26'));
    await p.evaluate(() => document.fonts.ready);
    await p.screenshot({ path: 'Standalone-' + width + '.png', fullPage: true });
    ok(await l('.patient26').evaluate((el) => getComputedStyle(el).fontFamily.toLowerCase().includes('inter')), 'workspace typeface on standalone');
    ok((await l('#p-en').getAttribute('aria-pressed')) === 'true' && !(await l('#flowBack').count()), 'standalone English');
    await click('#start26');
    await click('#a-unknown');
    ok((await txt('#checkin')).includes('911') && !(await l('#next26').count()), 'uncertain emergency path');
    await click('#p-es');
    ok((await txt('h1')).includes('Llame'), 'urgent guidance remains on language change');
    ok(await p.evaluate(() => !localStorage.length && !sessionStorage.length), 'no responses persisted');
    ok(!errors.length, 'no runtime or network errors');
    await p.close();
  }
  console.log({ passes, runs, fail: 0 });
});
