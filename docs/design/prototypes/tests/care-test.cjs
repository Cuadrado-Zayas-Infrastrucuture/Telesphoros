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
    p.setDefaultTimeout(4200);
    p.on('pageerror', (e) => {
      issues.push(e.name);
      console.log(e.message.slice(0, 130));
    });
    p.on('request', (r) => {
      if (/^https?:/.test(r.url())) issues.push('external');
    });
    const l = (s) => p.locator(s),
      click = (s) => l(s).click(),
      txt = (s) => l(s).innerText();
    await p.goto(url + '#plan');
    await p.addScriptTag({ path: axe });
    await p.evaluate(() => document.fonts.ready);
    ok(await l('#care25').isVisible(), 'care plan linked to verified decision');
    const audit = async (name) => {
      await p.mouse.move(0, 0);
      const scan = await p.evaluate(async () => {
        document.activeElement?.blur();
        const result = await axe.run({ runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } });
        return {
          axe: result.violations.map((v) => [v.id, v.nodes[0].target, v.nodes[0].failureSummary]),
          overflow: document.documentElement.scrollWidth > innerWidth,
          clip: [...document.querySelectorAll('.panel, .paper25, #care25 button, .saved25 button, #care25 input:not([type=checkbox]),dialog[open]')]
            .filter((e) => e.clientWidth > 0 && (e.scrollWidth > e.clientWidth + 2 || e.getBoundingClientRect().height < 44))
            .map((e) => e.id || e.className),
        };
      });
      if (scan.axe.length || scan.overflow || scan.clip.length) issues.push(name + width);
      console.log(name, width, JSON.stringify(scan));
      runs++;
      if ([1280, 375].includes(width)) await p.screenshot({ path: name + '-' + width + '.png', fullPage: !name.startsWith('Preview') });
    };
    await audit('Plan');
    ok((await l('#rationale24').inputValue()).includes('TIA'), 'reason from sample');
    ok(await l('#saveChoice').isDisabled(), 'no confirmation assumed');
    await click('#confirm24');
    await click('#lang-es');
    ok(!(await l('#confirm24').isChecked()), 'editing language clears approval');
    ok((await txt('.handout25 .paper25')).includes('sangrado') && !(await txt('.handout25 .paper25')).includes('TIA'), 'Spanish, no private rationale');
    await audit('Spanish');
    await click('#preview25');
    await audit('PreviewDraft');
    ok(!(await l('#print25').count()), 'draft has no print action');
    await p.keyboard.press('Escape');
    await l('#note25').fill('Private chart note <em>demo</em>');
    await l('#date25').fill('2026-12-27');
    ok((await l('#confirm24').isDisabled()) && (await txt('.handout25 .paper25')).includes('pendiente'), 'past dates refused');
    await click('[data-offset="14"]');
    ok((await txt('.handout25 .paper25')).includes('enero') && (await l('#date25').inputValue()) === '2027-01-11', 'date synchronized');
    const checks = l('#care25 fieldset input');
    for (let i = 0; i < 3; i++) await checks.nth(i).uncheck();
    ok(await l('#confirm24').isDisabled(), 'requires monitoring');
    await checks.nth(0).check();
    ok(!(await txt('.handout25 .next25')).includes('Falta de aire'), 'targets update');
    await click('#confirm24');
    await click('#saveChoice');
    ok((await l('#openFollow25').isVisible()) && (await txt('.handout25 .paper25')).includes('enero'), 'saved with preferred language');
    await audit('SavedPlan');
    if (width === 1280) {
      const path = 'checks/no-preview.pdf';
      await p.pdf({ path, format: 'Letter' });
      const plain = require('node:child_process').execFileSync('pdftotext', [path, '-'], { encoding: 'utf8' });
      ok(plain.includes('enero') && !/Private|Elena|Chart|DEMO-|PGX-|TIA/.test(plain), 'browser print excludes clinical data');
    }
    for (const lang of ['es', 'en']) {
      await click('#lang-' + lang);
      await click('#preview25');
      await audit('Preview-' + lang);
      ok(await l('#print25').isVisible(), 'print enabled after approval');
      if (width === 1280) {
        const { execFileSync: exec } = require('node:child_process');
        for (const format of ['Letter', 'A4']) {
          const path = 'checks/handout-' + lang + '-' + format + '.pdf';
          await p.pdf({ path, format });
          const plain = exec('pdftotext', [path, '-'], { encoding: 'utf8' });
          ok(/Pages: +1/.test(exec('pdfinfo', [path], { encoding: 'utf8' })), 'one page');
          ok(
            plain.includes(lang === 'es' ? 'enero' : 'January') &&
              plain.includes('ticagrelor') &&
              !/Private|TIA|Elena|CYP2C19|PGX-|Print preview|Chart only|90 mg|DEMO-/.test(plain),
            'handout only',
          );
        }
      }
      await click('#close25');
    }
    await click('#openFollow25');
    ok(
      (await txt('#dialog')).includes('Ticagrelor') && (await txt('#dialog')).includes('Private chart note') && !(await l('#dialog em').count()),
      'linked visit with escaped note',
    );
    await audit('LinkedVisit');
    await click('#questionnaire');
    ok((await l('#p-es').getAttribute('aria-pressed')) === 'true' && !/Ticagrelor/i.test(await txt('#sms26')), 'preferred language without medication in invitation');
    await click('#openSms26');
    ok((await txt('.focus26')).includes('Sangrado') && !(await txt('.focus26')).includes('Falta de aire'), 'only selected monitoring goals');
    await click('#flowBack');
    await click('#move');
    await l('#fnote').fill('Sample change');
    await click('[data-days="30"]');
    await click('#saveFollow');
    await click('#open4');
    await click('#reopen25');
    ok((await txt('.handout25 .next25')).includes('27 de enero'), 'reprint uses rescheduled date and saved language');
    await click('#openFollow25');
    await click('#document');
    await click('#as-response-1');
    await click('#as-symptoms-0');
    await click('#as-adherence-0');
    await click('#toMeasure');
    await l('#symptomType').selectOption('Bleeding');
    await click('#toConfirm');
    await l('#plan').selectOption('No further follow-up needed');
    await click('#saveFollow');
    ok((await txt('#content')).includes('Ticagrelor'), 'completed assessment belongs to selected option');
    await click('#open4');
    await click('#timeline > summary');
    ok((await txt('#timeline')).includes('Bleeding'), 'targeted outcome saved');
    await click('#reopen25');
    ok((await txt('.handout25 .next25')).includes('completado'), 'no stale date after completion');
    await click('#openFollow25');
    await p.keyboard.press('Escape');
    await click('#switchPatient');
    await click('[data-patient="1"]');
    await click('#dueLink');
    ok(!(await txt('#content')).includes('Ticagrelor'), 'patient isolation');
    await p.goto('about:blank');
    await p.goto(url + '#lipids');
    await p.addScriptTag({ path: axe });
    for (const [q, v] of Object.entries({ intensity: 'moderate', liver: 'no', muscle: 'no', kidney: 'normal', atoCheck: 'clear', pravCheck: 'clear' }))
      await l('#q-' + q).selectOption(v);
    await click('#choose-ato');
    await click('#lang-es');
    ok(
      (await txt('.handout25 .paper25')).includes('atorvastatina') &&
        (await txt('.handout25 .paper25')).includes('simvastatina') &&
        (await txt('.handout25 .paper25')).includes('LDL') &&
        (await l('#date25').inputValue()) === '2027-01-25',
      'statin specific content and date',
    );
    await click('#theme');
    await audit('StatinPlan');
    await l('#rationale24').fill('Test rationale');
    await click('#confirm24');
    await click('#saveChoice');
    await click('#openFollow25');
    await click('#document');
    await click('#as-response-1');
    await click('#as-symptoms-1');
    await click('#as-adherence-0');
    await click('#toMeasure');
    ok((await l('#m0').isVisible()) && (await txt('#measureForm')).includes('LDL'), 'statin measured outcome');
    if (width === 1280) {
      for (const [hash, id, expected] of [
        ['#plan-es', 'pra', 'prasugrel'],
        ['#lipids', 'prav', 'pravastatina'],
      ]) {
        await p.goto('about:blank');
        await p.goto(url + hash);
        if (id === 'pra') {
          ok((await l('#lang-es').getAttribute('aria-pressed')) === 'true', 'Spanish direct link');
          await click('#edit24');
          await l('#q-history').selectOption('none');
        } else {
          for (const [q, v] of Object.entries({ intensity: 'moderate', liver: 'no', muscle: 'no', kidney: 'normal', atoCheck: 'clear', pravCheck: 'clear' }))
            await l('#q-' + q).selectOption(v);
        }
        await click('#choose-' + id);
        await click('#lang-es');
        ok((await txt('.handout25 .paper25')).includes(expected), 'correct handout for ' + id);
      }
    }
    await p.close();
  }
  console.log(issues);
  assert.deepEqual(issues, []);
  console.log({ passes, runs, fail: 0 });
});
