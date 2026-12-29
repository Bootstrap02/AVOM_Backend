#!/usr/bin/env node
/**
 * Live checks for the open items of the December 2026 user test. Needs Node 18+. No packages.
 *
 *   node scripts/usertest-live-check.js --site https://avom-beige.vercel.app --admin https://avom-admin.vercel.app \
 *        --api https://avom-backend.onrender.com --email superadmin@example.com --password '...'
 *
 * 1. Session restore through the Vercel address (SA-AUTH-06, SA-SET-10): login, then refresh with the cookie.
 * 2. Rate limit (STU-APP-15): 25 requests to the application form; expect 429 after the 20th.
 * 3. Podcast feed (WEB-RAD-06). 4. Access control for the Super Admin token is not repeated here (see tests/api).
 * Exit code 1 when any check fails.
 */
const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, all) => (v.startsWith('--') ? [...a, [v.slice(2), all[i + 1]]] : a), []));
const need = ['admin', 'api'];
if (need.some((k) => !args[k])) { console.error('Usage: --admin <admin url> --api <api url> [--site <site url>] [--email --password]'); process.exit(2); }

let failed = 0;
const report = (ok, name, detail = '') => { if (!ok) failed += 1; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`); };
const cookieHeader = (res) => (res.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ');

async function sessionRestore(base, label) {
  if (!args.email || !args.password) { console.log(`SKIP  session restore ${label} (no --email/--password)`); return; }
  const login = await fetch(`${base}/api/v1/auth/staff/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: args.email, password: args.password }) });
  const cookie = cookieHeader(login);
  report(login.status === 200, `login through ${label}`, `status ${login.status}`);
  report(Boolean(cookie), `refresh cookie is issued through ${label}`, cookie ? 'cookie present' : 'no Set-Cookie header: the cookie is being dropped or the address is wrong');
  const refresh = await fetch(`${base}/api/v1/auth/staff/refresh`, { method: 'POST', headers: { Cookie: cookie, 'X-Requested-With': 'avom' } });
  report(refresh.status === 200, `session restore (page reload) through ${label}`, `status ${refresh.status}${refresh.status === 429 ? ': rate limit' : ''}`);
}

(async () => {
  // The admin site address must forward /api to the backend, otherwise a reload loses the session.
  await sessionRestore(args.admin.replace(/\/$/, ''), 'the admin address');
  if (args.site) await sessionRestore(args.site.replace(/\/$/, ''), 'the website address');

  const api = args.api.replace(/\/$/, '');
  const codes = [];
  for (let i = 0; i < 25; i += 1) {
    const r = await fetch(`${api}/api/v1/public/applications`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fullName: 'A' }) });
    codes.push(r.status);
  }
  const firstBlocked = codes.indexOf(429) + 1;
  console.log('      status codes:', codes.join(' '));
  report(firstBlocked === 21, 'rate limit refuses the 21st request', firstBlocked ? `first 429 at request ${firstBlocked}` : 'never refused: check TRUST_PROXY_HOPS and whether the service restarted');

  const feed = await fetch(`${api}/api/v1/public/podcast.xml`);
  const text = await feed.text();
  report(feed.status === 200 && text.includes('<rss'), 'podcast feed returns RSS', `status ${feed.status}`);

  console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
