# Nature Fit Meal Plan Management System

Nature Fit Restaurant in Al Safa, Dubai uses this system for the public website, meal-plan inquiries, and the staff and customer tools that follow a subscription after Nature Fit confirms it in person.

Payments stay manual. The site does not charge a card, renew a plan by itself, or activate a subscription by itself. There is no Pay Now button and no paid chatbot or map service.

## The eight phases

1. Public website, contact form, and meal-plan inquiry.
2. Inquiry email to the restaurant and the customer thank-you.
3. Local customer accounts and manual subscriptions.
4. Vacation pause and resume, delivery addresses, Dubai deadlines, and persistent rate limits.
5. Weekly menus, dish records, and allergy requests that stay pending until staff review them.
6. Kitchen preparation and delivery confirmation. Only a confirmed delivery deducts meals, and it deducts them once.
7. Renewal requests, reminders, and queued next plans. Staff record the price and payment, then activate the next plan explicitly.
8. Read-only customer assistant. It answers from the signed-in account with local rules. It does not call a paid AI service.

## Technology

- Frontend: static HTML, CSS, and JavaScript. Hosted on Vercel. `frontend/vercel.json` sends `/api` to the Render service.
- Backend: Node.js and Express. Hosted on Render’s free plan.
- Database: MySQL. Production uses Clever Cloud. Local development uses MySQL on this computer only.
- Email: Resend when `RESEND_API_KEY` is set. Local development can save messages to `backend/tmp` instead of sending them.
- Sessions: separate HttpOnly cookies for staff (`nf_staff`) and customers (`nf_customer`).

## Local installation

Requirements: Node.js 18 or newer, and a local MySQL database named `naturefit_portal_dev` on `127.0.0.1`.

```bash
cd backend
npm install
copy .env.example .env.development
```

Fill `.env.development` with the local database and local passwords. Set `NATUREFIT_LOCAL=1`, `NODE_ENV=development`, and `ENABLE_CUSTOMER_PORTAL=true`. Do not copy production credentials into this file.

Apply the schema, then start the preview:

```bash
node scripts/setup-local-db.js
npm run local
```

Open http://127.0.0.1:5000/ for the site, http://127.0.0.1:5000/portal.html for customers, and http://127.0.0.1:5000/admin.html for staff.

`npm run local` loads only `.env.development`. It refuses `NODE_ENV=production`, a Clever Cloud host, any database host other than localhost, and any database name other than `naturefit_portal_dev`.

## Environment variables

See `backend/.env.example`. Use placeholders there. Real values belong in Render, or in the gitignored `.env.development` file.

| Name | Purpose |
| --- | --- |
| `NODE_ENV` | `development` locally, `production` on Render |
| `CLIENT_ORIGIN` | Allowed browser origins. Required in production |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | MySQL connection |
| `SESSION_SECRET` | At least 24 characters |
| `ADMIN_PASSWORD` | Staff password, at least 10 characters |
| `ENABLE_CUSTOMER_PORTAL` | Turns customer sign-in on or off. It does not create tables |
| `RESEND_API_KEY` | Optional email sending |
| `PUBLIC_SITE_URL` | Link used in customer setup email |
| `NATUREFIT_LOCAL` | Must be `1` for local scripts and must be absent in production |
| `LOCAL_CUSTOMER_PASSWORD` | Local end-to-end scripts only. Do not set this on Render |
| `STAGING_DB_*` | Optional local target for the explicit portal migration script |

Production startup refuses the local switch, an empty `CLIENT_ORIGIN`, and known local or placeholder secrets.

## Database migration order

Server startup creates only the original contact, customer, profile, and inquiry tables. It does not create portal, subscription, menu, kitchen, or renewal tables.

Run these against the intended local database, in order:

1. `node scripts/setup-local-db.js` applies the base tables, portal, subscriptions, staff sessions, phase 4, menus, phase 6, and phase 7.
2. Individual scripts, when you need one step: `migrate-customer-portal.js`, `migrate-subscriptions.js`, `migrate-phase4.js`, `migrate-menus.js`, `migrate-phase6.js`, and `migrate-phase7.js`.

`migrate-customer-portal.js` also requires `--confirm-staging`. It ignores production `DB_*` values, refuses Clever Cloud, and accepts only localhost.

Check every migration on a throwaway server:

```bash
node scripts/check-fresh-migrations.js
```

That script starts MySQL on `127.0.0.1:3308`, applies the schema, checks the one-open subscription rule and the separate queued-renewal slot, then deletes the temporary server. It does not open the working database on port 3307.

## Testing

From `backend`:

```bash
npm test
```

End-to-end scripts call http://127.0.0.1:5000 and read passwords from `.env.development`. They refuse production.

```bash
node scripts/local-e2e.js
node scripts/menu-e2e.js
node scripts/kitchen-e2e.js
node scripts/renewal-e2e.js
node scripts/assistant-e2e.js
```

Automated tests generate their own staff and customer passwords in memory. Those passwords are not the production password.

## Staging deployment

The live site is `main` on GitHub, deployed separately from this development branch.

- Frontend: Vercel project rooted at `frontend`. Production domain `https://naturefit.site`. API calls are rewritten to `https://naturefit-me.onrender.com`.
- Backend: Render free web service `nature-fit-api`, root `backend`, start command `npm start`. The free service can sleep, so reminders are sent when staff open the dashboard and press the button. There is no paid scheduler.
- Database: Clever Cloud MySQL. Its host, user, and password stay in the Render dashboard.

Do not point `NATUREFIT_LOCAL` or `LOCAL_CUSTOMER_PASSWORD` at Render. Do not run a migration against Clever Cloud until there is a separate approved staging database. The migration scripts refuse that host.

Before a production release, set `ENABLE_CUSTOMER_PORTAL` only after the portal tables exist, and keep `ADMIN_PASSWORD` and `SESSION_SECRET` unique to production.

## Security precautions

- Staff and customers use different cookies. A customer session cannot call staff payment or activation routes.
- Customers can read and change only the account in their session.
- Mutating requests must use `Content-Type: application/json`, so a cross-site form cannot submit them.
- Login and write routes use persistent rate limits.
- SQL uses bound parameters.
- Customer pages insert assistant and portal text as text, not HTML.
- `npm start` opens a hosted database only when `NODE_ENV` is `production`. Use `npm run local` on this computer.
- An allergy-related meal request stays blocked until staff review it. Common allergen words, including fish, milk, wheat, shrimp, mustard, and celiac, count. A published dish whose allergen label matches the customer's recorded allergies also stays blocked until staff send `confirmAllergenReview`.
- Saving a new customer password signs out older customer sessions.
- The assistant cannot activate a plan, change an address, deduct a meal, or confirm a payment.

## Known limitations

- Nature Fit agrees the price and records the payment manually.
- A queued renewal does not start until staff activate it, the current plan is finished, the queued plan is paid, and the delivery dates do not overlap.
- Reminder email is sent once per reminder type and only when staff press the button.
- The assistant answers one question at a time from recorded data. It does not give medical advice or guarantee that a dish is safe.
- Nutrition is shown only when a figure was already recorded.
- The public homepage menu is separate from the subscriber weekly menu.
