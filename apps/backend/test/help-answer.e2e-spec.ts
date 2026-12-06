import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { ModelPort } from '@telesphoros/ai-service';
import type { Role } from '@telesphoros/shared-types';
import request from 'supertest';
import { HelpCaps, InMemoryHelpCaps } from '../src/help/help-caps';
import { HELP_MODEL_PORT, HelpModelSwitch } from '../src/help/help.module';
import { createTestApp, tenantsOf } from './helpers/app';
import { bearer, signToken } from './helpers/tokens';

/**
 * POST /help/answer (spec 053 C3b, plan-slice-c3.md section 4). Off by default: 503 after sign-in and role, before the body is read. With the switch on and a
 * scripted model, the route answers from the help lane with the person's roles from the session. Every product article is still a draft, so no question reaches
 * the model yet, whatever is asked: the curated answer comes back. Nothing typed is logged (FR-H9). Synthetic data only.
 */
const suffix = randomUUID().slice(0, 8);
const ORG = `tenant-help-${suffix}`;
const PATIENT = '/patients/0f8fad5b-d9cb-469f-a165-70867728950e';
const ROLES: Role[] = ['reader', 'clinician', 'admin', 'reviewer'];
const token = (roles: Role[]) => signToken({ sub: `person-${randomUUID().slice(0, 8)}`, tenant: ORG, roles });

let off: NestExpressApplication;
let on: NestExpressApplication;
const calls: unknown[] = [];
const port: ModelPort = {
  identity: { modelId: 'scripted-v1', invocationPath: 'scripted', sdkVersion: 'none' },
  complete: (modelRequest) => {
    calls.push(modelRequest);
    return Promise.reject(new Error('the scripted model is never reached while every article is a draft'));
  },
};

beforeAll(async () => {
  off = await createTestApp();
  on = await createTestApp({
    overrides: [
      { provide: HelpModelSwitch, useValue: { enabled: true } },
      { provide: HELP_MODEL_PORT, useValue: port },
      { provide: HelpCaps, useValue: new InMemoryHelpCaps({ tenantDaily: 5, fleetMonthly: 50 }) },
    ],
  });
  // Both apps may share one database (the PostgreSQL tier), so the second registration of the same organization is allowed to find it there.
  const register = (app: NestExpressApplication) => tenantsOf(app).registerTenant({ id: ORG, displayName: ORG, by: 'test-help' });
  for (const app of [off, on]) await register(app).catch(() => undefined);
});
afterAll(async () => {
  await off.close();
  await on.close();
});
beforeEach(() => {
  calls.length = 0;
});

describe('while the switch is off (the default, and the only setting configuration accepts until C4)', () => {
  it('answers 401 without a token and 403 without a role, so a caller learns nothing about the switch', async () => {
    await request(off.getHttpServer()).post('/api/v1/help/answer').send({ question: 'what is a held result', pathname: '/workspace' }).expect(401);
    await request(off.getHttpServer())
      .post('/api/v1/help/answer')
      .set(bearer(await token([])))
      .send({ question: 'what is a held result', pathname: '/workspace' })
      .expect(403);
  });

  it('answers 503 HELP_MODEL_OFF for every role, before the body is read', async () => {
    for (const role of ROLES) {
      const response = await request(off.getHttpServer())
        .post('/api/v1/help/answer')
        .set(bearer(await token([role])))
        .send({ not: 'a question' })
        .expect(503);
      expect(JSON.stringify(response.body)).toContain('HELP_MODEL_OFF');
    }
  });
});

describe('with the switch on and a scripted model (tests only)', () => {
  const ask = async (body: object, roles: Role[] = ['clinician']) =>
    request(on.getHttpServer())
      .post('/api/v1/help/answer')
      .set(bearer(await token(roles)))
      .send(body);

  it.each([
    ['no address', { question: 'what is a held result' }],
    ['an empty question', { question: '   ', pathname: '/workspace' }],
    ['a question over 500 characters', { question: 'a'.repeat(501), pathname: '/workspace' }],
    ['a link instead of an address', { question: 'what is a held result', pathname: 'https://example.invalid/workspace' }],
    ['roles in the body (they come from the session only)', { question: 'what is a held result', pathname: '/workspace', roles: ['admin'] }],
  ])('refuses %s with 400', async (_name, body) => {
    expect((await ask(body)).status).toBe(400);
    expect(calls).toEqual([]);
  });

  it('refuses a question about a patient with the refusal and the link to the results, and never calls the model', async () => {
    const response = await ask({ question: 'can my patient take clopidogrel', pathname: PATIENT });
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ kind: 'curated', answer: { kind: 'refusal', patientLink: `${PATIENT}#patient-results` } });
    expect(calls).toEqual([]);
  });

  it("answers a good match with the curated article while no article is signed, and never says why the model's answer was not used", async () => {
    const response = await ask({ question: 'what is a held result', pathname: '/workspace' }, ['reader']);
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ kind: 'curated', answer: { kind: 'quote' } });
    expect(response.body).not.toHaveProperty('reason');
    expect(JSON.stringify(response.body)).not.toContain('NO_SIGNED_ARTICLE');
    expect(calls).toEqual([]);
  });

  it('keeps no question or answer text: the one log line per question is the receipt (FR-H9, decision C3-D3)', async () => {
    const logged = [jest.spyOn(Logger.prototype, 'log'), jest.spyOn(Logger.prototype, 'warn'), jest.spyOn(Logger.prototype, 'error')];
    try {
      const questions = ['what is a held result', 'can my patient take clopidogrel', 'overdue follow-up reminder', 'zebra'];
      for (const question of questions) expect((await ask({ question, pathname: '/workspace' })).status).toBe(200);
      const lines = logged.flatMap((spy) => spy.mock.calls.map((call) => JSON.stringify(call)));
      for (const question of questions) expect(lines.filter((line) => line.includes(question))).toEqual([]);
      const receipts = logged[0].mock.calls.map((call) => call[0] as { event?: string; outcome?: string; reason?: string }).filter((fields) => fields?.event === 'help-answer');
      expect(receipts.map((r) => r.reason)).toEqual(['NO_SIGNED_ARTICLE', 'REFUSED_BY_RULE', 'NO_SIGNED_ARTICLE', 'NO_GOOD_MATCH']);
      // The staging monitor's metric filters read `event`, `outcome` and `reason` at the top level of this line (infrastructure/terraform/help-model.tf).
      expect(receipts.map((r) => r.outcome)).toEqual(['curated', 'curated', 'curated', 'curated']);
    } finally {
      for (const spy of logged) spy.mockRestore();
    }
  });
});
