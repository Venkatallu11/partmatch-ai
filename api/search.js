const locales = {
  us: "en",
  in: "en",
  cn: "zh-cn",
  gb: "en",
  de: "de",
  ae: "en",
  au: "en",
  jp: "ja",
};
let token;
async function request(url, options) {
  const response = await fetch(url, {
    ...options,
    signal: AbortSignal.timeout(4200),
  });
  if (!response.ok) throw Error("Supplier unavailable");
  return response.json();
}
async function ebay(q) {
  if (!token || token.until < Date.now()) {
    const auth = Buffer.from(
      process.env.EBAY_CLIENT_ID + ":" + process.env.EBAY_CLIENT_SECRET,
    ).toString("base64");
    const data = await request(
      "https://api.ebay.com/identity/v1/oauth2/token",
      {
        method: "POST",
        headers: {
          Authorization: "Basic " + auth,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({
          grant_type: "client_credentials",
          scope: "https://api.ebay.com/oauth/api_scope",
        }),
      },
    );
    if (!data.access_token) throw Error();
    token = {
      value: data.access_token,
      until: Date.now() + (data.expires_in - 120) * 1000,
    };
  }
  const data = await request(
    "https://api.ebay.com/buy/browse/v1/item_summary/search?limit=15&q=" +
      encodeURIComponent(q),
    { headers: { Authorization: "Bearer " + token.value } },
  );
  return (data.itemSummaries || []).map((x) => ({
    title: x.title,
    link: x.itemWebUrl,
    source: "eBay · " + (x.seller?.username || "seller"),
    price: x.price ? x.price.currency + " " + x.price.value : "",
  }));
}
async function shopping(q, gl) {
  const data = await request("https://google.serper.dev/shopping", {
    method: "POST",
    headers: {
      "X-API-KEY": process.env.SERPER_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ q, gl, hl: locales[gl], num: 10 }),
  });
  if (!Array.isArray(data.shopping)) throw Error();
  return data.shopping;
}
export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST")
    return res.status(405).json({ error: "POST required" });
  const { q, market } = req.body || {};
  if (
    typeof q !== "string" ||
    q.trim().length < 2 ||
    q.length > 100 ||
    typeof market !== "string" ||
    !Object.hasOwn(locales, market)
  )
    return res.status(400).json({ error: "Check query and market" });
  if (process.env.ENABLE_SUPPLIER_FEEDS !== "true") return res.status(503).json({error:"No live feed enabled."});
  const sources = [];
  if (process.env.SERPER_KEY) sources.push(shopping(q, market));
  if (
    market === "us" &&
    process.env.EBAY_CLIENT_ID &&
    process.env.EBAY_CLIENT_SECRET
  )
    sources.push(ebay(q));
  if (!sources.length)
    return res
      .status(503)
      .json({ error: "No live feed configured for this market." });
  const results = await Promise.allSettled(sources);
  const failures = results.filter((x) => x.status === "rejected").length;
  if (failures === sources.length)
    return res
      .status(502)
      .json({ error: "Supplier feeds unavailable. Try again later." });
  const links = new Set(),
    items = [];
  for (const row of results.flatMap((r) => r.value || [])) {
    if (
      !row?.title ||
      typeof row.link !== "string" ||
      !row.link.startsWith("https://") ||
      links.has(row.link)
    )
      continue;
    links.add(row.link);
    items.push({
      title: String(row.title).slice(0, 200),
      link: row.link,
      source: String(row.source || "Seller").slice(0, 80),
      price: String(row.price || "Price on request").slice(0, 60),
    });
  }
  return res.status(200).json({ items, partial: failures > 0 });
}
