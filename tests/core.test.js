import test from "node:test";
import assert from "node:assert/strict";
import { catalog } from "../public/catalog.js";
import { findParts, amount, quote, csv } from "../public/core.js";
import search from "../api/search.js";
import notify from "../api/ebay-notify.js";
test("all NSK IDs resolve first and link to their own record", () => {
  assert.equal(new Set(catalog.map((p) => p.id)).size, 39);
  for (const p of catalog) {
    assert.equal(findParts("NSK " + p.id + " bearing")[0], p);
    assert.ok(p.url.endsWith("/" + p.id.toLowerCase() + "-apn.html"));
    assert.ok(p.bore < p.od && p.width > 0 && p.rpm > 0);
  }
});
test("dimension matches retain clearance and speed differences", () => {
  const parts = findParts("25 mm × 52 mm × 15 mm");
  assert.equal(parts.length, 5);
  assert.equal(findParts("25x52x15", "", "C3")[0].id, "6205DDUC3");
  assert.equal(findParts("6205-DDU")[0].rpm, 9000);
  assert.equal(findParts("6205ZZ")[0].rpm, 15000);
  for (const q of ["25x52x16", "P553000", "SKF 6205", "6205DDUC4"])
    assert.deepEqual(findParts(q), []);
});
test("cost in minor units, incomplete inputs rejected", () => {
  assert.equal(amount("7", "12.10", "1", "0", "10"), 95.7);
  for (const price of ["", "0", "-1", "2e5", "1.123"])
    assert.equal(amount("1", price, "0", "0", "0"), null);
});
test("RFQ quantities, links and CSV quoting", () => {
  assert.match(
    quote([{ id: "AA", qty: 6, link: "https://example.org" }], "notes"),
    /Qty 6.*example.org.*notes/s,
  );
  assert.equal(csv([["=1", "  +12", 'x,"y']]), '"\'=1","\'  +12","x,""y"');
});
function response() {
  return {
    setHeader() {},
    status(code) {
      this.code = code;
      return this;
    },
    json(body) {
      this.body = body;
    },
  };
}
async function run(market = "us", q = "6205") {
  const res = response();
  await search({ body: { market, q }, method: "POST" }, res);
  return res;
}
test("validation, configuration and supplier failure modes", async (t) => {
  for (const key of ["SERPER_KEY", "EBAY_CLIENT_ID", "EBAY_CLIENT_SECRET"])
    delete process.env[key];
  assert.equal((await run("constructor")).code, 400);
  assert.equal((await run("us", " ")).code, 400);
  assert.equal((await run()).code, 503);
  process.env.ENABLE_SUPPLIER_FEEDS = "true";
  process.env.SERPER_KEY = "mock";
  const fetch = t.mock.method(globalThis, "fetch", async () => ({ ok: false }));
  assert.equal((await run()).code, 502);
  process.env.EBAY_CLIENT_ID = "mock";
  process.env.EBAY_CLIENT_SECRET = "mock";
  const item = { title: "6205DDU", link: "https://example.com" };
  fetch.mock.mockImplementation(async (url) =>
    url.includes("serper")
      ? Response.json({
          shopping: [item, item, { ...item, link: "javascript:void(0)" }],
        })
      : { ok: false },
  );
  const res = await run();
  assert.equal(res.body.items.length, 1);
  assert.equal(res.body.partial, true);
  fetch.mock.mockImplementation(async (url) =>
    Response.json(
      url.includes("oauth2")
        ? { access_token: "fake", expires_in: 300 }
        : url.includes("serper")
          ? { shopping: [] }
          : {
              itemSummaries: [
                {
                  title: "bearing",
                  itemWebUrl: item.link,
                  price: { currency: "CAD", value: "25" },
                },
              ],
            },
    ),
  );
  assert.equal((await run()).body.items[0].price, "CAD 25");
});
test("notification configuration required", () => {
  delete process.env.EBAY_VERIFICATION_TOKEN;
  const res = response();
  notify({ method: "GET", query: { challenge_code: "sample" } }, res);
  assert.equal(res.code, 503);
});
import { importLines } from "../public/core.js";
test("bulk lines only link exact manufacturer IDs and merge duplicate quantities atomically", () => {
  const rows = importLines("NSK 6205DDU\t5\r\n6205\t2\n6205\t1", []);
  assert.equal(rows[1].qty, 3);
  assert.equal(rows[1].link, "");
  assert.equal(rows[0].link, catalog[0].url);
  assert.throws(() => importLines("6205\t2\nmissing\t0", rows), /Row 2/);
  assert.equal(rows[1].qty, 3);
});
