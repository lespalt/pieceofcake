# Piece of Cake

A personal cookbook, trilingual ingredient guide and aisle-based shopping list. With OpenAI connected, saving a new recipe automatically stores English, Canadian French and German versions. One language setting controls the cookbook, ingredients and interface. The site uses HTML, CSS, JavaScript and Vite.

## Accounts and shared cookbooks

On a [self-hosted installation](DEPLOYMENT.md#hosting-layout-and-access), open `/pieceofcake/` on your site's domain and sign in with your username and password. Each account keeps its own recipes, photos, translations, groceries, favorites and pantry items. People who want to share one cookbook use the same credentials. Each browser remembers display preferences separately for each account. Open **Settings** to see your username or sign out.

For older installations with a single shared cookbook, see [Upgrading from a shared cookbook](DEPLOYMENT.md#upgrading-from-a-shared-cookbook).

On the configured Windows PC, run **`npm.cmd run deploy`** in this folder to test, build, publish and check an update. Use `npm.cmd run rollback` for the previous compatible release. [Deployment and recovery](DEPLOYMENT.md) covers passwords, backups, server files, security and setup.

## Run locally

Use Node.js 22.16 or a compatible version. Run all npm commands from the project root, alongside [package.json](package.json). Run `npm ci` once, then `npm run dev`. Open [Piece of Cake](http://127.0.0.1:5173/). Press Ctrl+C in the terminal to stop it.

Run `npm test` for offline tests and `npm run build` for the standalone site. Run `npm run build:hosted` to build the authenticated frontend locally or `npm run preview:hosted` to build it and start a [temporary PHP site](DEPLOYMENT.md#tests). Both hosted commands leave the live site unchanged.

In local development and static builds, the first version's saved recipes and lists are upgraded in the same browser. Recipe text, saved translations, groceries and preferences use local storage. Cover images use IndexedDB. Clearing site data removes those entries. Local development data stays separate from the live accounts. Without an AI connection, you can still save recipes and read translations already in your cookbook.

## Project layout

| Folder | Purpose |
| --- | --- |
| [frontend/](frontend/) | Browser code, styles and HTML. Artwork lives in `assets/`, and Vite copies icons, the manifest and licenses from `public/`. |
| [backend/](backend/) | Apache rules and PHP entry point. [php/](backend/php/) runs the hosted API. [node/](backend/node/) provides the local API and inference templates used in both environments. |
| [shared/](shared/) | Common [translation checks](shared/translation-validation.js) for the browser and Node server. |
| [deploy/](deploy/) | Scripts to package, publish, verify, roll back and back up the site. |
| [tests/](tests/) | Automated checks and the isolated PHP preview server. |
| `dist/` | Generated standalone site, with the authenticated frontend in `dist/hosted/`. Edit the source folders and rebuild to change these files. |

## Administration

On the deployment PC, run **`npm.cmd run admin:copy`** to copy the separate administrator password. Sign in as **admin** to open the administration dashboard. This account has no cookbook or recipe tools. Admin sessions last one hour.

- **Stats** shows site-wide visits, views, inference outcomes, timing, tokens and quota. Current inventory counts combine all active cookbooks and exclude archived accounts.
- **Costs** estimates hosted AI spending in USD by feature, model, reasoning effort and image quality. Compare days, see the average cost per new recipe and set a monthly warning. [Connect OpenAI cost reporting](DEPLOYMENT.md#openai-cost-reporting) to compare estimates with daily charges from OpenAI. The warning appears on this tab and leaves the existing request limit unchanged.
- **Accounts** lets you add users, reset passwords or remove access. Resetting a password preserves the cookbook. Removing an account retires its data on the server. Reusing the name creates a new, empty cookbook.
- **Models** lets you choose the OpenAI model and reasoning effort for pasted text, photo scans, links and translations separately. Translations default to **Medium**. The three import tasks default to **Low**. Generated photos have a separate image model and **Image quality** selector, initially **Low**. Only supported settings appear.
- **Refresh models** checks the project's available models again and keeps unsaved choices. **Restore defaults** resets all the selections in the form. Choose **Save settings** to apply changes to future requests from all accounts. Existing translations and images stay as they are.
- **Prompts** shows the read-only instructions, current model, active effort or quality, and full request template for each task and language. Placeholders replace private input. Viewing a prompt makes no inference request.
- **Logs** shows up to 200 events from the past 90 days, including sign-ins, sign-outs, account changes, model changes and inference results. Recipe content, credentials and failed sign-in names are excluded.

When adding an inference task, register its request template in the [provider](backend/node/provider.js) alongside the existing tasks. [Translations](backend/node/recipe-translation.js) and [generated images](backend/node/recipe-cover.js) also supply templates. The release builder packages the registry in `templates.json`. Both PHP dispatch and the read-only admin endpoint use it, so each registered variant appears automatically. Extend the task labels and add a dispatch test with fixture data.

## Using the app

At the top of a cookbook page, pull down until you see **Release to refresh**, then let go. With a mouse, drag down from an empty area of the header. This checks for changes from other devices on your account while keeping your place and serving adjustments. The hosted app also checks automatically every 12 seconds while visible. The standalone version checks this browser's saved data.

Select the **Piece of Cake** title to reload the current page. Only the admin can select the **cake icon** for site statistics. Choose today or the last 7, 30 or 90 UTC days. Expand **Daily breakdown** to see individual dates. The AI quota always shows today's usage. Select the refresh icon for new totals.

A visit begins on the first page view in a browser or after 30 minutes between views. Reloads and in-app navigation count as views. Opening the dashboard, syncing the kitchen and changing filters do not add views. These totals count visits across browsers and devices, so one person can have multiple visits.

The AI table counts calls to OpenAI by task and measures time from dispatch through the server's final response. A failed call can still use quota. Local parsing, model checks and requests blocked before dispatch are excluded. Token counts cover only requests that returned usage information. They do not measure actual charges.

The hosted site keeps 90 days of aggregate totals across deployments. The standalone development and static builds have no signed-in admin and do not display statistics. See [Testing the hosted build](DEPLOYMENT.md#tests) to preview the account and administration screens locally.

## Recipes and groceries

- Choose **Add recipe**, or paste directly on the Recipes page. Check the editable draft before choosing **Save recipe**. With OpenAI connected, saving starts [automatic translations](#recipe-translations) for every new recipe, including recipes you type by hand.
- **Paste** accepts a whole copied ChatGPT reply, typed notes or dictation. The browser recognizes common headings, ingredient tables, numbered steps and timing labels in English, French and German. For less structured answers, choose **Organize text with AI**. This sends the text to OpenAI when you choose **Review recipe**.
- Paste a single public recipe link in the same box. **Review recipe** uses OpenAI to extract the title, ingredients, steps, yield and times. Pasting alone never spends credits. A link inside a longer answer stays part of that text.
- **Photo** lets you take or choose a picture of a recipe, or paste a screenshot. OpenAI can read it into a draft. The photo stays alongside the form as a temporary reference, including when you type from it without an API key.
- **Enter manually** opens a blank recipe. Use one ingredient per line, numbered steps and an optional source URL. Enter either `Flour — 200 g` or `200 g flour`. The app shows recognized ingredient names first and retains the original quantities when you save unchanged lines.
- **Add photo** lets you choose a cover. A pasted link can supply a cover from the recipe page. You can change or remove it before saving. The cover and cookbook thumbnail use the same local image.
- **Generate AI photo** is checked by default for recipes without a cover when OpenAI is connected. Uncheck it to skip the image charge. Automatic translations still run. Saving starts a background request for a photorealistic picture of the finished dish. Keep the tab open until the photo appears. You can keep using the cookbook in the meantime. These covers are labeled **AI photo**. If generation fails, the recipe stays saved and you can retry. Opening a previously saved recipe without a photo gives you a button to generate one on demand.
- **Favorites** remembers items you often forget. **Pantry** tracks staples you want to keep on hand. Tap the star or jar in a recipe, the ingredient guide or the grocery list, or type an item directly into either list. An item can belong to both.
- Choose **Running low** in Pantry or **Add to list** in Favorites to add a grocery without removing the saved item. A matching entry already on the grocery list keeps its quantity, store and aisle. A checked entry reopens. A check mark indicates an item is already on the list.
- **Make this recipe** adds the displayed quantities to the grocery list. Select it again after changing servings to update that recipe’s quantities. Manually entered groceries and items needed by other recipes stay on the list. Recipe swaps update linked items at the quantity you last added.
- Use the trash icon on a cookbook card or **Delete recipe** in the editor, then confirm the recipe name. Deleting a recipe leaves your grocery list intact. In a shared cookbook the recipe is removed for everyone.
- Tap the **Settings** cog in the header to change the shopping country, units or language, then choose **Save settings**. Aisles and swaps are suggestions. Review substitute quantities. Edit a shopping item to change its aisle or store. The logos filter by store and preselect it for new groceries.
- Conversions use the original values and round for display. One [Canadian measuring cup](https://www.canada.ca/en/health-canada/services/food-nutrition/healthy-eating/nutrient-data/canadian-nutrient-file-compilation-canadian-food-composition-data-users-guide.html) is 250 mL in this app. A tablespoon is 15 mL and a teaspoon 5 mL. Volume stays separate from mass. There is no density estimate for ingredients like flour. Ambiguous measures can remain as entered. See [NIST conversion tables](https://nvlpubs.nist.gov/nistpubs/hb/2026/NIST.HB.44-2026.pdf#page=536).

## Reading a recipe

Set **Servings or yield** when entering a recipe. A single serving count such as “4 servings” gives you a **− / +** control beside the recipe title. You can also type the number of people directly. If the original amount is missing or describes a batch such as “12 muffins”, choose **Scale recipe** and enter both the original and desired servings.

The selection lasts while you browse in the current tab. **Reset** or reload to return to the saved recipe. Scaling uses the original quantities each time and updates the ingredient list, diagram and recognized measurements in the directions. Check free-form quantities and cooking times before you start. Times, temperatures and pan sizes stay as written.

The **Recipe diagram** shows setup instructions across the top. Each action spans the ingredients it uses, and the number corresponds to the full instructions below. Tap an action to read that step and highlight its ingredients in orange. Tap it again to clear the selection. On a narrow screen, swipe the chart or use the arrows. The diagram follows ingredient swaps, units and the language of the displayed instructions.

AI imports of links, photos and text request the ingredients introduced by each step and the earlier preparations that feed into it. These links are saved with the recipe. No additional inference request is made to draw the graphic. For manual recipes, older entries and missing links, the browser estimates grouping from ingredient names, common groups and cooking verbs. Check the full steps, especially for divided quantities and instructions with more than one action.

## Settings

| Setting | Choices | Applies to |
| --- | --- | --- |
| Shopping country | Canada or Germany | Featured grocery stores |
| Measurements | As written, Metric or Cups & oz | Recipes and shopping list |
| Language | English, Canadian French or German | Interface, recipe titles, ingredients, directions, diagrams, grocery items, aisle names and the first guide column |

If you previously selected separate languages, the app keeps your recipe and interface language for everything. Without a saved language preference, Canada starts in Canadian French and Germany starts in English. You can change the language, country and units independently. Search the guide in any of the three languages. Unrecognized products and free-form notes can stay in their original language.

## Recipe translations

**Save recipe** stores the original immediately. When [AI integration](#ai-integration) is enabled, the app then translates it into English, Canadian French and German in the background. This works the same way for pasted links, text, photos and manual entry. The current display language goes first. Keep the tab open while translations finish. You can continue using the cookbook.

Each missing language uses one paid request with the original title, ingredient list and steps. The app checks row order, numbers and recognized measurements before saving each result. If a translation fails or the daily limit is reached, the original and completed translations stay saved. Reloading the same tab can resume languages that have not yet started. A request interrupted after dispatch is never automatically repeated because it may already have incurred a charge.

Opening an existing recipe or changing **Settings → Language** uses saved translations without spending credits. Older recipes are never sent for automatic backfill. If the selected version is missing, the cookbook displays the original text and uses the local glossary for recognized ingredients. Editing the original title, ingredients or steps starts fresh translations when you save. Changing only a photo, yield, timing, link or swap keeps the existing versions.

## AI integration

Piece of Cake uses OpenAI for AI features. The models run in OpenAI’s cloud. The local Node.js server and the hosted PHP server both send requests to OpenAI and keep the API key out of the browser.

| Feature | Requires an AI inference provider? |
| --- | :---: |
| Enter and save recipes manually | No |
| Parse pasted recipes with recognizable headings and ingredient lists | No |
| Manage grocery lists, favorites and pantry items | No |
| Scale recipes and convert measurements | No |
| View recipe diagrams and highlight ingredients | No |
| Read previously saved translations | No |
| Attach your own photo or use a recipe photo as a reference | No |
| Import a recipe from a link | Yes |
| Extract ingredients and instructions from a photo | Yes |
| Turn free-form notes into a recipe with **Organize text with AI** | Yes |
| Automatically translate recipes into English, Canadian French and German | Yes |
| Generate a recipe cover photo | Yes |

With AI enabled, saving a new recipe starts paid translation requests even if you entered it manually. If the recipe has no photo, you can uncheck **Generate AI photo** before saving to skip the image charge.

### Setup for local development

For a hosted installation, follow the [server setup instructions](DEPLOYMENT.md#ai-operations). The steps below configure only the development server.

The app works without a key. To try the paid integration, create a dedicated project and project key using the [OpenAI API quickstart](https://developers.openai.com/api/docs/quickstart). Use a small prepaid balance and disable automatic recharge if you want to limit spending. Check [billing and expiration](https://help.openai.com/en/articles/8264644-setting-up-and-managing-prepaid-api-billing) first.

1. In the project root alongside `vite.config.js`, create a private `.env.local` file with one line, `PIECE_OF_CAKE_OPENAI_KEY=your_project_key`. Substitute your own key locally. Keep this file out of Git and the deployed website. Never prefix a secret with `VITE_`.
2. Restart `npm run dev`. The app checks `GET /api/recipe` for an enabled flag. The key stays on the server.
3. Try a short typed recipe under **Add recipe → Paste**. Select **Organize text with AI** and **Review recipe** for a paid draft. Check quantities, the source link and the photo option before saving. Saving starts up to three additional translation requests and may generate a cover. To disable the integration, remove the key and restart the server.

The [local server](backend/node/recipe-route.js) accepts paid requests only from the same 127.0.0.1 origin. One import, one automatic translation and one cover request can run at the same time. All share a limit of 25 inference attempts per UTC day per server process. Restarting the process resets that counter. This is a development limit. Track real spending in the provider dashboard.

### Requests, privacy and costs

The [adapter](backend/node/provider.js) defaults to [GPT-6 Luna](https://developers.openai.com/api/docs/models/gpt-6-luna) through the Responses API. Recipe links, scans and free-form notes request [structured outputs](https://developers.openai.com/api/docs/guides/structured-outputs). Draft titles, directions and ingredients use the selected language. The model may miss details, particularly on handwritten pages. Retain the original for reference.

For a link, the [page reader](backend/node/fetch-page.js) fetches public HTTP or HTTPS pages on standard ports without browser cookies. It checks each redirect and limits the download to 4 MiB and 12 seconds. The [extractor](backend/node/recipe-page.js) looks for [recipe markup](https://developers.google.com/search/docs/appearance/structured-data/recipe) or visible recipe sections. It sends up to 16,000 characters to OpenAI for one structured extraction, even when the page supplies recipe markup. The final page URL becomes the editable source. If the site requires sign-in, blocks downloads, or renders the recipe only in JavaScript, paste the recipe text instead.

AI imports send the submitted text, a recipe page excerpt or a resized JPEG to OpenAI. Local parsing stays in the browser. When OpenAI is connected, saving even a locally parsed or manually entered recipe sends the recipe text for translation. The Responses API adapter requests `store: false`. Provider abuse-monitoring retention can still apply under [OpenAI data controls](https://developers.openai.com/api/docs/guides/your-data). Keyboard dictation follows the device's own privacy settings.

The [cover generator](backend/node/recipe-cover.js) sends the recipe title, ingredients and steps to the [OpenAI Images API](https://developers.openai.com/api/docs/guides/image-generation). By default it requests a single 1024 × 1024 JPEG using [GPT-Image-2.6 Flare](https://developers.openai.com/api/docs/models/gpt-image-2.6-flare) at low quality. Image generation incurs a separate charge. A recipe that already has a cover skips this request.

A new recipe can use up to five inference requests. An AI draft uses one, translations use three and an optional AI cover uses one. A manually entered recipe with your own photo uses three requests for translations alone. Charges depend on the selected models, token counts and image settings. See [OpenAI pricing](https://developers.openai.com/api/docs/pricing/) for current rates.

## Production

The [PHP application](backend/php/app.php) runs on Apache with HTTPS and PHP 8.2 or newer. The hosted build uses the same relative `./api/recipe` interface as the development server. [Configure your hosting target](DEPLOYMENT.md#configure-the-deployment-pc) in a private `target.json` outside the repository. The deployment script uses it to generate the PHP entry point and verify the site.

[Illustration notes](frontend/assets/illustrations.md) · [Retailer image sources](frontend/assets/stores/README.md) · [Font licenses](frontend/public/licenses/)
