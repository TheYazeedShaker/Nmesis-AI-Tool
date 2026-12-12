# Error tracking and alerts

The Studio reports its own server problems (`lib/error-alerts.ts`). No third-party SDK is needed; Sentry is optional.

## What is reported

| Kind | When | Where it is caught |
| --- | --- | --- |
| `server-error` | An API route answers 500 or more: an unexpected error, or a known one such as "Image storage is not connected yet" (503). Answers under 500 are never reported. | `fail()` in `lib/studio-server.ts`, and the routes with their own catch (`/api/me`, `/api/auth/org`, `/api/auth/mfa`, `/api/auth/mfa/enrol`) |
| `request-error` | Next.js caught an error itself: a page that fails to render, a handler that throws past its catch, the proxy. | `onRequestError` in `instrumentation.ts` |
| `credit-settlement` | An action went through but its credits could not be written to the usage ledger after a retry. The hold stays reserved until it expires and the action is missing from the ledger. | `settleCredits()` in `lib/credits/charge.ts` |

## What each report does

1. **Logs one line at once**, starting `[studio-alert] <group>` and followed by JSON: kind, route (ids become `:id`), status, error name and message, company id, environment. The group id is the same every time the same problem repeats (same kind, route and error, whatever ids or numbers it mentions). In Vercel: the project's **Logs**, search `[studio-alert]` for all of them or `[studio-alert] <group>` for one.
2. **Emails Nmesis** at `NMESIS_ALERT_EMAIL` (comma-separated), through the same email API as the credit emails (`EMAIL_API_URL`, `EMAIL_API_KEY`, `EMAIL_FROM`): at most one email per group every 30 minutes, and at most 20 an hour, per server instance. The email says what happened, where, for which company, and how many times since the last email.
3. **Adds it to the bell in the Nmesis admin's top bar** (Production only): a row in the admin's `ops.alerts`, kind `studio_error` or `studio_credit`, level "bad", with the title, what it means, the error, the company id and the group. At most one row per group per hour across every server instance (the row's dedupe key is the group and the hour), and at most 30 an hour per instance. Preview shares the database and stays out of the bell. Needs section 8 of `docs/supabase-setup.sql`; until it is run the row is refused, a warning is logged and everything else still happens.
4. **Sends the event to Sentry** when `SENTRY_DSN` is set (at most 30 a minute per server instance), grouped there by the same group id, with the environment and the deployment's commit.

Messages are cleaned before they are logged, emailed or sent: email addresses, API keys, bearer tokens, links and long tokens are replaced. A report never throws and never holds up the answer: the line is logged straight away and the email and Sentry call run after the answer.

## Owner setup (per Vercel environment)

| Variable | Needed for | Notes |
| --- | --- | --- |
| `NMESIS_ALERT_EMAIL` | Alert emails | Who gets them, e.g. the ops inbox. Also used for the "provider account has no credit" alert. |
| `EMAIL_API_URL`, `EMAIL_API_KEY`, `EMAIL_FROM` | Any email | The same three as the credit emails. Without them every alert is only logged. |
| `SENTRY_DSN` | Sentry (optional) | The project's DSN from Sentry (project settings, Client Keys (DSN)). Server-only: do not add a `NEXT_PUBLIC_` copy. |

Redeploy after adding them. `npm run check:setup` says which are missing.

For the admin's bell: run section 8 of `docs/supabase-setup.sql` once in the main Supabase project's SQL editor (as the default `postgres` user). It adds the Studio's two kinds to the admin's list of alert kinds and lets the Studio's database role add those rows and nothing else: it cannot read, change or delete any alert. No variable is needed. When the admin next changes its own list of kinds, the list must keep `studio_error` and `studio_credit`.

## Why Sentry is optional

The log line and the email cover "tell us when it breaks". Sentry adds a history per problem across every server instance, a first-seen and last-seen per release, and its own alert rules (email or Slack). It needs a Sentry account and project (Sentry has a free plan; check its current limits). Browser errors (a page that crashes in the person's browser) are not reported yet; Sentry's browser SDK would be the next step for those.
