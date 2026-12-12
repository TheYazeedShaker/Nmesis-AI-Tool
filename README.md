# Nmesis Studio

The automotive creative studio, exported as a standard Next.js codebase for GitHub and Vercel. This is a **fresh studio**, with no generated images, uploaded references, saved jobs, user accounts, API keys, or campaign history.

## What is included

- Key visuals with OpenAI, Higgsfield and Google Nano Banana model selection.
- Configurator picker, the configurator's exact frame ("Use this view", docs/real-frames.md) and reference uploads.
- Reference import from any public image link (Pinterest, Behance or any page), reference matching, smart prompt planning and three reference priorities.
- Multiple-car lineup visuals, image comparison, reference reuse, refinements of the selected version, and area editing.
- Object selection, content-aware editing, extra refinement references, Topaz upscaling and external upscale imports.
- Film Studio, car replacement, storyboard creation, shot generation and browser-based film assembly.
- Private media library, soft delete/restore, per-company encrypted provider connections and company budget logic.
- Tests, database migrations, Vercel settings, and GitHub checks.

The existing design and generation logic are retained. Hosting-specific connections have changed: Supabase Auth with company accounts replaces Sites sign-in; Supabase Postgres replaces the managed D1 database; a private AWS S3 bucket replaces managed media storage. The library starts empty instead of displaying the old campaign examples. Each company's configurators come from the master list; they are external sites, not car image files included in this project.

**Uploading this source alone is not enough to generate images.** The services below must be configured. No deployment or new service account has been created for you. Provider model access, billing and availability depend on your accounts. The original hosted studio is unchanged.

## 1. Put the studio on GitHub

Extract the RAR. The folder containing this README, `package.json` and `app/` is the repository root. The repository is `TheYazeedShaker/Nmesis-AI-Tool`, which is **public**: follow the hygiene rules in `AGENTS.md` (no secrets, no real third-party names in source). Include hidden files such as `.env.example`, `.gitignore` and `.github/`; do not upload the RAR itself as the application.

The archive contains no Git credentials or `.git` history. If using Git locally:

```sh
git init -b main
git add .
git commit -m "Import Nmesis Studio"
git remote add origin YOUR_GITHUB_REPOSITORY_URL
git push -u origin main
git switch -c development
git push -u origin development
```

Future development belongs on **`development`** (and the `moaz-playground` sandbox). Keep `main` as the Vercel Production branch. Every other branch gets a Vercel Preview deployment. Preview shares the main Supabase project with Production; its S3 bucket, keys and provider budgets are its own. Promote `development` to `main` only through a reviewed pull request.

## 2. Set up the three hosting connections

### Sign-in and company accounts: Supabase Auth

The Studio is sold to client companies and used by Nmesis staff. Who belongs to which company, their role (owner, creator, viewer), which cars each company may use and what its plan includes all live in the company's Supabase project, schema `accounts`, which the Nmesis admin writes and the Studio only reads. People are invited from the admin; the invitation lands on the Studio's address.

