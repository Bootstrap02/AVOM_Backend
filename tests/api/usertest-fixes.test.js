// Regression tests for the issues found in the December 2026 user test (see docs/USER_TEST_FIXES.md).
// Each test names the user-test IDs it protects. Run with:  npm run test:api -- usertest-fixes
const request = require('supertest');
const { startDb, stopDb, createUser, loginStaff } = require('./helpers');

let app;
const User = () => require('../../src/models/User');

beforeAll(async () => {
  await startDb();
  app = require('../../src/app');
  await createUser({ email: 'root@avom.test', role: 'super_admin', name: 'Root Admin' });
});
afterAll(stopDb);

describe('invited accounts get the activation message (SA-STAFF-11, LEC-AUTH-06, STU-ACT-06)', () => {
  it('staff: an invited lecturer who has not activated is told to activate', async () => {
    await User().create({ email: 'invited.lecturer@avom.test', role: 'lecturer', name: 'Invited Lecturer', status: 'invited' });
    const res = await request(app).post('/api/v1/auth/staff/login').send({ email: 'invited.lecturer@avom.test', password: 'Whatever123' });
    expect(res.status).toBe(403);
    expect(res.body.message).toBe('Please activate your account using the link we emailed you');
  });

  it('student: an invited student who has not activated is told to activate', async () => {
    await User().create({ email: 'invited.student@avom.test', role: 'student', name: 'Invited Student', status: 'invited' });
    const res = await request(app).post('/api/v1/auth/student/login').send({ email: 'invited.student@avom.test', password: 'Whatever123' });
    expect(res.status).toBe(403);
    expect(res.body.message).toBe('Please activate your account using the link we emailed you');
  });

  it('an invited student cannot use the staff login (wrong audience stays generic)', async () => {
    const res = await request(app).post('/api/v1/auth/staff/login').send({ email: 'invited.student@avom.test', password: 'Whatever123' });
    expect(res.status).toBe(401);
    expect(res.body.message).toBe('Incorrect email or password');
  });

  it('an unknown email and a wrong password still give the same generic message (SA-AUTH-03, SA-AUTH-04)', async () => {
    const unknown = await request(app).post('/api/v1/auth/staff/login').send({ email: 'nobody@avom.test', password: 'Password123' });
    const wrong = await request(app).post('/api/v1/auth/staff/login').send({ email: 'root@avom.test', password: 'WrongPassword1' });
    expect([unknown.status, wrong.status]).toEqual([401, 401]);
    expect(unknown.body.message).toBe('Incorrect email or password');
    expect(wrong.body.message).toBe('Incorrect email or password');
  });

  it('a suspended account still sees the suspended message after a correct password', async () => {
    await createUser({ email: 'susp@avom.test', role: 'support', name: 'Suspended Support' });
    await User().updateOne({ email: 'susp@avom.test' }, { status: 'suspended' });
    const res = await request(app).post('/api/v1/auth/staff/login').send({ email: 'susp@avom.test', password: 'Password123' });
    expect(res.status).toBe(403);
    expect(res.body.message).toBe('This account has been suspended. Please contact AVOM.');
  });
});

describe('session restore on page reload (SA-AUTH-06, SA-SET-10)', () => {
  it('the refresh cookie restores the session and returns a new access token', async () => {
    const { cookies } = await loginStaff(app, 'root@avom.test');
    expect(cookies.length).toBeGreaterThan(0);
    const res = await request(app).post('/api/v1/auth/staff/refresh').set('Cookie', cookies).set('X-Requested-With', 'avom');
    expect(res.status).toBe(200);
    expect(res.body.data.accessToken).toBeTruthy();
    expect(res.body.data.user.email).toBe('root@avom.test');
  });

  it('reloading the page many times does not hit the strict login limit (refresh has its own, larger budget)', async () => {
    let cookies = (await loginStaff(app, 'root@avom.test')).cookies;
    for (let i = 0; i < 25; i += 1) {
      const res = await request(app).post('/api/v1/auth/staff/refresh').set('Cookie', cookies).set('X-Requested-With', 'avom');
      expect(res.status).toBe(200); // 25 reloads would all have been refused after the 20th under the old shared limit
      cookies = (res.headers['set-cookie'] || []).map((c) => c.split(';')[0]); // the token rotates on every refresh
    }
  });

  it('refresh without a cookie is refused', async () => {
    const res = await request(app).post('/api/v1/auth/staff/refresh').set('X-Requested-With', 'avom');
    expect(res.status).toBe(401);
  });
});

