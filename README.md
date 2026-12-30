# PartMatch AI | Sourcing workspace

A buyer can compare bearing specifications and turn a parts list into a request for quotation (RFQ). No account, database or provider credentials are needed for catalog use.

## Try a real case

1. Search for 25 × 52 × 15. These are bore, outside diameter and width in mm.
2. Pick 6205DDU and 6205DDUC3, then Compare. Their clearances are CN and C3. Add 6205ZZ to see a different closure and grease speed limit.
3. Click an identifier to check the manufacturer's data. Compare up to four records, including records across searches. Reset clears the selection.
4. Use + Quote or paste two columns from a spreadsheet into Quote list. Use part and whole quantity, without headers. Identical descriptions with the same source combine on import. Check every line. Review and copy the request or download a CSV. Nothing is sent automatically.
5. For a different product, enter a description or number such as P553000 and choose Supplier search. External search links work without feeds. Check price, currency, stock, condition and fit with the supplier.

## Coverage and data handling

- The 39 records in public/catalog.js are a small manually checked subset of [NSK engineering](https://www.nsk.com/engineering/6205ddu-apn.html). Each record links to its own source. Product designations and dimensions are search keys. Prefix results include variants. There is no automated interchange approval or trained model.
- Quote lines and notes persist on this browser profile until cleared. Use Clear list on shared devices. Catalog search stays local. Supplier searches send the query and region to the API and enabled providers. External links open third-party sites.
- Cost calculation uses one currency and one line. Quantity times unit price plus shipment freight, duty/fees and tax. Enter all amounts explicitly. No exchange rates or tariff assumptions. Legacy tax-rates.json is retained outside the web root for reference only.
- This pilot replaces browser-only sign-in/admin pages and removes legacy browser account and eBay token caches on load. Legacy history and lead records are not imported. It replaces automatic global search and price rankings with one region at a time. There is no team sync, supplier onboarding, automatic email delivery or purchasing.

## Local checks

Use Node 22 or newer. Run npm start and visit http://127.0.0.1:4123/ from this machine. Run npm test in another terminal. Tests mock all supplier requests. For the browser smoke test install Python Playwright, set CHROME to a local Chromium executable and run python tests/browser.py with the local server running and feeds disabled.

## Vercel rollout

Use the repository root, static output public and functions under api. Check /, /app.js, /api/search and /api/ebay-notify on a preview before promoting.

1. Revoke and replace previously exposed provider credentials and the notification verification token. Removing values from the latest code does not remove historical copies. Review provider usage and restrict old deployments.
2. Configure EBAY_VERIFICATION_TOKEN and EBAY_ENDPOINT for the exact registered notification URL and revalidate it. Notification POSTs are acknowledged without persisting a body.
3. Set a deployment-level rate limit for POST /api/search and provider spending limits before enabling third-party calls. Configure SERPER_KEY and/or EBAY_CLIENT_ID plus EBAY_CLIENT_SECRET as server environment variables only. Set ENABLE_SUPPLIER_FEEDS=true only when ready. eBay is scoped to the US tab. One search may use both providers. The public API has no built-in per-user quota.
4. Verify with newly issued credentials in staging. Confirm disabled, partial, empty and failure states. Check live regional coverage, distributor links and current data rights before broader commercial use.
