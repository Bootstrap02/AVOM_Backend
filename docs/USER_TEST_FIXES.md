# AVOM user test fixes: what changed and how to test it

Status: every change below was made by reading the code. Nothing could be run where the changes were written
(no network, no packages), so **none of the tests have been run yet**. Run them first (section 3).

## 1. What was changed

| # | Problem (user test IDs) | Files changed | Fix |
|---|---|---|---|
| 1 | Blank screen on Results and Records (SA-OV-06, SCH-REC-01..04, LEC-RES-02..05) | Admin `src/hooks/useFetch.js`, `src/pages/Records.jsx`, `src/pages/CourseResults.jsx`. Frontend `src/hooks/useFetch.js` (same bug, same fix) | The hook now reports `loading` in the same render in which the url appears, and never mixes one request's data with another. The two pages also read `results.data?.rows` safely. |
| 2 | Any page error blanks the whole app | Admin and Frontend: new `src/components/ErrorBoundary.jsx`, `src/main.jsx` | Errors show a message with "Try again" and "Reload the page". The error clears when the user goes to another page. |
| 3 | "Please activate your account" never shown (SA-STAFF-11, LEC-AUTH-06, STU-ACT-06) | Backend `src/services/auth.service.js` | An invited account now gets the activation message (403) before the password check. Wrong audience (a student on the staff login), unknown email and wrong password still give the generic message. |
| 4 | Logged out on every reload (SA-AUTH-06, SA-SET-10, LEC-RES-06/07) | Admin `vercel.json`, Frontend `vercel.json` | Added the `/api/(.*)` forwarding rule to `https://avom-backend.onrender.com`, ahead of the page rule. Needs the deploy steps in section 4. |
| 5 | Session restore shared the strict login limit (20 per 15 minutes) | Backend `src/middlewares/rate-limiters.js`, `src/routes/auth.routes.js` | New `refreshLimiter` (300 per 15 minutes) for `/auth/:audience/refresh`. Login keeps the 20 limit. |
| 6 | Tests for all of the above | Backend `tests/api/usertest-fixes.test.js`, `tests/api/ratelimit.test.js`, `scripts/usertest-live-check.js`. Admin and Frontend: `src/hooks/useFetch.test.jsx`, vitest added to `package.json` and `vite.config.js` | See section 2. |

Not changed on purpose: the rate limit on the application form (the code is correct; see the live check), the
podcast feed (the route is correct), and everything that needs keys.

## 2. Tests and the user-test IDs they protect

Backend (`tests/api/usertest-fixes.test.js`, jest and supertest, in-memory database):

- Invited lecturer and invited student get the activation message; a student on the staff login, an unknown email and a wrong password get "Incorrect email or password"; a suspended account still sees the suspended message. (SA-STAFF-11, LEC-AUTH-06, STU-ACT-06, SA-AUTH-03/04)
- The refresh cookie restores the session; 25 reloads in a row all succeed; no cookie gives 401. (SA-AUTH-06, SA-SET-10)
- Podcast feed is valid RSS even with no episodes. (WEB-RAD-06)
- Payments with no keys: amount under 100 and a bad email give 422; a valid request says "Online payments are not enabled yet"; a made-up reference never succeeds; Lecturer, Media Admin and Support get 403 on Payments, School Admin gets 200. (WEB-PAY-08/09/10/11, SA-PAY-04/05)
- Access control on the server: for Lecturer, Media Admin, Support and School Admin, every address that must be refused returns 403. This is the real test behind every "type the address in the browser" check. (SA-SEC-01..03, SCH-NEG-01/02, LEC-RES-06/07, MED-NEG-01..05, SUP-NEG-01..05, SA-LOG-04)

Backend (`tests/api/ratelimit.test.js`, separate so it has a fresh limiter): the 21st application from one address is refused with 429 and "Too many submissions. Please try again later." (STU-APP-15)

Front ends (`src/hooks/useFetch.test.jsx`, vitest): no render ever shows "not loading, no data, no error" while a url is set (the blank-screen state); a changed url shows loading with no stale rows; clearing the url empties it; errors are reported; reload keeps rows on screen. (SA-OV-06, SCH-REC, LEC-RES)

Live (`scripts/usertest-live-check.js`, runs against the deployed sites): session restore through the admin and website addresses, the 25-request rate-limit check, and the podcast feed.

## 3. How to run them

```
# Backend (first time: npm install)
cd AVOM_Backend && npm run test:api -- usertest-fixes ratelimit

# Admin site and user website (first time: npm install, which adds vitest, jsdom, testing-library)
cd AVOM_Admin && npm test
cd AVOM_Frontend && npm test

# Everything in the backend, including the older tests
cd AVOM_Backend && npm test

# Live check, after deploying (section 4)
node scripts/usertest-live-check.js --admin https://avom-admin.vercel.app --site https://avom-beige.vercel.app \
  --api https://avom-backend.onrender.com --email <super admin email> --password '<password>'
```

If a new test fails, read its name: each one states which user-test ID it protects. A test written here may itself
contain a mistake because it could not be run; report the exact message and the line.

## 4. Deploy steps (needed for fix 4)

1. Push the three projects. Vercel redeploys the admin site and the website.
2. In both Vercel projects, **delete** the environment variable `VITE_API_URL` (or set it to `/api/v1`) and redeploy,
   because the value is baked in at build time.
3. On Render set: `COOKIE_SECURE=true`, `COOKIE_SAMESITE=lax`, no `COOKIE_DOMAIN`, `TRUST_PROXY_HOPS=2`. Restart.
4. Run the live check. In the browser, sign in to the admin site, reload, and confirm you stay signed in.
5. Then repeat the "type the address" tests, because until now they could pass by accident.

## 5. What remains

Waiting for keys or setup (17 rows, not faults):

- Paystack (11 rows): SA-PAY-02, 03; WEB-PAY-03 to 07, 12 to 15. Set `PAYSTACK_SECRET_KEY`, `PAYSTACK_PUBLIC_KEY`, `PAYSTACK_WEBHOOK_SECRET` and register the webhook address `/api/v1/payments/webhook`.
- WhatsApp (4 rows): SUP-WA-01 to 04. Set `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN` and register `/api/v1/whatsapp/webhook` in Meta.
- Live stream (1 row): WEB-RAD-05. No key; enter a stream address in Settings once AVOM has a stream.
- Contact inbox (1 row): WEB-CON-03. No key; make sure the contact mailbox exists and can be opened.

Fixed in code, waiting for deploy and a live check (4 rows): SA-AUTH-06, SA-SET-10, LEC-RES-06, LEC-RES-07.

Code looks correct, needs a live run to find the cause (2 rows): STU-APP-15 (41 applications accepted; use the live check and the Render logs) and WEB-RAD-06 (podcast feed).

Tests to run by hand (3 rows): SA-AUTH-14 (21 wrong passwords), STU-QUZ-09 (look at the quiz response in DevTools: no correct answer is sent), SUP-QST-14 (needs the email service switched off).

Seven payment rows no longer wait for keys and are covered by the backend tests: SA-PAY-04, SA-PAY-05, WEB-PAY-02, 08, 09, 10, 11.
(WEB-PAY-02 is a screen check; run it by eye.)
