// Rate limit check (STU-APP-15, WEB-CON-08). Kept in its own file so it gets a fresh limiter: one limiter instance
// (publicFormLimiter, 20 per hour per address) is shared by the application form, the contact form and
// payment start, so these requests would otherwise be counted together with other tests.
const request = require('supertest');
const { startDb, stopDb } = require('./helpers');

let app;
beforeAll(async () => { await startDb(); app = require('../../src/app'); });
afterAll(stopDb);

describe('public form rate limit (STU-APP-15, WEB-CON-08)', () => {
  it('the 21st application from one address within an hour is refused with 429', async () => {
    const body = { fullName: 'A', email: 'not-an-email' }; // invalid on purpose: the limiter counts every request, valid or not
    const statuses = [];
    for (let i = 0; i < 22; i += 1) {
      statuses.push((await request(app).post('/api/v1/public/applications').send(body)).status);
    }
    expect(statuses.slice(0, 20).every((s) => s === 422)).toBe(true);
    expect(statuses[20]).toBe(429);
    expect(statuses[21]).toBe(429);
  });

  it('the refusal carries the documented message', async () => {
    const res = await request(app).post('/api/v1/public/applications').send({});
    expect(res.status).toBe(429);
    expect(res.body.message).toBe('Too many submissions. Please try again later.');
  });
});