- Sign-in is Supabase Auth: email and password, or a link by email. The session lives in httpOnly cookies and every API route verifies it with Supabase. Google sign-in is built but off (`STUDIO_GOOGLE_SIGNIN`).
- Invitation and recovery links always stop at **Choose your password** (at least 10 characters, not the email address, the same twice), with "Skip, I'll use email links".
- Set `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` and `SUPABASE_SECRET_KEY` (all server-only), and `CONFIGURATOR_ORIGIN` (the origin the catalogue's configurator paths are joined to).
- Run section 5 of `docs/supabase-setup.sql` (read-only views and grants for `studio_app`) after the admin's accounts migrations, then `npm run db:migrate`.
- **Nmesis staff** (members of `accounts.staff`) sign in to the Studio with the same email and password as the admin, with no invitation, and then enter the six-digit code from the authenticator app they use for the admin (Supabase MFA, AAL2; checked on the server for every request). They land in Nmesis's own workspace as owner; the company switcher lists **Nmesis** and **Clients**, and a client opens read-only with a "Viewing as" banner, logged. Client people sign in with a password only. The admin can link straight to a company's workspace with `https://<studio address>/?org=<company id>` (checked on the server: staff open it read-only, members only their own company).

#### Where sign-in links return to: `STUDIO_PUBLIC_ORIGIN` and the redirect allow list

Magic links, recovery links and Google come back to one stable Studio address, never to the per-deployment address a page was opened on (Supabase refuses any address that is not on its allow list and falls back to its Site URL, which is the admin). The address is, in order:

1. `STUDIO_PUBLIC_ORIGIN`, when set (https, no path, e.g. `https://studio.example.com`). Set it in each Vercel environment to that environment's Studio address.
2. On Vercel Production, `https://` + `VERCEL_PROJECT_PRODUCTION_URL`; on a Preview, `https://` + `VERCEL_BRANCH_URL` (the branch's stable address). Both are Vercel's own system variables.
3. Locally, the address of the request (e.g. `http://localhost:3000`).

In Supabase (Authentication → URL Configuration → Redirect URLs), each Studio needs:

- the bare address, e.g. `https://studio.example.com` (the admin's invitations use it);
- the address followed by `/**`, e.g. `https://studio.example.com/**`;
- for Preview deployments, one wildcard for all of them: `https://<project>-*-<team>.vercel.app/**`;
- locally, `http://localhost:3000/**`.

Vercel Deployment Protection blocks invited people on Preview deployments unless they are members of the Vercel team (they see Vercel's sign-in instead of the Studio). Production is not protected. Test invitations on Preview with team members, or use a protection bypass for that deployment.

#### `KEY_ENCRYPTION_SECRET`

Exactly 64 hex characters (32 bytes): generate it with `openssl rand -hex 32`. Keep it private and never change it once provider keys are saved (they could no longer be opened). A wrong value turns secure key storage off: saving or using a key answers "Secure key storage is misconfigured.", and the server logs one line naming the variable and the rule (never the value). `npm run check:setup` checks it too.

### Database: Supabase Postgres

The studio keeps its job records in its own schema, `studio`, inside a Supabase Postgres project, reached with its own login role `studio_app` that can touch nothing else. Production and Preview both use the main project, so the setup SQL and the migrations run once.

Each environment sees only its own client work. Every row of it (films, swaps, storyboards, image jobs, upscales) carries an `environment` (`production`, `preview` or `development`), taken from Vercel's `VERCEL_ENV` (`development` under `next dev`). The database layer sends it with every statement and row level security filters on it (migration `0004_environment.sql`). A production server without `VERCEL_ENV` refuses to start a query rather than guess, so keep Vercel's **Automatically expose System Environment Variables** on. Credit holds and the staff-access log are shared and record their environment, because both environments spend the one company balance. Saved provider keys and media are in each environment's own S3 bucket, encrypted with each environment's own `KEY_ENCRYPTION_SECRET`.

In each project, once:

1. Open the SQL editor and run [`docs/supabase-setup.sql`](docs/supabase-setup.sql) after replacing its password placeholder with a new random password (a different one per project). It creates the `studio_app` role and the `studio` schema owned by it.
2. Keep `studio` out of the Data API's exposed schemas.
3. From **Connect**, copy two connection strings and replace the user with `studio_app` (the pooler expects `studio_app.<project ref>`) and the password with the one you chose:
   - `DATABASE_URL`: the **transaction pooler** (port `6543`), used by the running studio.
   - `DATABASE_URL_DIRECT`: the **session pooler** or direct connection (port `5432`), used only by migrations.

From the repository folder, with Node.js 24 installed:

```sh
npm ci
cp .env.example .env.local
# Fill .env.local with your own service settings, then:
npm run db:migrate
npm run check:setup
```

`db:migrate` applies `supabase/migrations/*.sql` as `studio_app`: the tables, row level security (on, with no policies, so only the studio role reads or writes them) and revoked privileges for every other role. It seeds no content, can be rerun safely, and stops if a previously applied migration has changed. `check:setup` connects with `DATABASE_URL` and confirms the schema, the search path, that migrations are current and that the role cannot read schema `public`. Never point Preview deployments at the production project.

### Media storage: private AWS S3

Create one private S3 bucket per environment in `eu-central-1` and an IAM user that can reach only that bucket; [`docs/s3-setup.md`](docs/s3-setup.md) has the exact bucket settings, lifecycle rule, CORS and IAM policy. Set:

- `S3_REGION` (for example `eu-central-1`) and `S3_BUCKET`.
- `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY` of that IAM user.
- Leave `S3_ENDPOINT` unset for AWS. It exists only for a local S3-compatible stand-in during development.

Keep Block Public Access on. Copy the CORS rules in `docs/s3-cors.example.json` into the bucket's CORS configuration, replacing the domain; add your stable testing/preview domain explicitly. The lifecycle rule deletes objects under `staging/` after one day (temporary uploads); never apply it to `orgs/`, which holds saved media and encrypted connections. Every stored object lives under `orgs/<organization>/users/<user>/…`.
Large images and videos upload directly to this private bucket with short-lived signed permissions. The studio authenticates the final request, checks the uploaded size and parses the original form before generation. Image/video downloads use short-lived signed redirects; CORS must allow GET/HEAD for comparison, editing and browser film assembly. [Vercel limits function request/response payloads to 4.5 MB](https://vercel.com/docs/functions/limitations), which is why regular multipart proxy uploads are unsuitable here.

## 3. Import into Vercel

In Vercel, choose **Add New → Project → your GitHub repository**:

- Framework: **Next.js**.
- Root Directory: the folder containing `package.json` (leave the root default if you uploaded its contents).
- Node.js: **24.x**.
- Install: `npm ci`.
- Build: `npm run build`.
- Production branch: **main**.

Use Vercel Pro for this commercial studio and the longer image-generation requests. This code sets 300-second generation route limits. Enable Fluid compute if required by your project settings; availability and platform limits depend on your plan. Add all values from `.env.local` to Vercel's **Production environment variables**, not to GitHub. Add your final HTTPS domain to Supabase Auth's redirect URLs and to the S3 CORS origins, and set `CONFIGURATOR_ORIGIN` (server-only, see `.env.example`). If you configure variables after the first deployment, redeploy.

For Preview/testing, use the main Supabase project (shared with Production) with a separate S3 bucket and IAM user, separate provider keys with their own billing limits, separate secrets, and a stable preview domain with matching Auth/CORS configuration. Do not reuse production keys merely to make previews run.

## 4. Provider accounts and credits

Nmesis pays the AI providers with its own accounts: set `OPENAI_API_KEY`, `GOOGLE_AI_API_KEY`, `HIGGSFIELD_API_KEY` and `TOPAZ_API_KEY` as server-only Vercel variables (Production and Preview separately, each with its own billing limit at the provider). Companies spend credits: their plan's monthly allowance (`studio.credits_monthly`, reset on the subscription's billing day) and then packs, which expire on their own date. An action costs `ceil(provider cost ÷ credit_basis)` credits; `credit_basis` and per-action costs (`studio_cost.<action>`) come from the admin's price book, with the Studio's own table as the default. Every paid action shows its cost before it starts, reserves its credits atomically, and settles into the admin's usage ledger (`accounts.record_usage`, setup SQL section 6) or releases them if the provider fails. Company owners see their Usage page; at 80% and 100% they get one email each per period (`EMAIL_API_URL`, `EMAIL_API_KEY`, `EMAIL_FROM`).

A company whose plan includes its own keys (`studio.own_keys`, Enterprise) may connect its own OpenAI, Google, Higgsfield or Topaz key; actions on it cost the same credits and count against the same monthly allowance as on Nmesis's keys (the ledger records no provider cost for Nmesis and marks them `own_key` in its details). Without the feature, the Connections panels show "Nmesis provides the AI for your plan" and no key fields; a key saved earlier is kept but not used. A client with no active subscription has no Studio ("Your Studio isn't part of your plan yet. Ask Nmesis."); Nmesis's own workspace is exempt.

Nmesis staff open a client's workspace only while that client's owner allows support access (Company settings, 7 days, renewable); it is read-only and every opening is listed for the owner.

Select one of your company's configurators and turn the car; Generate takes the configurator's exact view itself (fetched server to server; docs/real-frames.md). Add one reference (drop, browse, paste it anywhere on the screen, or paste a link to any image or page, such as a Pinterest pin or a Behance project), choose 1K, 2K, 4K or 8K, and generate. An iframe may be blocked by the configurator owner's embedding policy. A link must lead to a publicly retrievable image; a local upload remains available if it does not.

## Develop and verify

```sh
npm run dev
npm run lint
npm test
npm run typecheck
npm run build
npm start
```

The repository includes provider-request, refinement, selection, budget, storage adapter and direct-upload tests. They use synthetic fixtures and mocked paid endpoints. They do not charge your provider accounts. See `docs/VERIFICATION.md` for what was verified during export and what still requires your configured deployment.

## Source layout and recovery copy

- `app/`: pages and authenticated API routes.
- `components/`: studio controls, frame viewer, selection and reference UI.
- `lib/`: generation prompts, providers, media processing and workflow logic.
- `lib/portable/`: Vercel database, storage and upload connections.
- `lib/auth/`, `lib/accounts/`, `lib/studio-context.ts`: sign-in, company accounts, plans and the per-request context.
- `drizzle/`: database schema migrations.
- `scripts/`: setup validation and schema migration.
- `tests/`: automated regression coverage.
- `archive/` (not in Git): the historical pre-Vercel source, kept only on the owner's machine because it contains third-party names. Keep it for source recovery only.

No previous user data is migrated. The archive intentionally excludes generated images, uploaded references, private storage records, database rows, API keys, dependencies, builds and Git credentials.
