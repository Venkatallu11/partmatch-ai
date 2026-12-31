# Launch checklist

Do steps 1 to 3 **before** the new version goes live. It reads its keys and data from settings that do not exist yet. Without them, search and the eBay endpoint stop working.

## Try it first

On your computer, `npm install` and `npm run dev` start the whole site at http://localhost:3000 with sample offers. It needs no keys.

To try it online, deploy the branch as a preview on Vercel with two settings: a `DATABASE_URL` of its own and `DEMO_MODE` set to `1`.

## 1. Create new keys

Do not reuse any key or password from the first version of the site. Create new ones and delete the old ones.

- [ ] **Serper:** a new key at [serper.dev](https://serper.dev).
- [ ] **eBay:** at [developer.ebay.com/my/keys](https://developer.ebay.com/my/keys), rotate the production Cert ID (the client secret).
- [ ] **Exchange rates:** delete the old key at [exchangerate-api.com](https://www.exchangerate-api.com). The app works without one.
- [ ] **eBay verification token:** choose a new one, 32 to 80 letters, digits, `_` or `-`. You need it in steps 3 and 4.

## 2. Create a database

- [ ] In your Vercel project, open **Storage** and add a **Neon** Postgres database. Connect it to **Production** only, so preview versions cannot touch customer data.

Vercel adds `DATABASE_URL` by itself. The tables are created on the first request.

## 3. Add the settings

In Vercel, under **Settings > Environment Variables**, for Production:

| Setting | Value |
|---|---|
| `APP_URL` | `https://partmatch-ai.vercel.app`, or your own domain |
| `SERPER_API_KEY` | The new Serper key |
| `EBAY_CLIENT_ID`, `EBAY_CLIENT_SECRET` | Your eBay App ID and the new Cert ID |
| `EBAY_VERIFICATION_TOKEN` | The token you chose in step 1 |
| `RESEND_API_KEY`, `EMAIL_FROM` | From [resend.com](https://resend.com), see below |
| `ADMIN_EMAILS` | Your own address |
| `CONTACT_EMAIL` | The address customers may see |
| `CRON_SECRET` | Any long random text, for the weekly price checks |

**About email.** Resend only delivers to customers once you have verified a domain you own. Until then, set `EMAIL_FROM` to `onboarding@resend.dev`: it delivers to the address of your Resend account and nobody else, which is enough to set yourself up as admin.

[`.env.example`](.env.example) lists every setting, including the optional ones.

## 4. Go live and check

- [ ] Merge into `main`, if that has not been done yet.
- [ ] In Vercel, open **Settings > Git** and connect this repository, with `main` as the production branch. In December 2026 the live site was not deployed from GitHub, so merging alone does not change it.
- [ ] Deploy `main`: **Deployments > Create Deployment**. After that, every change on `main` goes live by itself.
- [ ] Open `/api/health`. It should say `{"ok":true}`.
- [ ] Search for `SKF 6205-2RS`. Offers should link to real shops.
- [ ] Sign up with the address in `ADMIN_EMAILS` and confirm it from the email. `/admin` now opens. Its **Setup** tab shows what is still missing.
- [ ] In the eBay developer portal, under **Alerts & Notifications**, enter the new verification token, save, and send a test notification.
- [ ] Send yourself a quote request and check that the email arrives.

If you move to your own domain later, change `APP_URL` and enter the new endpoint address at eBay on the same day.

## 5. Take payments

Try this in a Stripe **sandbox** first, on a preview deployment with **its own database**. Test customers and live customers must not share one.

- [ ] In Stripe, create two products with a monthly price: Pro and Business. The site shows the amounts you set there.
- [ ] Add a webhook for `https://YOUR-SITE/api/stripe-webhook` with these events:
      `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`
- [ ] Under **Billing > Customer portal**, allow customers to cancel and to switch between the two products.
- [ ] Add `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_PRO` and `STRIPE_PRICE_BUSINESS` (the two that start with `price_`), and redeploy.
- [ ] Buy a plan with the test card `4242 4242 4242 4242`, switch plans, then cancel. The account page should follow each step.
- [ ] Repeat with live keys and one real payment, and refund it.

The checkout does not add sales tax, VAT or GST to the subscription. Ask an accountant where you have to charge it.

## 6. Turn on photo identification

- [ ] Create a key at [platform.claude.com](https://platform.claude.com) and set a monthly spending limit there.
- [ ] Add `ANTHROPIC_API_KEY` and `ANTHROPIC_MODEL`. Choose a current model that accepts images. The menu item appears once both are set.

## 7. Before you charge anyone

- [ ] **Vercel plan.** The Hobby plan is for non-commercial use only. Selling needs Pro.
- [ ] **Provider terms.** Check that your Serper and eBay agreements allow showing their results in a paid product.
- [ ] **Duty and tax figures.** The additional US duties in `tax-rates.json` were checked in December 2026. For goods from the United Arab Emirates the sources disagree: the Federal Register notice says 12.5%, which the app uses, and one law firm lists 10%. The base duties, the figures for other countries and the shipping estimates come from the first version of the site and have not been checked.
- [ ] **Terms and privacy pages.** They describe what the software does. Have a lawyer review them, and add your business name and address.
- [ ] **Licence.** This repository is public under the MIT licence, so anyone may copy and sell the code. If you do not want that, make it private and change the licence.

## Running it

**Daily costs are capped.** A new search uses 8 Serper calls, or 10 for a part number. Repeating it within six hours is free. `DAILY_API_CALL_LIMIT` (2,000 by default) stops free usage when it is reached, and paying customers at three times that. The **Overview** tab shows how much of it is used.

**Look at "Searches without offers"** in the same tab. It is a list of what buyers want and could not find.

**If something breaks,** open the project's **Logs** in Vercel. Messages start with the area, such as `[billing]` or `[price-watch]`.
