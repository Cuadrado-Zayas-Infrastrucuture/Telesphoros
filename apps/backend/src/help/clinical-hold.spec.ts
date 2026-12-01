import { CLINICAL_HOLD_SWITCH, clinicalHoldLifted } from './clinical-hold';

// Spec 053 C4b, the AI safety document: only the exact text `true` lifts the founder's clinical hold. The switch's name comes from the reader, so
// this test is not a second reader for .github/ci/clinical-hold.test.mjs.
describe("the founder's clinical-hold switch", () => {
  it('is lifted by exactly `true`', () => {
    expect(clinicalHoldLifted({ [CLINICAL_HOLD_SWITCH]: 'true' })).toBe(true);
  });

  it.each([undefined, '', 'TRUE', 'True', ' true', 'true ', '1', 'yes', 'on', 'false'])('holds for %p', (value) => {
    expect(clinicalHoldLifted({ [CLINICAL_HOLD_SWITCH]: value })).toBe(false);
  });

  it('holds when the switch is absent, whatever else is set', () => {
    expect(clinicalHoldLifted({ HELP_MODEL: 'enabled' })).toBe(false);
  });
});
