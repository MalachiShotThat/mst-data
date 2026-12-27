# MST Live Data
 
Multi-sport live photography, video and stat-tracking PWA with a real-time desktop receiver board.
Vanilla JS + Cloudflare Pages Functions + D1. No build step.


## Deploy

1. **D1** — the `rosters`, `games` and `events` tables already exist. This project never creates or alters schema; it only reads and writes.
2. `npx wrangler d1 create mst-data` (skip if the database exists) and copy the `database_id` into `wrangler.toml`.
3. Push to GitHub, then in the Cloudflare dashboard create a **Pages** project from the repo:
   - Framework preset: **None**
   - Build command: *(empty)*
   - Build output directory: `public`
4. **Settings → Functions → D1 bindings** → add binding `DB` → select the database. This is what `env.DB` resolves to.
5. **Custom domains**:
   - `data.malachishotthat.org` — mobile Live Tracker / My games
   - `livedata.malachishotthat.org` — desktop Live Receiver board

   Both serve the same build. `app.js` routes on hostname: any `livedata.*` host opens the receiver; everything else opens My games. `?view=receiver` forces it anywhere.

Local dev:

```bash
npx wrangler pages dev public --d1 DB=<database_id>