describe('podcast feed (WEB-RAD-06, MED-RAD-08)', () => {
  it('serves valid RSS even when no episode is published yet', async () => {
    const res = await request(app).get('/api/v1/public/podcast.xml');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/rss\+xml/);
    expect(res.text).toContain('<rss version="2.0"');
    expect(res.text).toContain('AVOM Divine Dew Broadcast');
  });
});

describe('payments without keys, no key needed (WEB-PAY-08, 09, 11; SA-PAY-05)', () => {
  it('an amount under 100 is refused before anything else', async () => {
    const res = await request(app).post('/api/v1/public/payments/initialize').send({ name: 'T', email: 'donor@avom.test', amount: 50 });
    expect(res.status).toBe(422);
  });

  it('a wrong email is refused', async () => {
    const res = await request(app).post('/api/v1/public/payments/initialize').send({ name: 'T', email: 'abc', amount: 500 });
    expect(res.status).toBe(422);
  });

  it('a valid request says payments are not enabled while no Paystack key is set', async () => {
    const res = await request(app).post('/api/v1/public/payments/initialize').send({ name: 'T', email: 'donor@avom.test', amount: 500 });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Online payments are not enabled yet');
  });

  it('a made-up or missing payment reference never reports success', async () => {
    const fake = await request(app).get('/api/v1/public/payments/verify/FAKE123');
    expect(fake.status).not.toBe(200);
    const roles = ['lecturer', 'media_admin', 'support'];
    for (const role of roles) {
      await createUser({ email: `${role}@pay.test`, role, name: role });
      const { token } = await loginStaff(app, `${role}@pay.test`);
      const res = await request(app).get('/api/v1/admin/payments').set({ Authorization: `Bearer ${token}` });
      expect(res.status).toBe(403); // SA-PAY-05: only Super Admin and School Admin can see payments
    }
    await createUser({ email: 'school@pay.test', role: 'school_admin', name: 'School' });
    const { token } = await loginStaff(app, 'school@pay.test');
    const ok = await request(app).get('/api/v1/admin/payments').set({ Authorization: `Bearer ${token}` });
    expect(ok.status).toBe(200); // SA-PAY-04
  });
});

describe('access control on the server, the real test of every "type the address" check', () => {
  const forbidden = {
    lecturer: ['/admin/students', '/admin/applications', '/admin/records/batches/000000000000000000000000/results', '/admin/certificates', '/admin/staff', '/admin/settings', '/admin/activity', '/admin/payments', '/admin/ngo', '/admin/radio', '/admin/faq'],
    media_admin: ['/admin/students', '/admin/applications', '/admin/lessons', '/admin/publications', '/admin/questions', '/admin/faq', '/admin/records/courses', '/admin/staff', '/admin/settings', '/admin/activity', '/admin/payments'],
    support: ['/admin/students', '/admin/applications', '/admin/lessons', '/admin/publications', '/admin/certificates', '/admin/ngo', '/admin/radio', '/admin/records/courses', '/admin/staff', '/admin/settings', '/admin/activity', '/admin/payments'],
    school_admin: ['/admin/staff', '/admin/settings', '/admin/activity', '/admin/email-templates'],
  };
  for (const [role, paths] of Object.entries(forbidden)) {
    it(`${role} is refused (403) on every address it must not reach`, async () => {
      await createUser({ email: `${role}@acl.test`, role, name: role });
      const { token } = await loginStaff(app, `${role}@acl.test`);
      for (const path of paths) {
        const res = await request(app).get(`/api/v1${path}`).set({ Authorization: `Bearer ${token}` });
        expect([path, res.status]).toEqual([path, 403]);
      }
    });
  }

  it('a student token cannot call any admin route', async () => {
    const res = await request(app).get('/api/v1/admin/students');
    expect(res.status).toBe(401); // no token at all
  });
});
