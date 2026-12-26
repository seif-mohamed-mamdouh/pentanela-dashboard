# Pentanela vendor workspace

Angular 22 + Tailwind CSS 4 frontend, redesigned using the supplied Pentanela logo. The actual source is in D:\Pentanela\Frontend\Pentanela-dashboard-phase1.

## Run

Use a Node version compatible with the package.json engines. Verified here with Node 26.13.0.

```sh
npm ci
npm start
```

npm start serves HTTPS using a local development certificate. npm run start:http is available for local UI tests. The existing proxy.conf.json sends /api requests to https://Pentanela.runasp.net. Real authentication against a Secure cookie should use HTTPS. Tests intercept all API calls and do not contact that server.

## Build and test

```sh
npm run build:production
npx playwright install chromium
npm test
```

The production build is written to dist/Pentanela/browser. The Playwright suite covers navigation, filters, pagination, account context, login/logout, errors, empty/loading states, admin route restrictions, mobile focus trapping, reduced motion, responsive layout, and axe accessibility checks. Fixtures live only under tests/. Screenshots and HTML test results are local test artifacts, not production assets.

## Implemented

- Fixed desktop navigation and accessible mobile drawer.
- Reusable top message area through core/state/notice.service.ts.
- Branded sign-in, overview, account directory, and application configuration.
- Vendor creation, editing, deletion, token exchange tests, and masked credential inspection.
- Product creation, details, confirmed deletion, server search, status filtering, and pagination.
- Administrator Amazon listings at `/listings`, including SKU lookup, filtered search, product type definitions and schema links. Open a saved product to look up its SKU in the corresponding vendor account.
- Listing creation and replacement, individual attribute edits and confirmed deletion. A new preview is required after draft changes. Amazon acceptance means processing has started. Refresh the SKU to check the result.
- Catalog searches, ASIN lookups and older Excel imports follow server-issued price rechecks and merge updated prices by ASIN.
- Amazon purchase order sync by creation or change date, per-line acknowledgments and transaction status.
- Administrators can read live Amazon purchase orders and status by eight-character order number without changing saved orders.
- Daily warehouse and cross-marketplace inventory comparisons, including missing and unavailable stock.
- Hourly below-cost sales alerts and administrator-managed ASIN unit costs.
- Direct Fulfillment and Retail Procurement invoice submissions, credit notes and linked corrections. Retail users can load a JSON export, review its documents and reopen just the skipped inputs after submission.
- Amazon invoice history, remittances, deductions, missing-invoice checks and India customer invoice PDFs.
- Excel and JSON product batches, template downloads, batch details, item errors, and status refresh.
- Application credential settings, CSV/JSON profile imports, partial import results, and token validation.
- Admin and Agent roles, assigned catalog and invoice workflows, account grants, and self-service password changes.
- Same-origin API access, in-memory account context, and no browser persistence of credentials.
- Company-wide overview for administrators and assigned-account totals for agents.

The workspace follows the API contracts in the companion Pentanella.WebApi project. Agents select from their assigned accounts. Administrators manage Amazon profiles, create team members and grant catalog or invoice access.

## Code map

- src/styles.css: Tailwind import, OKLCH tokens, shared components, responsive rules.
- src/app/layout/shell.component.ts: sidebar, drawer, top bar, account selector, messages.
- src/app/features/: route-level views.
- src/app/core/: typed HTTP models, services, session guards, and memory state.
- src/app/shared/icon.component.ts: consistent SVG icon set.
- PRODUCT.md / DESIGN.md: product context and design decisions.
- tests/: isolated browser fixtures and end-to-end checks.

## Deployment

Serve Angular and /api behind the same HTTPS origin. Configure /api routing before SPA fallback. The backend must enforce authorization, antiforgery, secure sessions, safe errors, and trusted proxy settings. Move Swagger away from the public application root or restrict its access.

The logo is preserved as uploaded. Its artwork spells Pentanela; existing application copy retains Pentanela.

## Integration checks

The listing, product type and live order screens require the companion backend routes from `ec52631` and Amazon authorization for the chosen vendor. Run `npm test -- tests/amazon-listings.spec.ts` for the mocked workflows. Use an authorized test account to check live permissions before publishing changes.

Browser tests intercept API calls, including every mutation. They verify request bodies, multipart field names, template downloads, conflict recovery, deletion confirmation, secret-preserving account updates, Amazon acknowledgment states, inventory report polling, sales costs, both invoice workflows, finance pagination, profile import results, session expiry, account changes, and desktop/mobile accessibility. No live business records are created by the suite. A separate unauthenticated connectivity check confirmed HTTP 401 from the hosted session endpoint and through the development proxy; authenticated live workflows require a real employee session.
