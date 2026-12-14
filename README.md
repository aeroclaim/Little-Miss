# Base44 Project

Use this repository to run and edit the app locally, then publish changes back through Base44.

Any change pushed to the repo will also be reflected in the Base44 Builder.

## Windows Desktop App (Offline)

The desktop edition runs as a Windows application and stores its data on this PC. It does not sign in to Base44 or sync with the hosted website. Install Node.js with npm, then from the project directory run:

```bash
npm install
npm run desktop:dev
```

To create a Windows installer, run:

```bash
npm run desktop:package
```

The installer is written to `release/`. Dependencies and the installer must be downloaded/built once while internet is available; after installation, the app itself works offline. Records and uploaded files are stored in Electron's per-user application data folder. Use **Export backup** regularly.

New print-order quantities do not enter available stock until they are marked ready in the order. In readiness, enter a notebook number and an additional ready quantity and press Enter to add it to the amount already ready; existing print orders without readiness data remain fully included in stock.

The **Print orders** page has one combined readiness workflow for all print jobs: new ready quantities are assigned to the oldest jobs first. The readiness grid separates total ordered, already-ready stock, and the new quantity being added; new entries add to the existing ready amount rather than replacing it. If an entry exceeds all outstanding orders, confirm whether to keep the extra as stock or cap it at ordered quantities. XLSX and CSV item worksheets can also be imported into supported quantity grids; imported amounts are added to existing entries.

Other products are managed separately from notebook collections and package contents. Create products and orders from **Other products**; their order costs are included in expenses, and the quantity actually packaged on each order line becomes saleable stock, including partial quantities. The product catalog shows total units sold and a per-store breakdown of delivered, returned, sold, and remaining quantities; each store page also shows its other-product sales. Products can then be added to store deliveries and reported sales or returns. Sales reports list the other products and quantities sold. Notebook numbers are separate for distribution but all use one shared unit price, with an optional shared override per store. Other products retain their own per-product selling prices and optional store overrides. Consignment sales and invoice return credits use the prices recorded on deliveries; invoice sales do not charge the store a second time.

Delivery, sales and return lists, the store ledger, and printed delivery notes show both notebook and other-product line items. Their total-unit counts include both categories.

To turn an existing “unassigned notebooks” product into generic notebooks, use **Use for unnumbered notebooks** on that product in **Other products** and confirm the history migration. A product named “מכתביות ללא שיוך” is recognized as a likely match and shown a dedicated conversion action. Its deliveries, returns, and sales move into notebook stock history; it is then excluded from package contents and town assignments. Notebook sales that exceed a store's recorded shelf quantity require explicit approval before saving.

The Financial report combines invoiced deliveries, reported sales, return credits, payments received, print orders, other-product orders, and manual expenses for a selected month or date range. Payments received are shown separately from earned income to avoid counting the same store balance twice; the Excel export includes summary and transaction sheets.

Package recipes and stock-aware automatic packages are generated across the selected batch in rounds, so scarce stock is shared evenly instead of being consumed by the first packages. They favor serial numbers with fewer historical deliveries to the destination town. Package batches can optionally designate a store for each town; the store is shown alongside each package until it is supplied, and those packages prioritize numbers less often delivered to that store while spreading numbers across the batch. The package sticker print preview can optionally include the designated store's name. When creating a delivery, only ready packages for the selected store's town are offered, ranked by store history. Automatic packages target a chosen unit count and local/foreign mix, can optionally cap copies of each item per package, and fill as much as available stock allows. Manual package edits and delivery records can explicitly override warehouse stock limits; available stock is floored at zero rather than becoming negative.

The **Towns** page includes an assignment matrix showing notebook numbers across towns, filterable by collection. Its balancing preview adds assignments until each town has about 60% of the catalog, preserves existing assignments, and distributes additional assignments as evenly as possible across notebook numbers.

Quantity-entry grids display the stock limit as a labeled badge separate from the selected quantity field.

In a new sales report, select a delivery to load its remaining quantities, adjust them to the items and amounts actually sold, then save. This supports partial sales of a delivery, including a single item from a package. Earlier sales and returns without a delivery link are attributed to the oldest deliveries first; saved delivery-based reports retain their delivery link so remaining quantities stay accurate.

The sales reports list shows each sold item, its sold quantity, and the quantities attributed to each source delivery with that delivery's date. New reports save a per-item delivery allocation using the actual prices and remaining quantities; historical reports without recorded delivery allocations are clearly marked as not recorded.

Delivery selection keeps every ready package available, including packages assigned to another town; same-town packages are ranked first for recommendations. Supply values are calculated from notebook quantities at the shared notebook price, plus each other product's quantity at its own price, not package-size tiers.

Notebook collections can use numeric identifiers or single-letter identifiers, so lettered collections such as Joker (A–P) participate in catalog, stock, packaging, and store workflows.

