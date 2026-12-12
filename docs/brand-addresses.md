# Brand addresses

Each client team has its own Studio address:

```
https://<studio address>/brands/<market>/<brand>
```

For example `/brands/global/demo` for a brand's global team and `/brands/uae/demo` for one market's team. The address opens Home, worked as that brand. The rest of the Studio (the tools, Projects, Settings) keeps its usual paths; the address is where a client team starts and what they bookmark.

## How an address finds its workspace

- **The brand** is a brand of the master list (`accounts.organisation_brands`, read through `accounts.studio_brands`). `global` is the brand's own id; any other market is the brand id with the market after a hyphen (`demo-uae`), the form the master list already uses for a market's own brand. No new table: the admin adds the brand to its company as today.
- **The company** is whichever company owns that brand and the person may open, checked on the server with the same rule as the company switcher and the `/?org=` link (`openCompany`): an active member, or staff while the client grants support access. The choice is kept in the same cookies as the switcher.
- Slugs are lower case letters, digits and hyphens (up to 40); any other case is sent to the lower-case address.

Code: `lib/brand-address.ts` (the mapping), `app/brands/[market]/[brand]/page.tsx` (Home at the address), `app/brands/[market]/[brand]/open/route.ts` (opens the brand's company, then back to the address). Tests: `tests/brand-address.test.mjs`.

## What a person sees

| Who | Opening `/brands/<market>/<brand>` |
| --- | --- |
| Signed out | Sign in, then back to the address. |
| A member of the company that owns the brand | Home, as that brand (switched to it first if they were elsewhere). |
| Anyone else | Their own workspace, with "That company link isn't open to you". A client never learns whether the brand exists. |
| Staff without the six-digit code | The code, then back to the address. |
| Staff, client without support access | Their workspace, with "Support access not granted". |
| Staff, no company has that brand | Their workspace, with "No company in the Studio has that brand yet". |

Choosing another company in the switcher while on a brand address goes Home (`/`), since reloading the address would open that brand again.

## Owner steps for a new client address

1. In the admin: the client's company, the brand (its id is the address's brand, plus `-<market>` for a market team), the brand's cars, and the people invited to the company.
2. Send the team `https://<studio address>/brands/<market>/<brand>`.

## Owner steps for the Studio's own domain

Hosted settings belong to the owner (CLAUDE.md); the exact values (the address, the DNS target) are given to the owner outside the repository, since it is public.

1. Vercel: add the domain to the project (Production).
2. DNS: a CNAME record for the subdomain to the target Vercel shows for it.
3. Supabase Auth: add `https://<studio address>` and `https://<studio address>/**` to the redirect URLs. Keep the Site URL as it is.
4. Vercel: set `STUDIO_PUBLIC_ORIGIN=https://<studio address>` for Production, then redeploy, so sign-in emails come back to the new address (`lib/auth/origin.ts`).
5. Sessions are per address: people signed in on the old address sign in once more on the new one.
