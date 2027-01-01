import { writeCache } from '../cache.js';
import { config } from '../config.js';
import { ebaySite } from '../../public/js/shared/markets.js';
import { parsePrice } from '../../public/js/shared/money.js';

const TIMEOUT_MS = 9_000;
const DAY_MS = 86_400_000;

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

// Every provider returns offers in this shape. Prices stay in the seller's currency.
// `shipping` is what the listing states for delivery to one country, `to`; with `each`
// it is charged per item. `days` and `condition` are null when the listing does not say.
// `kind` is the category that the shop files the offer under, such as "Angle Grinders".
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
      const seller = cleanText(item.source, 80) || 'Unknown seller';
      return offer({
        source: 'google',
        market: market.country,
        shipsFrom: market.country,
        title: item.title,
        seller,
        // Many results come without an address. A search for the shop's listing finds it.
        link: item.link || `https://www.google.com/search?${new URLSearchParams({ q: `${item.title} ${seller}`, gl: market.gl })}`,
        image: item.imageUrl,
        price,
        shipping: /\bfree\b/i.test(item.delivery ?? '') && price ? { amount: 0, currency: price.currency, to: market.country } : null,
        days: null,
        kind: '',
        stars: Number(item.rating) > 0 ? Math.min(5, Number(item.rating)) : null,
        reviews: Number(item.ratingCount) || 0,
        condition: null,
        alternative,
      });
    })
    .filter(Boolean);
}

// ── eBay Browse API ─────────────────────────────────────────────────────────

const EBAY_RESULTS = 200; // the most one call gives, at no extra cost
const NOT_SHIPPED = 9_999; // some sellers ask an absurd delivery price where they do not deliver

/** eBay names conditions in the language of each site, but numbers them the same everywhere. */
function ebayCondition({ conditionId, condition }) {
  const id = Number(conditionId);
  if (id === 1000) return 'New';
  if (id > 1000 && id < 2000) return 'New, open box';
  if (id >= 2000 && id < 3000) return 'Refurbished';
  if (id >= 3000 && id < 7000) return 'Used';
  return cleanText(condition, 40) || null;
}
const isBroken = ({ conditionId, condition }) => Number(conditionId) === 7000 || /\bfor parts\b/i.test(condition ?? '');

/** Days from now until the delivery dates a listing gives. */
function ebayDays({ minEstimatedDeliveryDate: first, maxEstimatedDeliveryDate: last } = {}) {
  const [min, max] = [first, last].map((date) => Math.ceil((Date.parse(date) - Date.now()) / DAY_MS));
  return min > 0 && max >= min && max < 200 ? { min, max } : null;
}

/** eBay takes 100 characters, and reads brackets, stars and quotes as commands. */
function ebayWords(text) {
  const words = text.replace(/[()*"“”]/g, ' ').trim().split(/\s+/);
  while (words.join(' ').length > 100) words.pop();
  return words.join(' ');
}

/** The address of a listing without the search it was found by, so it is the same every time. */
function ebayLink({ itemAffiliateWebUrl, itemWebUrl }) {
  if (itemAffiliateWebUrl || !URL.canParse(itemWebUrl)) return itemAffiliateWebUrl;
  const { origin, pathname, searchParams } = new URL(itemWebUrl);
  const version = searchParams.get('var');
  return `${origin}${pathname}${version ? `?var=${version}` : ''}`;
}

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
  const words = ebayWords(text);
  if (!words) return [];
  const site = ebaySite(buyerCountry);
  const token = await ebayAccessToken();
  const search = (filter) =>
    fetch(
      `https://api.ebay.com/buy/browse/v1/item_summary/search?${new URLSearchParams({ q: words, limit: EBAY_RESULTS, filter })}`,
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

  // With a delivery country, listings state the shipping price to that country.
  let shippedTo = buyerCountry;
  let response = await search(`buyingOptions:{FIXED_PRICE},deliveryCountry:${buyerCountry}`);
  if (response.status === 400) {
    shippedTo = site; // not every eBay site accepts every delivery country
    response = await search('buyingOptions:{FIXED_PRICE}');
  }
  if (!response.ok) throw new Error(`HTTP ${response.status} ${(await response.text()).slice(0, 200)}`);
  const data = await response.json();

  return (Array.isArray(data.itemSummaries) ? data.itemSummaries : [])
    .filter((item) => !isBroken(item) && !(Number(item.shippingOptions?.[0]?.shippingCost?.value) >= NOT_SHIPPED))
    .map((item) => {
      const amount = Number(item.price?.value);
      const [delivery] = item.shippingOptions ?? [];
      const positive = Number(item.seller?.feedbackPercentage);
      return offer({
        source: 'ebay',
        market: 'EBAY',
        shipsFrom: /^[A-Z]{2}$/.test(item.itemLocation?.country ?? '') ? item.itemLocation.country : site,
        title: item.title,
        // eBay requires seller data to be deletable on request. Seller names are
        // left out entirely, so there is never any to delete.
        seller: positive > 0 ? `eBay seller, ${positive}% positive` : 'eBay seller',
        link: ebayLink(item),
        image: item.image?.imageUrl,
        price: amount > 0 ? { amount, currency: item.price.currency } : null,
        shipping: delivery?.shippingCost
          ? { amount: Number(delivery.shippingCost.value), currency: delivery.shippingCost.currency, to: shippedTo, each: true }
          : null,
        days: shippedTo === buyerCountry ? ebayDays(delivery) : null,
        kind: cleanText(item.categories?.[0]?.categoryName, 60), // the narrowest one comes first
        stars: null,
        reviews: 0,
        condition: ebayCondition(item),
        versions: Boolean(item.itemGroupType), // one listing for several sizes or types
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
