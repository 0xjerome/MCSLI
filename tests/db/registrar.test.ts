/**
 * REGISTRAR (Admissions & Finance): can review applications and payments,
 * cannot change roles, settings, cohort configuration or read the audit log.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { DEMO, asUser, createUser, expectDenied, requireUrl, resetDatabase, type TestUser } from './helpers';

let client: pg.Client;
let registrar: TestUser;
let admin: TestUser;
let student: TestUser;
let methodId: string;
let enrollmentId: string;
let paymentId: string;
let cohortId: string;
let applicationId: string;

const rows = async (user: TestUser | null, sql: string, params: unknown[] = []) => asUser(client, user, async (q) => (await q(sql, params)).rows);

beforeAll(async () => {
  client = new pg.Client({ connectionString: requireUrl() });
  await client.connect();
  await resetDatabase(client);
  registrar = await createUser(client, 'registrar@example.test', {}, 'REGISTRAR');
  admin = await createUser(client, 'reg.admin@example.test', {}, 'ADMIN');
  student = await createUser(client, 'reg.student@example.test', { nationality: 'ugandan' });
  methodId = (await client.query(`select id from public.payment_methods where method_type = 'mtn'`)).rows[0].id;
  enrollmentId = await asUser(client, student, async (q) => (await q(`select public.enroll_in_course($1, 'full', $2) as id`, [DEMO.course, DEMO.cohort])).rows[0].id as string);
  paymentId = await asUser(client, student, async (q) => (await q(`select public.submit_payment($1, 'registration', null, $2, 20000, 'Payer', 'REF-REG-R', current_date, null) as id`, [enrollmentId, methodId])).rows[0].id as string);
  cohortId = await asUser(client, admin, async (q) => (await q(
    `insert into public.cohorts (course_id, name, cohort_number, slug, delivery_mode, is_open, is_published)
     values ($1, '[TEST] Registrar cohort', 19, 'cohort-19', 'online', true, true) returning id`,
    [DEMO.course],
  )).rows[0].id as string);
  await asUser(client, admin, (q) => q(`select public.seed_default_cohort_questions($1)`, [cohortId]));
  applicationId = await asUser(client, null, async (q) => {
    await q(`select set_config('request.headers', $1, true)`, [JSON.stringify({ 'x-forwarded-for': '203.0.113.40' })]);
    return (await q(
      `select public.submit_cohort_application('cohort-19', '[TEST] Applicant', 'applicant.reg@example.test', '0701234567', 'online', $1::jsonb, true, null) as r`,
      [JSON.stringify({ age_group: '25 - 30 years', residence: 'Uganda, Kampala', nationality: 'Ugandan', heard_before: 'Yes', motivation: '[TEST] learn', plans: '[TEST] teach' })],
    )).rows[0].r.application_id as string;
  });
});

afterAll(async () => {
  await client?.end();
});

describe('registrar admissions and finance', () => {
  it('can read students, enrollments, payments and applications', async () => {
    expect(await rows(registrar, `select id from public.profiles where id = $1`, [student.id])).toHaveLength(1);
    expect(await rows(registrar, `select id from public.enrollments where id = $1`, [enrollmentId])).toHaveLength(1);
    expect(await rows(registrar, `select id from public.payments where id = $1`, [paymentId])).toHaveLength(1);
    expect(await rows(registrar, `select id from public.cohort_applications where id = $1`, [applicationId])).toHaveLength(1);
    expect(await rows(registrar, `select public.admin_dashboard_stats() as s`)).toHaveLength(1);
  });

  it('can confirm a payment and accept an application, and those actions are audited', async () => {
    await asUser(client, registrar, (q) => q(`select public.review_payment($1, 'confirmed', 'matched')`, [paymentId]));
    expect((await client.query(`select status from public.payments where id = $1`, [paymentId])).rows[0].status).toBe('confirmed');
    const accepted = await asUser(client, registrar, async (q) => (await q(`select public.review_cohort_application($1, 'accept', 'ok') as r`, [applicationId])).rows[0].r);
    expect(accepted.status).toBe('accepted');
    const audit = (await client.query(`select action, actor_role from public.audit_logs where actor_id = $1 order by created_at`, [registrar.id])).rows;
    expect(audit.map((r) => r.action)).toEqual(expect.arrayContaining(['payment.confirmed', 'cohort_application.accepted']));
    expect(audit.every((r) => r.actor_role === 'REGISTRAR')).toBe(true);
  });

  it('cannot change roles, settings, cohort configuration, import applications or read the audit log', async () => {
    expect(await expectDenied(rows(registrar, `select public.admin_set_user_role($1, 'TRAINER')`, [student.id]))).toMatch(/not authorised/);
    expect(await expectDenied(rows(registrar, `select public.create_staff_invitation('new.reg@example.test', 'New Registrar', 'REGISTRAR')`))).toMatch(/not authorised/);
    expect(await expectDenied(rows(registrar, `select public.set_platform_setting('registration_open', 'false'::jsonb)`))).toMatch(/not authorised/);
    expect(await asUser(client, registrar, async (q) => (await q(`update public.cohorts set name = 'Hacked' where id = $1`, [cohortId])).rowCount)).toBe(0);
    expect(await expectDenied(rows(registrar, `select public.set_cohort_applications_open($1, false)`, [cohortId]))).toMatch(/not authorised/);
    expect(await expectDenied(rows(registrar, `select public.import_cohort_applications($1, '[]'::jsonb, true)`, [cohortId]))).toMatch(/not authorised/);
    expect(await expectDenied(rows(registrar, `select public.issue_certificate($1)`, [enrollmentId]))).toMatch(/not authorised/);
    expect(await rows(registrar, `select id from public.audit_logs`)).toHaveLength(0);
    expect(await rows(registrar, `select key from public.platform_settings`)).toHaveLength(0);
  });

  it('an administrator can invite and assign the registrar role; a trainer cannot', async () => {
    const invite = await asUser(client, admin, async (q) => (await q(`select public.create_staff_invitation('invite.reg@example.test', 'Invite Registrar', 'REGISTRAR') as r`)).rows[0].r);
    expect(invite.role).toBe('REGISTRAR');
    await asUser(client, admin, (q) => q(`select public.admin_set_user_role($1, 'REGISTRAR')`, [student.id]));
    expect((await client.query(`select role from public.profiles where id = $1`, [student.id])).rows[0].role).toBe('REGISTRAR');
    await asUser(client, admin, (q) => q(`select public.admin_set_user_role($1, 'STUDENT')`, [student.id]));
    const trainer = await createUser(client, 'reg.trainer@example.test', {}, 'TRAINER');
    expect(await expectDenied(rows(trainer, `select public.create_staff_invitation('x.reg@example.test', 'X', 'REGISTRAR')`))).toMatch(/not authorised/);
    expect(await expectDenied(rows(trainer, `select public.admin_set_user_role($1, 'REGISTRAR')`, [student.id]))).toMatch(/not authorised/);
  });
});
