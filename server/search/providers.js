import { writeCache } from '../cache.js';
import { config } from '../config.js';
import { ebaySite } from '../../public/js/shared/markets.js';
import { parsePrice } from '../../public/js/shared/money.js';

const TIMEOUT_MS = 9_000;

/** Keeps the last failure of each provider for the admin setup page. */
async function reportFailure(provider, error) {
  console.error(`[search] ${provider} failed:`, error.message);
  await writeCache(
    `provider-error:${provider}`,
    { message: String(error.message).slice(0, 300), at: new Date().toISOString() },
    7 * 86_400,
  ).catch(() => {});
}

const webUrl = (value) => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
};

const cleanText = (value, max) =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';

// Every provider returns offers in this shape. Prices stay in the seller's
// currency here, so cached results can be reused for buyers in any country.
function offer(fields) {
  const link = webUrl(fields.link);
  const title = cleanText(fields.title, 300);
  if (!link || !title) return null;
  return { ...fields, link, title, image: webUrl(fields.image) };
}

// ── Google Shopping, through Serper ─────────────────────────────────────────

async function googleShopping({ text, market, alternative }) {
  const response = await fetch('https://google.serper.dev/shopping', {
    method: 'POST',
    headers: { 'x-api-key': config.serperKey, 'content-type': 'application/json' },
    body: JSON.stringify({ q: text, gl: market.gl, hl: market.hl, num: 10 }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} ${(await response.text()).slice(0, 200)}`);
  const data = await response.json();

  return (Array.isArray(data.shopping) ? data.shopping : [])
    .map((item) => {
      const price = parsePrice(item.price, market.currency);
      const delivery = cleanText(item.delivery, 80);
      return offer({
        source: 'google',
        market: market.country,
        shipsFrom: market.country,
        title: item.title,
        seller: cleanText(item.source, 80) || 'Unknown seller',
        link: item.link,
        image: item.imageUrl,
        price,
        // Only trust a delivery price for buyers in the same market.
        localShipping: /\bfree\b/i.test(delivery) && price ? { amount: 0, currency: price.currency } : null,
        delivery: delivery || null,
        stars: Number(item.rating) > 0 ? Math.min(5, Number(item.rating)) : null,
        reviews: Number(item.ratingCount) || 0,
        condition: null,
        alternative,
      });
    })
    .filter(Boolean);
}

// ── eBay Browse API ─────────────────────────────────────────────────────────

let ebayToken = { value: '', expiresAt: 0 };

async function ebayAccessToken() {
  if (ebayToken.expiresAt > Date.now()) return ebayToken.value;
  const credentials = Buffer.from(`${config.ebayClientId}:${config.ebayClientSecret}`).toString('base64');
  const response = await fetch('https://api.ebay.com/identity/v1/oauth2/token', {
    method: 'POST',
    headers: { authorization: `Basic ${credentials}`, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'client_credentials',
      scope: 'https://api.ebay.com/oauth/api_scope',
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`sign-in HTTP ${response.status}`);
  const data = await response.json();
  ebayToken = { value: data.access_token, expiresAt: Date.now() + (data.expires_in - 300) * 1000 };
  return ebayToken.value;
}

async function ebayListings({ text, buyerCountry }) {
  const site = ebaySite(buyerCountry);
  const token = await ebayAccessToken();
  const search = (filter) =>
    fetch(
      `https://api.ebay.com/buy/browse/v1/item_summary/search?${new URLSearchParams({ q: text, limit: '20', filter })}`,
      {
        headers: {
          authorization: `Bearer ${token}`,
          'x-ebay-c-marketplace-id': `EBAY_${site}`,
          ...(config.ebayCampaignId
            ? { 'x-ebay-c-enduserctx': `affiliateCampaignId=${config.ebayCampaignId}` }
            : {}),
        },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      },
    );

  let response = await search(`buyingOptions:{FIXED_PRICE},deliveryCountry:${buyerCountry}`);
  // Not every eBay site accepts every delivery country.
  if (response.status === 400) response = await search('buyingOptions:{FIXED_PRICE}');
  if (!response.ok) throw new Error(`HTTP ${response.status} ${(await response.text()).slice(0, 200)}`);
  const data = await response.json();

  return (Array.isArray(data.itemSummaries) ? data.itemSummaries : [])
    .map((item) => {
      const amount = Number(item.price?.value);
      const shipping = item.shippingOptions?.[0]?.shippingCost;
      const positive = Number(item.seller?.feedbackPercentage);
      return offer({
        source: 'ebay',
        market: 'EBAY',
        shipsFrom: /^[A-Z]{2}$/.test(item.itemLocation?.country ?? '') ? item.itemLocation.country : site,
        title: item.title,
        // eBay requires seller data to be deletable on request. Seller names are
        // left out entirely, so there is never any to delete.
        seller: positive > 0 ? `eBay seller, ${positive}% positive` : 'eBay seller',
        link: item.itemAffiliateWebUrl || item.itemWebUrl,
        image: item.image?.imageUrl,
        price: amount > 0 ? { amount, currency: item.price.currency } : null,
        localShipping:
          site === buyerCountry && shipping?.value !== undefined
            ? { amount: Number(shipping.value), currency: shipping.currency }
            : null,
        delivery: null,
        stars: null,
        reviews: 0,
        condition: cleanText(item.condition, 40) || null,
        alternative: false,
      });
    })
    .filter(Boolean);
}

// ── Running a search ────────────────────────────────────────────────────────

/**
 * Runs each planned request and reports how each one went, so an outage is
 * never mistaken for "nothing found".
 */
export async function runRequests(requests) {
  const failures = new Map();
  const outcomes = await Promise.all(
    requests.map(async (request) => {
      try {
        const offers = request.provider === 'ebay' ? await ebayListings(request) : await googleShopping(request);
        return { request, offers, failed: false };
      } catch (error) {
        failures.set(request.provider, error);
        return { request, offers: [], failed: true };
      }
    }),
  );
  await Promise.all([...failures].map(([provider, error]) => reportFailure(provider, error)));
  return outcomes;
}
