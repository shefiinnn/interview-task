# Basketwise

Basketwise is a quick-commerce price comparison and multi-vendor grocery marketplace. The take-home demo includes nine grocery products, comparison offers for three platforms, two approved vendors, and a pending vendor application.

## Run the demo

Use Python 3.12+ and Node.js 22.12+. The commands below use PowerShell from the project directory. For macOS or Linux, use `.venv/bin/python` and `npm`.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
Copy-Item .env.example .env
npm.cmd --prefix frontend ci
npm.cmd --prefix frontend run build
.\.venv\Scripts\python.exe manage.py migrate
.\.venv\Scripts\python.exe manage.py seed_demo
.\.venv\Scripts\python.exe manage.py runserver 127.0.0.1:8000
```

Open [Basketwise](http://127.0.0.1:8000/compare). The app uses SQLite by default for local setup. To use PostgreSQL, uncomment the five `POSTGRES_*` settings in `.env`, run `docker compose up -d db`, then run migrations and the seed command against that database. You can also point those settings to an existing PostgreSQL server. To work on React with hot reload, keep Django running and use `npm.cmd --prefix frontend run dev`. Vite proxies API and admin requests to port 8000.

### Demo accounts

Open **Account → Demo accounts** and choose a role, or sign in manually with the password `BasketwiseDemo2026!`.

| Role | Username |
| --- | --- |
| Shopper | `shopper` |
| Greenleaf Grocers | `greenleaf` |
| The Pantry Co. | `pantry` |
| Pending vendor | `morning` |
| Administrator | `demo-admin` |

Demo accounts and checkout are available in demo mode. Use sample addresses. Checkout records a simulated payment. Product photos are generated illustrations of the groceries and use generic packaging.

## Review walkthrough

1. **Compare.** Use PIN `560001`. Search **Amul Milk** and compare Blinkit at ₹34, Zepto at ₹32, and the synthetic Instamart offer at ₹35. Set a maximum price of ₹31 to check the empty state. Clear filters and sort by lowest price. Compare Fortune Sunflower Oil to see how an out-of-stock offer is displayed.
2. **Refresh.** Run `manage.py refresh_prices` and use **Reload prices** to pull the persisted results. The fixture observation times are rounded to the minute, so a repeat run within a minute reuses the same observation keys. A non-demo PIN has no fixture coverage.
3. **Shop.** Sign in as the shopper. Add Amul Milk from Greenleaf Grocers and Tata Salt from The Pantry Co. Place a demo order and view the two vendor sections in **My orders**.
4. **Fulfil.** Sign in as Greenleaf Grocers. Open **Vendor desk → Customer orders** and move that vendor's portion to Processing. Sign in as the shopper and confirm the order history reflects the change.
5. **Approve and publish.** Register a vendor and see the pending state. Sign in as the administrator and open **Admin → Vendors** to approve or reject the application. The approved account can create a product or use a shared catalog entry, update price and stock, and remove a listing.
6. **Manage the catalog.** In **Admin → Products**, create, edit, archive, or restore a product. In **Admin → Categories**, create, rename, or delete an empty category. Move products to another category before deleting one in use.

## Architecture

React and Django share an origin when serving the production build. The browser uses Django sessions and CSRF tokens. Django REST Framework validates requests. Authorization and ownership checks in Django scope customer and vendor actions. The Basketwise admin workspace uses staff-only APIs.

```mermaid
erDiagram
    USER ||--o| VENDOR : owns
    USER ||--o{ ORDER : places
    CATEGORY ||--o{ PRODUCT : classifies
    VENDOR ||--o{ LISTING : sells
    PRODUCT ||--o{ LISTING : describes
    LISTING ||--|| INVENTORY : tracks
    PLATFORM ||--o{ PLATFORM_PRODUCT : publishes
    PRODUCT ||--o{ PLATFORM_PRODUCT : matches
    PLATFORM_PRODUCT ||--o{ PRODUCT_PRICE : observes
    PLATFORM ||--o{ IMPORT_RUN : logs
    ORDER ||--o{ VENDOR_ORDER : groups
    VENDOR ||--o{ VENDOR_ORDER : fulfils
    VENDOR_ORDER ||--o{ ORDER_ITEM : contains
    LISTING ||--o{ ORDER_ITEM : references
    ORDER ||--|| PAYMENT : records
    VENDOR_ORDER ||--|| COMMISSION : records
```

- **Comparison** selects one latest offer per platform, canonical product, and PIN. An approved observation takes precedence over sample data for the same product and platform. The displayed best price excludes out-of-stock and unknown-stock offers. Stale approved observations carry a timestamp and a Stale label. The price range filters the best in-stock offer for each product.
- **Checkout** uses integer paise. The server verifies the expected unit prices, locks listings and inventory, and writes order groups, item snapshots, the payment record, and stock changes atomically. The per-customer idempotency key and payload hash guard retries; a price or inventory conflict returns HTTP 409. Purchases use marketplace listings.
- **Fulfilment** progresses from Placed to Processing, Shipped, and Delivered per vendor. Checkout calculates a 10% sample commission per vendor order, rounded to the nearest paise, and stores the net payable. Settlement is recorded as pending in the demo. Live payouts would require a payment provider, idempotent webhook reconciliation, and refund adjustments.

### API map

| Route | Methods | Access |
| --- | --- | --- |
| `/api/compare/` | GET | Public. Supports `q`, `pin`, `category`, `min_price`, `max_price`, `sort` |
| `/api/categories/`, `/api/products/`, `/api/products/{id}/` | GET | Public. Product list supports `q` and `category` |
| `/api/auth/session/` | GET | Session state and CSRF token |
| `/api/auth/login/`, `/api/auth/register/`, `/api/auth/logout/` | POST | CSRF required. Login expects username and password. Registration also expects name and optionally store |
| `/api/checkout/`, `/api/orders/` | POST, GET respectively | Signed-in customer. Checkout expects recipient, address, pin, idempotency_key, and items with listing_id, quantity, unit_price |
| `/api/vendor/application/` | POST | Signed-in shopper. Expects store |
| `/api/vendor/catalog/` | GET | Approved vendor |
| `/api/vendor/listings/`, `/api/vendor/listings/{id}/` | GET/POST, PATCH/DELETE respectively | Approved vendor. Writes are scoped to the owning vendor |
| `/api/vendor/orders/`, `/api/vendor/orders/{id}/status/` | GET, PATCH respectively | Approved vendor. Status update expects status and applies to the vendor's own group |
| `/admin/` | Basketwise admin workspace | Staff |
| `/api/admin/vendors/`, `/api/admin/vendors/{id}/` | GET, PATCH respectively | Staff. Review pending applications with `status=approved` or `status=rejected` |
| `/api/admin/products/`, `/api/admin/products/{id}/` | GET/POST, PATCH respectively | Staff. Create and edit catalog products or set `active` to archive/restore |
| `/api/admin/categories/`, `/api/admin/categories/{id}/` | GET/POST, PATCH/DELETE respectively | Staff. Only empty categories can be deleted |

For a request outside the web app, keep the cookies from `GET /api/auth/session/` and send its `csrf` response as `X-CSRFToken` on mutations. Login rotates the token. API prices are integers in paise.

## Data sources and scheduling

The sample Blinkit and Zepto comparison prices for the five specified products are from the assessment. Remaining offers, stock, delivery estimates, and discounts are synthetic. Approved integrations can consume provider-authorized JSON exports, a documented HTTPS JSON feed, or an HTML snapshot supplied with permission. The live adapter has no configured provider access in the demo.

```powershell
# Repeatable fixture refresh
.\.venv\Scripts\python.exe manage.py refresh_prices
# Provider-authorized normalized export
.\.venv\Scripts\python.exe manage.py refresh_prices --platform blinkit --json-file .\approved-export.json
# Configured provider feed
.\.venv\Scripts\python.exe manage.py refresh_prices --platform zepto --approved-url
```

The normalized JSON export is an array. The HTTPS adapter expects an object with an `items` array and a same-origin `next` link or null. Configure `BASKETWISE_FEED_URL` and, if required, `BASKETWISE_FEED_TOKEN` in the job environment. The demo seeds its platform records. For a new provider, create its record through `manage.py shell` using `market.models.Platform`. A row has this shape:

```json
{
  "sku": "partner-sku-001",
  "name": "Amul Milk",
  "brand": "Amul",
  "pack": "500 ml",
  "pin": "560001",
  "price": 3400,
  "mrp": 3600,
  "available": true,
  "eta_minutes": 11,
  "observed_at": "2025-01-01T05:30:00Z"
}
```

Optional fields include `variant`, `barcode`, and an HTTPS `image` URL. For a saved HTML export, use `--html-file`. The sample parser reads elements marked `data-offer` with matching `data-*` attributes, such as `data-sku` and `data-observed-at`. Confirmed SKU mappings are reused. For new SKUs, the importer checks barcode, then exact normalized name, brand, variant, and pack. Leftover SKUs are recorded in the import run for review.

Schedule the same refresh command through Windows Task Scheduler or a hosted scheduled job per approved feed. Set the interval to the provider's quota and observation cadence. The importer stops on 429, records any `Retry-After` value, and preserves the previous observations. Configure the scheduler to honor that retry window. Review failed refreshes through the job output or the `market.models.ImportRun` records in `manage.py shell`.

## Tests

```powershell
.\.venv\Scripts\python.exe manage.py test
.\.venv\Scripts\python.exe manage.py makemigrations --check --dry-run
npm.cmd --prefix frontend run build
# With the seeded local server running and Google Chrome installed
$env:PLAYWRIGHT_CHANNEL = "chrome"
npm.cmd --prefix frontend run test:e2e
```

Run the Django suite on PostgreSQL to include the concurrent checkout test. With bundled Chromium instead of Chrome, run `npx playwright install chromium` from `frontend` and leave `PLAYWRIGHT_CHANNEL` unset. The browser tests create demo orders and vendor accounts, so point them at a disposable seeded database.

## Deploy

The Vercel deployment uses two Hobby projects from the same repository.

| Project | Git root | Public site |
| --- | --- | --- |
| `basketwise-compare` | `frontend` | [Task 1 · Compare prices](https://basketwise-compare.vercel.app) |
| `basketwise-marketplace` | Repository root | [Task 2 · Multi-vendor marketplace](https://basketwise-marketplace.vercel.app) |

The comparison site forwards the public categories and compare requests to the marketplace's Django API. Product-level Shop links open the marketplace with that product already entered in search. The marketplace links back to the comparison site and handles sessions, checkout, vendor listings, and admin on its own origin.

Set the comparison project's production variables `VITE_BASKETWISE_SITE=compare` and `VITE_MARKETPLACE_URL` to the marketplace URL. In the marketplace project, set `VITE_BASKETWISE_SITE=marketplace`, `VITE_COMPARE_URL`, `DATABASE_URL` for a dedicated PostgreSQL database, `DJANGO_DEBUG=0`, `DJANGO_SECRET_KEY`, `DJANGO_ALLOWED_HOSTS`, and `DJANGO_CSRF_TRUSTED_ORIGINS`. For the interview demo, set `BASKETWISE_DEMO_MODE=1` and a private `BASKETWISE_ADMIN_PASSWORD` before the first deploy. The build applies migrations and seeds the catalog. The hosted demo supports simulated orders and self-registration. The shared local demo passwords and shortcut sign-ins are disabled on Vercel.

### Self-hosting

Build the React bundle, install the Python dependencies, set PostgreSQL and Django environment variables, run `manage.py migrate` and `manage.py collectstatic --noinput`, then start `waitress-serve --listen=127.0.0.1:8000 basketwise.wsgi:application` behind a same-origin HTTPS reverse proxy. Set `DJANGO_DEBUG=0`, use a generated `DJANGO_SECRET_KEY`, restrict `DJANGO_ALLOWED_HOSTS`, and set `DJANGO_CSRF_TRUSTED_ORIGINS` to the HTTPS origin. Set appropriate proxy headers at the trusted ingress. Use a private assessment environment if you enable demo mode and seed the shared credentials. A normal deployment leaves `BASKETWISE_DEMO_MODE` disabled and does not seed demo accounts. Run `manage.py check --deploy` with the target environment settings.

## AI-assisted development example

Codex drafted the ingestion pipeline, then reviewed the matching rules. The first implementation stripped punctuation before parsing quantities, which misread `0.5 L`. The correction preserves the decimal point, converts through `Decimal`, and asserts that `0.5 L` matches `500 ml` while `5 L` stays separate. The tests also verify that an unmatched provider SKU does not attach a price to the wrong product.
