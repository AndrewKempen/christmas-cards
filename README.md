# Christmas Cards

Keep the Christmas card list, track who got a card by hand and who needs one mailed, and print 5x7 envelopes in rounds.

Built with SvelteKit, shadcn-svelte, Drizzle and Cloudflare Workers + D1. Sign-in is handled by Cloudflare Access, so only the emails you allow can open the app.

## Local development

```sh
pnpm install
pnpm db:migrate:local   # creates the local D1 database in .wrangler/
pnpm dev
```

In `pnpm dev` you're signed in as `dev@localhost`; Cloudflare Access isn't checked.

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

4. **Turn on "Address from a photo"** (optional)

   This sends the photo to Claude to read the address. Create an API key at [platform.claude.com](https://platform.claude.com/settings/keys) (add a few dollars of credit; each photo costs about a cent), then:

   ```sh
   pnpm exec wrangler secret put ANTHROPIC_API_KEY
   ```

   For `pnpm dev`, copy `.dev.vars.example` to `.dev.vars` and put the key there. Without the key everything else works; the photo button just says it isn't set up.

5. **Import your spreadsheet** from the Import page. You'll see a preview before anything is saved. Re-importing the same sheet updates people instead of duplicating them.

## Address from a photo

On a person's page (and on "Add someone") tap **Address from a photo**, then take a picture or pick one. Claude reads every address it can see; if an envelope has both a return and a delivery address you can switch between them. You then see each field as it is now and as it would become, with the address changes ticked. Nothing is saved until you press **Save changes** (on "Add someone" it fills in the form instead). The name is only ticked if the person has none, and fields Claude found hard to read are flagged. Photos are shrunk on the phone before upload and aren't stored.

## How data is stored

- `recipient`: one row per household, matching the spreadsheet columns.
- `card`: one row per recipient per year with the status (`pending`, `hand_delivered`, `to_mail`, `mailed`, `skipped`) and print round. A new year starts with everyone pending.
- `setting`: key/value settings such as the return address.

Cards sent in January count towards the previous Christmas.
