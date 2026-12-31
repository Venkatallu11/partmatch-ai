# Launch checklist

The site is online as a showcase with sample offers, and needs nothing from this list. Follow it when you want real offers, accounts and payments.

Steps 1 to 4 turn the showcase into the live product. Everything after that can wait. Keep to the order: the live product reads its keys and data from settings, so they have to be there before you switch the showcase off.

## Try it first

In `public/js/boot.js`, change `const SHOWCASE = true;` to `false`. On your computer, `npm install` and `npm run dev` then start the live product at http://localhost:3000 with sample offers. It needs no keys.

To try it online, deploy that change from its own branch as a preview on Vercel, with two settings: a `DATABASE_URL` of its own and `DEMO_MODE` set to `1`.

## 1. Create new keys

Do not reuse any key or password from the first version of the site. Create new ones and delete the old ones. Search on the old version stops as soon as its Serper key is deleted.

- [ ] **Serper**, for the search: a new key at [serper.dev](https://serper.dev).
- [ ] **Resend**, for email: an account and a key at [resend.com](https://resend.com).
- [ ] **eBay:** at [developer.ebay.com/my/keys](https://developer.ebay.com/my/keys), rotate the production Cert ID (the client secret).
- [ ] **Exchange rates:** delete the old key at [exchangerate-api.com](https://www.exchangerate-api.com). The app works without one.

## 2. Create a database

- [ ] In your Vercel project, open **Storage** and create a **Neon** Postgres database. For the region, choose **Washington, D.C.**, where the site runs: it cannot be changed later. If you are asked for **Credential Types**, keep **Long-lived secrets**.
- [ ] Connect it to this project for **Production** only. Preview is ticked as well at first: untick it, so test versions cannot touch customer data.

Vercel adds `DATABASE_URL` by itself. The tables are created on the first request.

## 3. Add the settings

In Vercel, under **Settings > Environment Variables**, for Production:

| Setting | Value |
|---|---|
| `SERPER_API_KEY` | The new Serper key |
| `RESEND_API_KEY` | The Resend key |
| `EMAIL_FROM` | `onboarding@resend.dev` to begin with |
| `ADMIN_EMAILS` | The address of your Resend account |
| `APP_URL` | `https://partmatch-ai.vercel.app`, or your own domain |

`onboarding@resend.dev` only delivers to the address of your Resend account. That is enough for quote requests to reach you and for you to open `/admin`. Customers can sign up and search, but not reset a forgotten password until you have done the first point of step 5.

## 4. Go live and check

- [ ] In `public/js/boot.js`, change `const SHOWCASE = true;` to `false`, and merge that into `main`.
- [ ] In Vercel, open **Settings > Git** and connect this repository, with `main` as the production branch. If it is not in the list, allow the Vercel app to see it on GitHub. Until it is connected, merging does not change the live site.
- [ ] Open **Deployments > Create Deployment** and choose `main`. After that, every change on `main` goes live by itself.
- [ ] Open `/api/health`. It should say `{"ok":true}`.
- [ ] Search for `SKF 6205-2RS`. Offers should link to real shops.
- [ ] Sign up with the address in `ADMIN_EMAILS` and confirm it from the email. `/admin` now opens. Its **Setup** tab shows what is still missing.
- [ ] Send yourself a quote request and check that the email arrives.

To go back to the previous version, open **Deployments**, then the **⋮** menu next to it, and choose **Instant Rollback**.

## 5. Add the rest

Redeploy after changing a setting. [`.env.example`](.env.example) lists all of them.

- [ ] **Email to customers.** Verify a domain you own at Resend, then set `EMAIL_FROM` to an address on it. This turns on password resets, address confirmation and price alerts for customers.
- [ ] **eBay offers.** Set `EBAY_CLIENT_ID` to your App ID and `EBAY_CLIENT_SECRET` to the new Cert ID. Choose a verification token of 32 to 80 letters, digits, `_` or `-`, and set it as `EBAY_VERIFICATION_TOKEN`. After redeploying, enter the same token in the eBay developer portal under **Alerts & Notifications**, save, and send a test notification.
- [ ] **Weekly price checks.** Set `CRON_SECRET` to any long random text.
- [ ] **Contact address.** Set `CONTACT_EMAIL` to the address customers may see.

If you move to your own domain later, change `APP_URL` and enter the new endpoint address at eBay on the same day.

## 6. Take payments

Try this in a Stripe **sandbox** first, on a preview deployment with **its own database**. Test customers and live customers must not share one.

- [ ] In Stripe, create two products with a monthly price: Pro and Business. The site shows the amounts you set there.
- [ ] Add a webhook for `https://YOUR-SITE/api/stripe-webhook` with these events:
      `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`
- [ ] Under **Billing > Customer portal**, allow customers to cancel and to switch between the two products.
- [ ] Add `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_PRO` and `STRIPE_PRICE_BUSINESS` (the two that start with `price_`), and redeploy.
- [ ] Buy a plan with the test card `4242 4242 4242 4242`, switch plans, then cancel. The account page should follow each step.
- [ ] Repeat with live keys and one real payment, and refund it.

The checkout does not add sales tax, VAT or GST to the subscription. Ask an accountant where you have to charge it.

## 7. Turn on photo identification

- [ ] Create a key at [platform.claude.com](https://platform.claude.com) and set a monthly spending limit there.
- [ ] Add `ANTHROPIC_API_KEY` and `ANTHROPIC_MODEL`. Choose a current model that accepts images. The menu item appears once both are set.

## 8. Before you charge anyone

- [ ] **Vercel plan.** The Hobby plan is for non-commercial use only. Selling needs Pro.
- [ ] **Provider terms.** Check that your Serper and eBay agreements allow showing their results in a paid product.
- [ ] **Duty and tax figures.** The additional US duties in `public/js/shared/tax-rates.js` were checked in December 2026. For goods from the United Arab Emirates the sources disagree: the Federal Register notice says 12.5%, which the app uses, and one law firm lists 10%. The base duties, the figures for other countries and the shipping estimates come from the first version of the site and have not been checked.
- [ ] **Terms and privacy pages.** They describe what the software does. Have a lawyer review them, and add your business name and address.
- [ ] **Licence.** This repository is public under the MIT licence, so anyone may copy and sell the code. If you do not want that, make it private and change the licence.

## Running it

**Daily costs are capped.** A new search uses 8 Serper calls, or 10 for a part number. Repeating it within six hours is free. `DAILY_API_CALL_LIMIT` (2,000 by default) stops free usage when it is reached, and paying customers at three times that. The **Overview** tab shows how much of it is used.

**Look at "Searches without offers"** in the same tab. It is a list of what buyers want and could not find.

**If something breaks,** open the project's **Logs** in Vercel. Messages start with the area, such as `[billing]` or `[price-watch]`.
