# Hosting Piece of Cake

The hosted app runs at `https://<hostname>/pieceofcake/`. For a first installation, check the [hosting requirements](#hosting-layout-and-access) and [configure the deployment PC](#configure-the-deployment-pc). Each member account has a private cookbook. To share recipes and lists, use the same username and password on each device. The **admin** account opens Administration and has no cookbook. The local development cookbook remains at [127.0.0.1:5173](http://127.0.0.1:5173/).

## Everyday use

Open PowerShell in the project folder containing `package.json`. Run one command at a time.

| Command | Result |
| --- | --- |
| `npm.cmd run build:hosted` | Builds the authenticated frontend in `dist/hosted/` without publishing |
| `npm.cmd run preview:hosted` | Builds the authenticated frontend and starts a temporary local PHP site |
| `npm.cmd run deploy` | Tests the working files, builds the hosted app, uploads changes, switches versions and checks the live site |
| `npm.cmd run hosting:verify` | Checks admin sign-in and logout, protected routes, admin tools, blocked cookbook and photo access, JavaScript and CSS integrity and media types, OpenAI model metadata and origin checks |
| `npm.cmd run rollback` | Switches to the preceding release if it supports separate accounts, then verifies it. Data and credentials stay in place |
| `npm.cmd run accounts:backup` | Downloads saved cookbooks, lists and referenced photos to separate folders on this PC |
| `npm.cmd run admin:copy` | Copies the admin password to the Windows clipboard. Clear it after use |
| `npm.cmd run hosting:inspect` | Checks the SFTP connection and lists the website folder without uploading anything |
| `npm.cmd run hosting:costs` | Installs the [private cost reporting settings](#openai-cost-reporting) once, after deployment |

For a normal update, save your edits, try them locally, and run **`npm.cmd run deploy`**. Wait for the final **Verified** line with the live URL and version. Reload the website to pick up the change. The script runs from the files on this PC, including uncommitted edits.

Commit and push changes to GitHub to back up the source code. Pushing leaves the live site unchanged. Back up member cookbooks and photos separately with `npm.cmd run accounts:backup`. Keep these backups and deployment credentials outside the repository.

Deployments leave local recipes, existing passwords and the live API key alone. The verification step uses the admin login only and makes no paid requests. If an upload stops before activation, the current release continues serving. If live verification fails after activation, the script attempts to restore the prior compatible release. It switches to maintenance mode if the previous release predates separate accounts or there was no previous release. Correct the reported failure and run `npm.cmd run deploy` again. If the connection drops during activation, run `npm.cmd run hosting:verify` when it returns and check the version before retrying.

## Upgrading from a shared cookbook

Finish pending edits on all devices before upgrading. The first deployment with separate accounts automatically backs up the saved shared cookbook and its referenced photos before activating the release. A failed backup stops the upgrade. A member sign-in or the deployment check of the accounts list initializes the new directories. The server stages the migration in `users.pending/` and renames it to `users/` only after copying the files. It leaves the original files in place for recovery.

- The previous shared login becomes an ordinary member named **household**. Enter that username and its existing password. The username is now required. Only this account receives the old recipes, translations, lists, favorites, pantry and photos.
- Existing named members keep their credentials and start with empty cookbooks. New installations start with the admin account alone.
- Reload old tabs after the upgrade. Manual and automatic rollback both reject releases that would expose the old shared cookbook to other accounts.

## Accounts and sessions

On a new installation, the deployment script creates the **admin** account with a random password. Run `npm.cmd run admin:copy`, sign in as **admin** and use **Accounts** to add members, reset passwords or remove access. Only the admin can view site statistics, logs and prompts or change AI models. The server denies the admin access to member data and recipe generation. Admin sessions last up to one hour. Sign out after use.

Each member account gets a random, permanent ID. A password reset keeps the ID and data. Resetting a password or removing an account invalidates that account's sessions. Removal leaves the data archived on the server. Reusing the username creates a new ID with an empty cookbook.

Member sessions last up to 30 days. Sign out from **Settings**. Tabs in a browser profile share a session cookie. Each open tab also remembers its account ID. The server checks that ID against the signed-in member when reading or writing cookbook data, so switching accounts in another tab cannot redirect pending edits. Theme, shopping country, language and units stay on each browser per account. A preference cookie sets the sign-in page language.

## Member data and recovery

Devices signed into the same account share recipes, translations, photos, groceries, favorites and pantry items. Visible tabs check for changes about every 12 seconds. On phones and tablets, pull down at the top of the page and release to refresh immediately. An open editor delays incoming changes. If a save is pending, keep that tab open. Unsynced changes are kept separately by account in the tab's session storage. If the session expires, reload the same tab and sign back into the original account.

Each cookbook has a 4,000,000-byte limit before photos. The browser also needs enough session storage for the previous and pending snapshots. A file lock, revision check and atomic rename protect writes. Compatible edits merge. Conflicting recipe edits can leave a second copy with “(2)” in its name. Review both before deleting one. Photos are separate JPEGs. Older photos remain on the server for recovery after a recipe is removed. Review disk usage and backup retention as the collection grows.

Run `npm.cmd run accounts:backup` to create a dated folder in `%LOCALAPPDATA%\PieceOfCake\hosting\backups`. It uses the hosting account's SFTP access. Each account with a saved cookbook, including retained archives, gets a subfolder named by ID. It contains `kitchen.json`, the referenced `photos/` and a `complete.json` manifest with the snapshot hash and photo IDs. The backup verifies each photo's hash. A top-level `complete.json` lists the account IDs after all copies succeed. Pre-migration backups contain a single snapshot and manifest directly in the dated folder. Backups exclude credentials and are unencrypted. Keep a protected copy on another device. There is no scheduled backup.

**App rollback leaves member data unchanged.** To recover data, stop edits on the affected account, back up the current state and verify the account ID and snapshot. The server keeps `previous.json` for the preceding write only. Restore missing photos from a verified backup into that account's `photos/` directory. While signed in as the member, get the account ID from `GET ./api/session` and send it as `X-Piece-Account` on both kitchen requests. Read the current revision from `GET ./api/kitchen`, then submit the recovered `kitchen` object with that current `version` to `POST ./api/kitchen`. Restoring replaces newer edits. If the server reports a revision conflict, review the new changes before retrying.

## Hosting layout and access

Use Apache with HTTPS, `.htaccess` overrides, DirectoryIndex and mod_rewrite. The app uses PHP 8.2 or newer with cURL, DOM, mbstring and sessions. The deployment scripts use SFTP on port 22. Configure the site's DNS, TLS certificate and document root before deploying. Other sites served from sibling folders on the same HTTPS origin share browser storage. Applications running as the same hosting user can access that account's files.

- `<webroot>/pieceofcake/` contains only `.htaccess` and the generated `index.php` entry point. The entry point accepts requests for the configured hostname only. The publisher stops if these files change unexpectedly or if the directory has unrelated content.
- `<home>/pieceofcake-private/` sits directly under the SFTP account's home directory. Keep it outside every public document root. PHP needs read and write access to this directory.
- `objects/` stores the built assets by SHA-256. `releases/` contains immutable PHP code, asset manifests, AI request templates and the `isolated-accounts-v1` compatibility marker. `activations/` records version switches. A release becomes live when its final activation marker is renamed into place. Keep prior compatible releases and objects for rollback.
- The private `admin.json` holds the admin password verifier. `users/members.json` maps active usernames to IDs and password verifiers. Each verifier contains a random salt and password hash. Member data lives under `users/<id>/` in `kitchen.json`, `previous.json` and `photos/`. Once `users/` exists, the server ignores the original top-level `access.json`, `members.json`, `kitchen.json`, `previous.json` and `photos/`. Keep the entire `users/` directory intact to preserve this separation.
- `sessions/`, `stats.json`, `events.json`, `inference.json`, the legacy `models.json`, `openai.key` and quota files are private and independent of releases. Keep these, member data, `.env.local` and the SFTP private key outside the website folder.
- `npm.cmd run build` creates the standalone site in `dist/`. The [deployment scripts](deploy/) build the authenticated frontend in `dist/hosted/` using Vite's `hosted` mode. The [release builder](deploy/release.mjs) packages those files with the [PHP handlers](backend/php/) and inference templates. Both builds display saved recipe translations and use the server for new translations.

## Configure the deployment PC

1. Install Node.js 22.16 or compatible and Windows OpenSSH Client. From the project root, run `npm.cmd ci` and then `npm.cmd run hosting:setup`. Setup creates a restricted folder at `%LOCALAPPDATA%\PieceOfCake\hosting`, outside the repository.
2. Register the public key for your SFTP login through your hosting provider. Use `sftp.pub` for OpenSSH format or `pieceofcake-public.txt` for RFC 4716 format. Keep the private key `sftp` on this PC.
3. Edit `target.json` in the restricted folder. Replace the sample values below with your hosting details. For an existing installation, keep the current SFTP settings and add `hostname` and `home`.

```json
{
  "server": "sftp.example.org",
  "login": "example",
  "webroot": "public_html",
  "hostname": "cookbook.example.org",
  "home": "/home/example"
}
```

| Field | Meaning |
| --- | --- |
| `server` | DNS name used for SFTP connections |
| `login` | SFTP username with access to both public and private directories |
| `webroot` | Existing public document root relative to the SFTP home, such as `public_html` or `www` |
| `hostname` | Public DNS name only, without a scheme, port or path. The example site is `https://cookbook.example.org/pieceofcake/`. |
| `home` | Absolute server path to the SFTP home as seen by PHP. With the example path, PHP reads `/home/example/pieceofcake-private/`. |

Run `npm.cmd run hosting:inspect` to connect and pin the SFTP host key. Check the displayed fingerprint with your provider or another trusted PC before uploading. A changed host key blocks updates. Verify the change with your provider before replacing the pin.

**First installation.** Run `npm.cmd run deploy` and wait for the **Verified** line. See [Accounts and sessions](#accounts-and-sessions) to sign in and add members.

**Replacing a deployment PC.** Restore `admin-password.txt` securely to the restricted folder and run `npm.cmd run hosting:verify`. Revoke the old PC's public key when no longer needed. Deployments stop if the server has an admin account but this PC lacks its password.

Keep the folder private. It contains the SFTP key, server details, pinned host key and the plaintext `admin-password.txt` used for verification. Editing the local password file alone does not rotate the server hash. Ordinary deployments require neither a member password nor a local production OpenAI key.

An existing `household-password.txt` stays untouched. It may still contain the original member password. The deployment scripts no longer read it or create member passwords. A member password reset through **Accounts** invalidates any old copy.

## Site statistics and logs

The admin's **Stats** tab reads site totals. The server sums current recipe, photo, translation and list counts across active accounts. Only aggregate counts reach the dashboard. Signed-in members submit page events. The protected `api/stats` endpoint stores daily aggregates in `pieceofcake-private/stats.json` with a separate write lock. It retains the latest 90 UTC days and the original start timestamp. The browser keeps a last-view timestamp to count visits across tabs. The statistics file contains no recipe text, page URLs, IP addresses, visitor IDs or provider responses. It is separate from cookbook backups and survives app releases and rollbacks.

The **Logs** tab displays up to 200 events from the past 90 days. These include sign-ins, sign-outs, migration, account changes, model updates and inference results. Account events can include the username. Failed sign-ins omit the attempted username. Inference entries contain the task, model, outcome and elapsed time. The log excludes passwords, recipe inputs, photos, provider responses and IP addresses. Verification signs the admin in and out without adding recipe views.

## AI operations

The hosted site can use a separate OpenAI key or a private copy of the development key. The server accepts paid requests only from signed-in members with a matching account ID and origin. One translation, one cover generation and one import can run concurrently. The site shares a limit of 25 AI attempts per UTC day across all members, including calls still in progress. This counter persists across updates. The local development server has its own counter. Monitor charges in the provider dashboard.

In **Models**, the admin sets each task's model and [reasoning effort](https://developers.openai.com/api/docs/guides/reasoning/), or [image quality](https://developers.openai.com/api/reference/resources/images/methods/generate/) for generated covers. Translation defaults to medium effort. Text, photo and link imports use low effort by default. Image quality starts at low. Higher settings can increase processing time and cost. Saving a new recipe requests up to three whole-recipe translations, in addition to an optional AI import and cover. Changing the display language uses saved copies.

The page and **Refresh models** query the [OpenAI model list](https://developers.openai.com/api/reference/resources/models/methods/list/). The list reports access to model IDs. The server filters those IDs with [model-capabilities.php](backend/php/model-capabilities.php). To add a model or snapshot, check its documented support for structured outputs and image input, or for the cover generator's JPEG parameters. Register the supported levels in that file and test them. Unknown IDs are excluded from new choices. Previously saved IDs can stay in place with unverified controls omitted. The server checks changed non-default IDs against OpenAI and validates the settings before saving. Member requests cannot override them.

**Save settings** stores only overrides in the private `inference.json`. Until the first save, the app reads earlier model overrides from `models.json`. A rollback to a version without these controls uses the older file. **Restore defaults** followed by **Save settings** clears the overrides even when the OpenAI model list is unavailable. These actions make no inference requests.

The read-only **Prompts** tab shows the active model, effort or quality, exact instructions and **Full request template** for text, photo and link imports, translations and cover generation. Choose a language where the task has language variants. Placeholders represent member-supplied content. Opening the tab makes no inference requests.

When adding an inference task, register its request templates in `inferenceTemplates()` in [backend/node/provider.js](backend/node/provider.js). The release builder writes these templates to the private `templates.json`. Both PHP inference and `GET ./api/admin/prompts` read that file and apply the configured model. The viewer discovers tasks and languages from the server response. The deployment check requires a prompt for every configured task.

Only an explicit `npm.cmd run hosting:ai -- --local` provisions a missing server key from `PIECE_OF_CAKE_OPENAI_KEY` in `.env.local`. It refuses to overwrite an existing one. For a key change, use SFTP in the private folder to retire the existing `openai.key`, provision the replacement and verify service before revoking a still-needed key. If a key has leaked, revoke it immediately. Removing or renaming the private key file disables live AI. Changing `.env.local` alone leaves the server copy unchanged.

Link imports require ordinary public HTTP or HTTPS hostnames with a public IPv4 address. The PHP reader checks redirects, pins the checked destination, limits downloads and looks for structured recipes or visible recipe text. Some publishers block automated reading. Paste the recipe text in that case. Generated covers are a separate charge. Saving without a cover may start one when **Generate AI photo** is checked.

## OpenAI cost reporting

The hosted **Administration → Costs** tab automatically estimates new requests from the usage returned by OpenAI and the [price list](backend/php/pricing.php). It separates text, photo and link imports, translations and generated photos. Update the price list and its date when changing models or rates. Previously recorded estimates keep their original prices. Calls without usable pricing or usage details appear as unpriced. Older requests have no retroactive feature estimates.

To compare these estimates with [OpenAI's daily costs](https://developers.openai.com/api/reference/resources/admin/subresources/organization/subresources/usage/methods/costs), connect a separate reporting key. Leave the existing inference key in place.

1. In [OpenAI Projects](https://platform.openai.com/settings/organization/projects), identify the project used by the hosted site's inference key. Copy the project ID starting with `proj_`. A dedicated project gives the clearest comparison. If development and production share a project, you can filter by the production inference key's ID as well. If they share the very same key, OpenAI's totals include both.
2. As an [API Platform organization owner](https://help.openai.com/en/articles/9687866-admin-and-audit-logs-api-for-the-api-platform), open [Admin keys](https://platform.openai.com/settings/organization/admin-keys) in that organization and choose **Create new admin key**. Name it **Piece of Cake reporting**. Grant only [Usage API read access](https://help.openai.com/en/articles/10478918-reviewing-api-usage-and-costs). Leave other permissions off. This credential can read organization usage even though Piece of Cake filters by project.
3. Open `%LOCALAPPDATA%\PieceOfCake\hosting\` on the deployment PC. Save the secret alone on one line in `openai-admin.key`. Keep it out of the project, `.env.local`, chat and the website's public directory. Save both files as UTF-8 with their exact extensions. In Notepad, choose **All files** to avoid a trailing `.txt`.
4. In the same private folder, create `openai-costs.json`. Replace the placeholder with your actual project ID.

   ```json
   { "project_id": "proj_REPLACE_ME" }
   ```

   To restrict reporting to one inference key, add `"api_key_id": "key_REPLACE_ME"` as a second field. Use the key's ID only. Never put a secret in this JSON file.

5. After deploying a release with the Costs tab, run `npm.cmd run hosting:costs` from the repository root. This command checks the target and uploads both files over SFTP to `pieceofcake-private/` with owner-only permissions. It refuses to overwrite either file. Ordinary deploys leave both files alone. To rotate credentials or change the filter, replace the relevant file privately via SFTP and keep permissions at 600. Revoke a leaked key immediately.
6. Open **Administration → Costs** and select **Refresh**. Check the last sync time, project or key scope, and daily breakdown against [OpenAI Usage](https://platform.openai.com/usage). The dashboard shows USD and UTC dates. A delay in reporting today's charges is normal.

The first authenticated session each UTC day starts a 90-day sync after the response on PHP-FPM. Opening Costs also catches up and refreshes the latest three days at most hourly. Manual refresh checks the whole period and has a one-minute cooldown. A failed sync preserves the last successful figures for that configuration. Only aggregate amounts and model names reach the dashboard. The cache and warning stay in private storage across releases.

Feature costs are estimates. OpenAI reports the amount charged by project or key and can supply model names. Billing names can differ from API model IDs. The dashboard keeps unmatched charges in the total and shows a difference only when both series cover the period. The monthly forecast uses completed UTC days. Cost per new recipe divides estimated spending by recipes added during the period and includes work on older recipes. A warning appears in Costs if either reported or estimated monthly spend reaches the threshold. It sends no notifications and does not stop inference.

## Tests

For an isolated account preview, run `npm.cmd run preview:hosted`. Open the loopback address printed in the terminal. Use the displayed `username` and `member` password for a regular account. To preview Administration, sign in as `admin` with the displayed `admin` password. This preview uses temporary data and no real credentials or API key. Stop it with Ctrl+C. The regular Vite server continues to use browser-local data.

`npm.cmd test` runs offline tests. The PHP checks run when PHP 8.2+ is on PATH or the portable copy exists at `%LOCALAPPDATA%\PieceOfCake\tools\php84`. The tests use artificial input and an isolated publication target. Use `npm.cmd run hosting:verify` for the real signed-in smoke check. It makes no paid calls. Test changes to provider payloads with approved sample requests before relying on them.
