# Christmas Cards

Keep the Christmas card list, track who got a card by hand and who needs one mailed, and print 5x7 envelopes in rounds.

Built with SvelteKit, shadcn-svelte, Drizzle and Cloudflare Workers + D1. Sign-in is handled by Cloudflare Access, so only the emails you allow can open the app.

## Local development

```sh
pnpm install
pnpm db:migrate:local   # creates the local D1 database in .wrangler/
pnpm dev
```

In `pnpm dev` you're signed in as `dev@localhost`; Cloudflare Access isn't checked. Workers AI only runs on Cloudflare, so to try "Address from a photo" locally run `pnpm exec wrangler login` once and use `pnpm dev:ai` instead.

Other useful commands:

| Command                     | What it does                                                                  |
| --------------------------- | ----------------------------------------------------------------------------- |
| `pnpm test`                 | Unit tests                                                                    |
| `pnpm check`                | Type check                                                                    |
| `pnpm lint` / `pnpm format` | Prettier + ESLint                                                             |
| `pnpm db:generate`          | Create a migration in `drizzle/` after changing `src/lib/server/db/schema.ts` |

## First deploy

1. **Create the database**

   ```sh
   pnpm exec wrangler login
   pnpm exec wrangler d1 create christmas-cards
   ```

   Copy the `database_id` it prints into `wrangler.jsonc`.

2. **Create the tables and deploy**

   ```sh
   pnpm run deploy   # builds, applies migrations to the remote database, deploys
   ```

   The app will answer "Sign-in is not set up yet" until step 3 is done. That's deliberate: it refuses to show anything until it can check who's asking.

3. **Turn on Cloudflare Access** (free for up to 50 users)

   - In the Cloudflare dashboard open **Workers & Pages → christmas-cards → Settings → Domains & Routes**, and enable **Cloudflare Access** on the `workers.dev` route (or on your custom domain). Alternatively create a self-hosted application under **Zero Trust → Access → Applications** for the app's hostname.
   - Edit the Access policy so it allows only your two email addresses. The default login method (a one-time code emailed to you) is fine.
   - Note the **team domain** (Zero Trust → Settings, e.g. `yourteam.cloudflareaccess.com`) and the application's **Audience (AUD) tag**.
   - Put both in `wrangler.jsonc` under `vars` (`ACCESS_TEAM_DOMAIN`, `ACCESS_AUD`) and run `pnpm run deploy` again.

4. **"Address from a photo"** works out of the box using [Workers AI](https://developers.cloudflare.com/workers-ai/), which is free for up to 10,000 "neurons" a day (one photo uses roughly 20 to 60, so well over 100 photos a day). It's the `ai` binding in `wrangler.jsonc`.

   Optional: if you'd rather use Claude, which is better with messy handwriting but paid (about a cent a photo, billed separately from any Claude subscription), create an API key at [platform.claude.com](https://platform.claude.com/settings/keys) and run `pnpm exec wrangler secret put ANTHROPIC_API_KEY`. When that secret exists the app uses Claude instead.

5. **Import your spreadsheet** from the Import page. You'll see a preview before anything is saved. Re-importing the same sheet updates people instead of duplicating them.

## Address from a photo

On a person's page (and on "Add someone") tap **Address from a photo**, then take a picture or pick one. The app reads every address it can see (Workers AI, or Claude if you set a key); if an envelope has both a return and a delivery address you can switch between them. You then see each field as it is now and as it would become, with the address changes ticked. Nothing is saved until you press **Save changes** (on "Add someone" it fills in the form instead). The name is only ticked if the person has none, and fields that were hard to read are flagged. Photos are shrunk on the phone before upload and aren't stored.

## Google Contacts sync

The **Sync** page matches the people on your list with the contacts in one Google account and shows every difference side by side. For each field you keep the app's value or Google's; the app pre-picks whichever side changed since the last sync (on the first sync it fills blanks and otherwise prefers the app). People not found in Google can be added there, linked to a contact by hand, or skipped. Nothing changes until you press **Apply**, contacts that aren't on your list are never touched, and nothing is ever deleted in Google. Only the primary email and phone and the home address of a contact are changed. The envelope name is stored on the contact as a custom field called "Envelope name" when it differs from their name.

One-time setup in [Google Cloud console](https://console.cloud.google.com/):

1. Create a project and enable the **Google People API** for it.
2. Under **Google Auth Platform**, create the consent screen: audience **External**, and add the `.../auth/contacts` scope under **Data access**.
3. Under **Audience**, press **Publish app** (status "In production"). While it's in "Testing", Google signs the app out every 7 days. You don't need Google's verification for a couple of users; you'll just click through an "unverified app" warning once when connecting.
4. Under **Clients**, create an OAuth client of type **Web application** with the redirect URI `https://cards.ajkempen.com/settings/google/callback` (add `http://localhost:5173/settings/google/callback` too for local dev).
5. Add the client ID and secret to the Worker as secrets (Cloudflare dashboard, **Workers & Pages → christmas-cards → Settings → Variables and Secrets**, or `pnpm exec wrangler secret put GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`). For local dev put them in `.dev.vars`.
6. Open **Sync** in the app and press **Connect Google account**.

The Google sign-in is stored in D1, encrypted with a key derived from the client secret, so changing the secret just means connecting again.

## How data is stored

- `recipient`: one row per household, matching the spreadsheet columns.
- `card`: one row per recipient per year with the status (`pending`, `hand_delivered`, `to_mail`, `mailed`, `skipped`) and print round. A new year starts with everyone pending.
- `setting`: key/value settings such as the return address.
- `google_account`: the connected Google account (one row) and its encrypted sign-in.
- `google_link`: which Google contact each recipient is synced with, and the values both had after the last sync.

Cards sent in January count towards the previous Christmas.
