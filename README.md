![PartMatch AI: find the part, know what it costs at your door](public/og.png)

# PartMatch AI

Industrial parts search for maintenance engineers, buyers and repair shops. One search checks Google Shopping in eight countries and eBay, then ranks the offers by what they cost at the buyer's door: price, shipping, duty, customs clearance and tax.

**[Open the showcase](https://partmatch-ai.vercel.app)**, or [go straight to the tour](https://partmatch-ai.vercel.app/?tour). Every feature works right away on sample offers, without an account.

| One search | A whole parts list | The owner's view |
|---|---|---|
| ![The cheapest exact match and the cheapest alternative for a contactor, with every offer below](docs/search.webp) | ![Eight parts, each with its best match and its cheapest alternative, and a total for the list](docs/list.webp) | ![Quote requests, paying customers and searches per day](docs/owner.webp) |

## What it does

- **Search by part number or description.** Recognises part numbers and more than 40 brands, looks for alternatives to OEM numbers, and marks each offer as an exact match, an alternative or one to check.
- **Landed cost on every offer**, for the quantity needed and in the buyer's currency. Each total opens into its lines, and estimates are marked as estimates.
- **Parts lists.** Paste rows from Excel and every line gets its best match and cheapest alternative. Paid plans can export the result as CSV.
- **Photo identification.** Reads a nameplate or a worn part and turns it into a search, using the Claude API.
- **Saved parts and price watch.** Watched parts are checked weekly, with an email when the price drops.
- **Quote requests** with a reference number, an email to you, and a status the customer can follow.
- **Accounts and paid plans** through Stripe.
- **Admin dashboard** at `/admin`: quote requests, customers, search volume, searches that found nothing, and which services are set up.

| | Visitor | Free | Pro | Business |
|---|---|---|---|---|
| Price per month | | $0 | $29 | $99 |
| Searches | 5 a day | 30 a month | 500 a month | 2,500 a month |
| Photo identifications per month | | 3 | 50 | 250 |
| Parts lists | | 1 | 50 | 500 |
| Lines per list | | 5 | 50 | 200 |
| Saved parts | | 10 | 200 | 2,000 |
| Weekly price watches | | | 25 | 200 |
| CSV export | | | Yes | Yes |

Limits are set in [`public/js/shared/plans.js`](public/js/shared/plans.js). The amounts charged are set in Stripe.

## Showcase and live product

The site opens as a showcase. It runs in the visitor's browser and needs no server, database or keys.

- **Made up:** shops, offers, customers and figures. The shop names say so: *Muster*, *Namuna* and *Yangpin* are words for "sample". The answers to the three photos were prepared.
- **Real:** recognising part numbers, matching and ranking offers, and the cost at the door. It is the same code the live product uses.
- **Kept in the visitor's browser:** the lists, saved parts and quote requests they add. **Start over** in the account menu clears them.

The live product is in this repository as well, with accounts, live search, email and payments. To switch it on, follow [LAUNCH.md](LAUNCH.md).

## Run it locally

You need Node 24 (22 also works).

```bash
npm install
npm run dev
```

Open http://localhost:3000 for the showcase.

For the live product, set `SHOWCASE` to `false` in [`public/js/boot.js`](public/js/boot.js). Without any settings it then uses a local database in `.data/` and sample offers. For live offers, copy `.env.example` to `.env` and add your keys.

## How the landed cost is worked out

| Line | Source |
|---|---|
| Listed price | The listing, times the quantity, at the day's exchange rate |
| Shipping | The listing if it says, otherwise an estimate for one small parcel |
| Import duty | The buyer's country, the part category and the country it ships from. US orders also get the additional duties by origin |
| Customs clearance | A flat estimate for international orders |
| Local tax | VAT, GST or sales tax, unless the price already includes it |

What it does not know:

- **The exact duty.** Customs goes by HS code and by where the goods were made. The app goes by category and by where they ship from.
- **Weight and size.** The shipping estimate stays the same for 1 or 100 units, so heavy orders cost more than shown.
- **Duty-free limits, anti-dumping duties, and US Section 232 duties** on steel and aluminium.
- **Local sales tax.** The US uses one average rate for every state.

### Updating the rates

Edit [`public/js/shared/tax-rates.js`](public/js/shared/tax-rates.js), run `npm test`, then commit and deploy. `_updated` says when the file was last reviewed. If you change a US hydraulic rate, the worked example on the home page changes too, and a test will tell you.

## Tests

```bash
npm test
```

The tests need no keys, no network and no database server. To run a file through the production Postgres driver, give it an **empty test database, because the tests delete everything in it**:

```bash
TEST_DATABASE_URL=postgres://localhost/partmatch_test node --test test/search.test.js
```

## Where things are

```
public/            The site: plain HTML, CSS and JavaScript, with no build step
  js/boot.js       Switches between showcase and live product
  js/views/        One file per page
  js/shared/       Used by the site and the API: part numbers, currencies,
                   landed cost, ranking, plans, duty and tax rates
  js/showcase/     Answers the site's requests in the browser, and the tour
server/            The API
  search/          Live offers from Google Shopping and eBay
  config.js        Every setting, read from the environment
  schema.js        Database tables, created and updated automatically
api/index.js       Entry point on Vercel
scripts/dev.js     Local server
vercel.json        Routes, security headers and the daily job
```

The live product runs on Vercel with a Postgres database. The only libraries are `pg`, `stripe`, `@anthropic-ai/sdk` and `@vercel/functions`.

## For Suppliers

Want your company listed in PartMatch AI?

📧 alluvenkat11@gmail.com

## Built By

**Venkata Rao Allu**
Mechanical Engineer + MS Cybersecurity
Rowan University, NJ · Incoming Cyber Analyst @ Velko Systems LLC

With 2+ years sourcing hydraulic and pneumatic parts globally across India, Europe and Southeast Asia — I built the tool I always needed.

🔗 [linkedin.com/in/venkata-rao-allu](https://linkedin.com/in/venkata-rao-allu)
📧 alluvenkat11@gmail.com
🌐 [cadgenie.netlify.app](https://cadgenie.netlify.app)
⚙️ [partmatch-ai.vercel.app](https://partmatch-ai.vercel.app)

## License

MIT — Free to use, share, and contribute.

The IBM Plex fonts in `public/fonts` have their own licence, included in that folder.
