const assert = require('node:assert/strict'),
  { pathToFileURL } = require('url');
require('./run.cjs')(async (browser, axe) => {
  let passes = 0,
    runs = 0,
    issues = [];
  const ok = (v, m) => {
    assert.ok(v, m);
    passes++;
  };
  const url = pathToFileURL(process.cwd() + '/Telesphoros-V26.html').href;
  for (const width of [1280, 375, 320, 768, 1024, 1440]) {
    const p = await browser.newPage({ viewport: { width, height: width < 400 ? 810 : 900 }, reducedMotion: 'reduce' });
    p.setDefaultTimeout(4200);
    p.on('pageerror', (e) => {
      issues.push(e.name);
      console.log(e.message.slice(0, 140));
    });
    p.on('request', (r) => {
      if (/^https?:/.test(r.url())) issues.push('external');
    });
    const l = (s) => p.locator(s),
      click = (s) => l(s).click(),
      txt = (s) => l(s).innerText();
    await p.goto(url + '#invite');
    await p.addScriptTag({ path: axe });
    await p.evaluate(() => document.fonts.ready);
    ok(await l('#sms26').isVisible(), 'SMS invitation preview');
    const audit = async (name) => {
      await p.mouse.move(0, 0);
      const scan = await p.evaluate(async () => {
        document.activeElement?.blur();
        const check = await axe.run({ runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } });
        return {
          axe: check.violations.map((v) => [v.id, v.nodes[0].target, v.nodes[0].failureSummary]),
          overflow: document.documentElement.scrollWidth > innerWidth,
          clip: [...document.querySelectorAll('#checkin button,#checkin input,.page26,.phone26,#dialog[open]')]
            .filter((e) => e.clientWidth > 0 && (e.scrollWidth > e.clientWidth + 2 || e.getBoundingClientRect().height < 44))
            .map((e) => e.id || e.className),
        };
      });
      if (scan.axe.length || scan.overflow || scan.clip.length) issues.push(name + width);
      console.log(name, width, JSON.stringify(scan));
      runs++;
      if ([1280, 375].includes(width)) await p.screenshot({ path: name + '-' + width + '.png', fullPage: true });
    };
    const choose = (v) => click('#a-' + v),
      next = () => click('#next26');
    const answer = async (v) => {
      await choose(v);
      await next();
    };
    await audit('SMS');
    ok(!/Rivera|DEMO|Simva|LDL/.test(await txt('#sms26')), 'invitation excludes identifiers, medications and outcomes');
    await click('#p-es');
    await click('#openSms26');
    ok((await txt('#checkin')).includes('Simvastatina') && !(await l('#profile').isVisible()), 'Spanish patient mode');
    await audit('WelcomeES');
    await click('#start26');
    await next();
    ok(await l('.error26').isVisible(), 'required safety answer');
    await choose('yes');
    ok((await txt('.danger26')).includes('911') && !(await l('#next26').count()) && !(await l('#sendAnswers').count()), 'urgent stop');
    await audit('UrgentES');
    await click('#correct26');
    await answer('no');
    await choose('improved');
    await click('#p-en');
    ok((await l('#a-improved').getAttribute('aria-pressed')) === 'true', 'switch keeps response');
    await next();
    await choose('yes');
    await l('#value26-0').fill('bad');
    await l('#date26').fill('2026-12-29');
    await next();
    ok(await l('.error26').isVisible(), 'bad number and future date rejected');
    await l('#value26-0').fill('92,5');
    await l('#date26').fill('2026-12-27');
    await audit('ResultEN');
    await next();
    await answer('yes');
    await choose('Muscle-pain');
    await choose('Other');
    await click('#p-es');
    await l('#other26').fill('<em>ejemplo</em>');
    await audit('SymptomsES');
    await next();
    await answer('week');
    await choose('Severe');
    ok((await txt('.attention26')).includes('911'), 'severe warning immediately');
    await next();
    await answer('some');
    await choose('0');
    await audit('ScoreES');
    await next();
    await audit('DosesES');
    await answer('missed');
    await answer('2');
    await choose('Cost');
    await choose('Access');
    await next();
    await audit('ReviewES');
    ok((await txt('#review26')).includes('92,5') && (await txt('#review26')).includes('0/10'), 'original measurement and zero');
    await click('#edit-missed');
    await answer('1');
    ok((await txt('#edit-missed')).includes('1 dosis'), 'answer edited');
    await click('#sendAnswers');
    await audit('CompleteES');
    ok(!(await l('#sendAnswers').count()) && !(await l('#profile').isVisible()), 'completion distinct from clinic');
    await click('#handoff26');
    ok((await txt('#dialog')).includes('Cost') && (await txt('#dialog')).includes('Muscle pain') && !(await l('#dialog em').count()), 'safe bilingual summary');
    await audit('PatientHandoff');
    await click('#useAnswers');
    await click('#as-response-1');
    await click('#toMeasure');
    ok((await l('#m0').inputValue()) === '92.5' && (await l('#metricSource').inputValue()) === 'Patient report', 'clinical fields attributed');
    ok((await l('#repeatScore').inputValue()) === '0', 'zero prefills');
    await click('#toConfirm');
    await l('#plan').selectOption('No further follow-up needed');
    await click('#saveFollow');
    await click('#open4');
    await click('#timeline > summary');
    await click('#structured summary');
    const event = JSON.parse(await txt('#eventPreview')),
      original = event.patientSubmission;
    ok(original.language === 'es' && original.answers.response === 'improved' && event.assessment.response === 'unchanged', 'original retained');
    ok(
      original.details.missed === '1' &&
        original.details.barriers.join(',') === 'Cost,Access' &&
        original.details.severity === 'Severe' &&
        original.details.onset === 'week' &&
        original.details.impact === 'some',
      'structured missed doses and symptom detail',
    );
    ok(
      original.details.measurements[0].unit === 'mg/dL' && original.details.measurements[0].value === 92.5 && event.measurements[1].source === 'patient-reported',
      'measurement provenance',
    );
    await p.goto('about:blank');
    await p.goto(url.replace('Telesphoros-V26', 'Patient-V26') + '#es');
    await p.addScriptTag({ path: axe });
    await p.evaluate(() => document.fonts.ready);
    await click('#start26');
    await click('#p-en');
    await audit('SafetyEN');
    for (const v of ['no', 'unchanged', 'no', 'no', 'unknown', 'all']) await answer(v);
    ok(!(await l('#edit-onset').count()) && !(await l('#edit-barriers').count()), 'brief path');
    await click('#edit-adherence');
    await answer('stopped');
    await answer('Symptoms');
    ok(await l('#edit-barriers').isVisible(), 'branches after edit');
    await click('#edit-adherence');
    await answer('all');
    ok(!(await l('#edit-barriers').count()), 'hidden responses cleared');
    await click('#sendAnswers');
    await audit('SoloComplete');
    ok(!(await l('#profile,#handoff26,#desk,#dialog').count()), 'standalone contains no staff surfaces');
    await click('#again26');
    await click('#start26');
    ok((await l('#a-no').getAttribute('aria-pressed')) === 'false', 'no stale responses on repeat');
    await p.close();
  }
  console.log(issues);
  assert.deepEqual(issues, []);
  console.log({ passes, runs, fail: 0 });
});