Store records include contact email and an optional business registration number (ח.פ.), editable from the store form and visible in the store list and detail page.

### Move Hosted Data to Desktop

1. Publish these repository changes to Base44, then open the updated hosted app while online and choose **Export backup** from the sidebar.
2. Open the desktop app and choose **Import backup**.
3. Import replaces all desktop records. The desktop welcome video is bundled with the app and is not part of the backup.

The hosted and desktop apps keep separate data after migration; changes do not sync between them. Product file links remain links and may require internet when opened.

## Prerequisites

1. Clone the repository using the project's Git URL.
2. Navigate to the project directory.
3. Install dependencies: `npm install`.
4. Install the Base44 CLI: `npm install -g base44@latest`.
5. Install [Deno](https://docs.deno.com/runtime/getting_started/installation/) — the local Base44 backend runs on it.

Run `base44 --help` (or see the [CLI reference](https://docs.base44.com/developers/references/cli/commands/introduction)) for the full command surface.

## Run Base44 Development Mode

Three commands, from the project root:

```bash
base44 login   # one-time per machine
base44 link    # one-time per clone
base44 dev     # local backend + frontend together
```

Open the frontend URL that `base44 dev` prints (typically `http://localhost:5173`).

Notes:

- **Every fresh clone needs `base44 link`.** It writes `base44/.app.jsonc` (the app-id pointer), which is deliberately gitignored. Your app id is in the Builder URL (`app.base44.com/apps/<id>/...`); `base44 link --help` shows the non-interactive flags.
- **`base44 dev` runs the frontend for you** (via `site.serveCommand` in this repo's `base44/config.jsonc`) — never run `npm run dev` yourself: alone it serves a UI with no backend behind it (`[base44] Proxy not enabled`, every `/api` call fails), and alongside `base44 dev` the second Vite silently takes the next port and you end up looking at the wrong one.
- **The app must be published at least once for the UI to load under `base44 dev`.** The frontend boots by fetching app settings from the hosted app; before the first publish that fails and every page redirects to login. The local API works regardless.
- Entities, functions, and auth run locally — entity data is **in-memory only**, wiped when `base44 dev` restarts. Everything else (Core integrations, OAuth login) is forwarded to your deployed app. Full breakdown: [Local development overview](https://docs.base44.com/developers/backend/overview/local-dev/local-development-overview).

## Frontend Only, Hosted Backend

To work on just the frontend against your app's live hosted backend:

```bash
base44 dev --remote
```

⚠️ In this mode writes go to your app's **production data** — plain `base44 dev` keeps everything local.

## Publish Your Changes

After pushing your changes to git, open the Base44 dashboard and publish the app:

```bash
base44 dashboard open
```

This repo syncs to Base44 through git, so publish from the dashboard rather than `base44 deploy` — a CLI deploy ships your local tree directly, bypassing the sync, and the deployed state silently diverges from the repo.

## Docs & Support

GitHub integration: [https://docs.base44.com/developers/app-code/local-development/github](https://docs.base44.com/developers/app-code/local-development/github)

Local development: [https://docs.base44.com/developers/backend/overview/local-dev/local-development-overview](https://docs.base44.com/developers/backend/overview/local-dev/local-development-overview)

Support: [https://app.base44.com/support](https://app.base44.com/support)

## Documents (delivery notes, invoices, receipts)

Open **Documents** in the app. Configure business details, logo, VAT (none / added / included), notes and layout in Settings. Local styling applies to the app preview; the YPAY account controls business identity and layout on official PDFs.
- YPAY: enter the YPAY `client_id` and `client_secret` in Settings (desktop only). Use YPAY sandbox credentials first; YPAY determines the environment from the credentials. Documents are created digitally signed through the YPAY v2 API. Tax invoice (106) or transaction invoice (104) is configurable in app settings; the products and per-store prices come from the app. YPAY assigns the official document number. A returned PDF is stored locally, and linked receipts are linked to their source invoice in YPAY. YPAY account settings control the official document's business identity and layout; local styling is for the in-app preview.
- Gmail: sending is a separate manual action from the Documents list. Messages go through Gmail SMTP with an app password and attach the YPAY PDF, so they appear in Gmail Sent.
- Offline safety: pending requests are resumed when online. If a YPAY create request loses its response, the app marks it for account verification instead of automatically retrying and risking a duplicate official document. Check YPAY before explicitly confirming a retry.
- Cancel official YPAY documents in your YPAY account; the app's cancel action only cancels local documents that were not issued.
- YPAY API documentation: [v2 API PDF](https://ypay.co.il/assets/files/api/ypay_api_documentation.pdf). The API documentation does not describe submitting withholding tax on receipts; the app blocks non-zero withholding until YPAY confirms the supported field.
- Gmail: use your address and a Google App Password (2-step verification required).
- YPAY and Gmail secrets are encrypted with Electron `safeStorage` in the desktop app's user-data folder; saving is refused if secure storage is unavailable.
