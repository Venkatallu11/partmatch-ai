import { catalog } from "./catalog.js";
import { findParts, quote, csv, amount, importLines } from "./core.js";
const $ = (id) => document.getElementById(id);
const esc = (v) =>
  String(v)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const link = (url, label) =>
  `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)} ↗</a>`;
const key = "pm.rfq.v1";
let items = [],
  notes = "",
  selected = [],
  request,
  notice;
try {
  localStorage.removeItem("partmatch_users");
  localStorage.removeItem("ebay_token");
  sessionStorage.removeItem("partmatch_user");
  const saved = JSON.parse(localStorage.getItem(key));
  if (
    Array.isArray(saved?.items) &&
    saved.items.every(
      (x) =>
        typeof x?.id === "string" &&
        typeof x.link === "string" &&
        Number.isInteger(x.qty) &&
        x.qty > 0 &&
        x.qty <= 999999,
    )
  ) {
    items = saved.items;
    notes = String(saved.notes || "");
  }
} catch {}
function toast(message) {
  $("toast").textContent = message;
  clearTimeout(notice);
  notice = setTimeout(() => ($("toast").textContent = ""), 3000);
}
function save() {
  $("count").textContent = items.length;
  try {
    localStorage.setItem(key, JSON.stringify({ items, notes }));
  } catch {
    toast("Browser storage unavailable. Export before leaving.");
  }
}
$("count").textContent = items.length;
$("balls").innerHTML = Array.from(
  { length: 16 },
  (_, i) =>
    `<circle transform="rotate(${i * 22.5})" cy="-85.5" r="12.7" fill="url(#ball)"/>`,
).join("");
const short = (s) =>
  s.startsWith("Open")
    ? "Open"
    : s.startsWith("Shield")
      ? "Shielded"
      : s.includes("non-contact")
        ? "Non-contact seal"
        : "Contact seal";
for (const s of new Set(catalog.map((p) => p.seal)))
  $("seal").add(new Option(short(s), s));
function add(id, url = "") {
  if (items.some((x) => x.id === id && x.link === url)) return list();
  items.push({ id, link: url, qty: 1 });
  save();
  if ($("modal").open) list();
  else toast("Added to quote list");
}
function addButton(id, url = "") {
  return `<button class="add" data-id="${esc(id)}" data-url="${esc(url)}">+ Quote</button>`;
}
document.addEventListener("click", (e) => {
  const b = e.target.closest(".add");
  if (b) add(b.dataset.id, b.dataset.url);
});
function modal(title, html) {
  $("title").textContent = title;
  $("body").innerHTML = html;
  if (!$("modal").open) $("modal").showModal();
}
$("close").onclick = () => $("modal").close();
const dims = (p) => [p.bore, p.od, p.width].join(" × ");
function compare() {
  const rows = selected.map((id) => catalog.find((p) => p.id === id));
  const fields = [
    ["Bore (mm)", (p) => p.bore],
    ["Outside (mm)", (p) => p.od],
    ["Width (mm)", (p) => p.width],
    ["Closure", (p) => p.seal],
    ["Radial clearance", (p) => p.clearance],
    ["Grease limit (rpm)", (p) => p.rpm],
  ];
  modal(
    "Compare bearings",
    `<p>Differences are highlighted. Check clearance, seals, loads and operating limits with engineering before approving a substitution.</p>
    <div class="scroll"><table><thead><tr><th>NSK</th>${rows.map((p) => "<th>" + link(p.url, p.id) + "</th>").join("")}</tr></thead>
    <tbody>${fields.map(([label, get]) => `<tr class="${new Set(rows.map(get)).size > 1 ? "diff" : ""}"><th>${label}</th>${rows.map((p) => "<td>" + get(p) + "</td>").join("")}</tr>`).join("")}
    <tr><th>Request price</th>${rows.map((p) => "<td>" + addButton("NSK " + p.id, p.url) + "</td>").join("")}</tr></tbody></table></div>
    <p><button id="clear">Clear selection</button></p>`,
  );
  $("clear").onclick = () => {
    selected = [];
    render();
    $("modal").close();
  };
}
$("compare").onclick = compare;
function render() {
  const q = $("q").value.trim();
  const parts = findParts(q, $("seal").value, $("clearance").value);
  $("found").textContent =
    parts.length + (parts.length === 1 ? " bearing" : " bearings");
  $("compare").textContent = "Compare (" + selected.length + ")";
  $("compare").disabled = !selected.length;
  $("parts").innerHTML = parts.length
    ? `<table><thead><tr><th>Pick</th><th>NSK part ↗</th><th>Bore × OD × W (mm)</th><th>Closure</th><th>Clearance</th><th>Grease limit (rpm)</th><th>RFQ</th></tr></thead>
    <tbody>${parts
      .map(
        (
          p,
        ) => `<tr><td><input type="checkbox" aria-label="Compare ${p.id}" value="${p.id}" ${selected.includes(p.id) ? "checked" : ""}></td>
    <td class="part">${link(p.url, p.id)}</td><td data-label="mm">${dims(p)}</td><td data-label="Closure">${short(p.seal)}</td><td data-label="Clearance">${p.clearance}</td><td data-label="Grease rpm">${p.rpm.toLocaleString("en-US")}</td><td>${addButton("NSK " + p.id, p.url)}</td></tr>`,
      )
      .join("")}</tbody></table>`
    : `<div class="panel"><h2>No catalog match</h2><p>Try a number prefix or bore × outside diameter × width in mm. For other brands and part types, search suppliers or add an unverified request.</p><div class="actions"><button id="other">Search suppliers</button>${q ? addButton(q) : ""}</div></div>`;
  if ($("other")) $("other").onclick = () => switchTab(true);
}
$("parts").onchange = (e) => {
  const b = e.target;
  if (b.checked && selected.length === 4) {
    b.checked = false;
    return toast("Compare up to four parts.");
  }
  selected = b.checked
    ? [...selected, b.value]
    : selected.filter((id) => id !== b.value);
  $("compare").textContent = "Compare (" + selected.length + ")";
  $("compare").disabled = !selected.length;
};
function switchTab(live) {
  request?.abort();
  $("local").setAttribute("aria-pressed", !live);
  $("live").setAttribute("aria-pressed", live);
  $("catalog").hidden = live;
  $("suppliers").hidden = !live;
  if (live) suppliers();
  else render();
}
$("local").onclick = () => switchTab(false);
$("live").onclick = () => switchTab(true);
$("market").onchange = () => switchTab(true);
$("search").onsubmit = (e) => {
  e.preventDefault();
  switchTab($("catalog").hidden);
};
$("seal").onchange = $("clearance").onchange = render;
$("q").oninput = () => {
  request?.abort();
  if (!$("catalog").hidden) render();
  else $("offers").textContent = "Press Search to refresh supplier listings.";
};
function quick(q) {
  $("q").value = q;
  $("seal").value = $("clearance").value = "";
  switchTab(false);
}
$("reset").onclick = () => {
  selected = [];
  quick("");
};
document
  .querySelectorAll(".quick button")
  .forEach((b) => (b.onclick = () => quick(b.textContent)));
async function suppliers() {
  const q = $("q").value.trim(),
    market = $("market").value;
  const out = $("offers");
  if (q.length < 2) {
    out.textContent = "Enter at least two characters above and press Search.";
    return;
  }
  const encoded = encodeURIComponent(q);
  out.innerHTML = `<div class="panel"><div class="actions">${link("https://www.google.com/search?tbm=shop&gl=" + market + "&q=" + encoded, "Google Shopping")}${link("https://www.ebay.com/sch/i.html?_nkw=" + encoded, "eBay US")}${addButton(q)}</div><p id="feed">Checking feeds…</p></div>`;
  const feed = $("feed");
  if (market === "us" && /^(NSK )?6205DDU$/i.test(q)) {
    feed.insertAdjacentHTML(
      "beforebegin",
      "<p>" +
        link(
          "https://www.bdiexpress.com/us/en/Categories/Bearings/Ball-Bearings/Single-Row-Ball-Bearings/6205DDU/p/1412886",
          "BDI USA · 6205DDU",
        ) +
        " · Check price and availability with distributor</p>",
    );
  }
  request = new AbortController();
  const signal = request.signal;
  try {
    const res = await fetch("/api/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ q, market }),
      signal,
    });
    const data = await res.json();
    if (signal.aborted) return;
    if (!res.ok) {
      feed.textContent = data.error + " Use the links above.";
      return;
    }
    feed.textContent =
      (data.partial ? "Some feeds failed. " : "") +
      data.items.length +
      " listings · Seller descriptions are unverified.";
    for (const item of data.items) {
      if (!item.link.startsWith("https://")) continue;
      out.insertAdjacentHTML(
        "beforeend",
        `<div class="panel">${link(item.link, item.title)}<div class="actions"><strong>${esc(item.price)}</strong>${esc(item.source)}${addButton(item.title, item.link)}</div></div>`,
      );
    }
  } catch {
    if (!signal.aborted)
      feed.textContent = "Live feeds unavailable. Use the links above.";
  }
}
function list() {
  modal(
    "Quote list",
    `<p class="muted">Saved in this browser only. Review each line before sharing. No request has been sent.</p>
  ${
    items.length
      ? items
          .map(
            (
              x,
              i,
            ) => `<div class="line"><strong>${esc(x.id)} ${x.link.startsWith("https://") ? link(x.link, "Source") : ""}</strong>
    <label>Qty <input type="number" required min="1" max="999999" value="${x.qty}" data-index="${i}"></label>
    <button data-remove="${i}">Remove</button></div>`,
          )
          .join("")
      : "<p>Use + Quote to add catalog parts or supplier listings.</p>"
  }
  <form id="custom" class="actions"><input required maxlength="100" aria-label="Custom part" placeholder="Part or specification"><button>Add line</button></form>
  <details><summary>Paste parts from a spreadsheet</summary>
  <p>Copy two columns (part and quantity) without headers, up to 200 rows. Identical lines are combined. Only exact NSK entries such as NSK 6205DDU get a catalog link.</p>
  <textarea id="bulk" aria-label="Spreadsheet rows" maxlength="24000" placeholder="NSK 6205DDU&#9;4&#10;P553000&#9;10"></textarea>
  <button id="import">Import rows</button><p role="alert" id="issue"></p></details>
  <p><label>Delivery location, required date and notes<textarea maxlength="1600" id="notes" placeholder="Example: Deliver to Hyderabad, India. Include certificates.">${esc(notes)}</textarea></label></p>
  <div class="actions"><button class="primary" id="draft">Review RFQ</button><button id="export">Export CSV</button><button id="wipe">Clear list</button></div>
  <details><summary>Calculate delivered cost for one line</summary>
  <p>Use amounts in one currency for the entire shipment except unit price. Enter 0 only for confirmed zero charges.</p>
  <div class="grid"><label>Currency<select id="currency">${"USD INR EUR GBP AED AUD CNY JPY CAD"
    .split(" ")
    .map((c) => "<option>" + c + "</option>")
    .join("")}</select></label>
  ${["Quantity", "Unit price", "Freight", "Duty & fees", "Tax"].map((v, i) => `<label>${v}<input id="cost${i}" inputmode="decimal" value="${i === 0 ? 1 : ""}"></label>`).join("")}</div><output id="total">Enter all amounts.</output></details>`,
  );
  const body = $("body");
  $("import").onclick = () => {
    try {
      items = importLines($("bulk").value, items);
      save();
      list();
    } catch (error) {
      $("issue").textContent = error.message;
    }
  };
  $("custom").onsubmit = (e) => {
    e.preventDefault();
    const id = e.target.elements[0].value.trim();
    if (id) {
      add(id);
      list();
    }
  };
  body.querySelectorAll("[data-remove]").forEach(
    (b) =>
      (b.onclick = () => {
        items.splice(+b.dataset.remove, 1);
        save();
        list();
      }),
  );
  body.querySelectorAll("[data-index]").forEach(
    (b) =>
      (b.oninput = () => {
        if (b.validity.valid) {
          items[b.dataset.index].qty = b.valueAsNumber;
          save();
        }
        validate();
      }),
  );
  function validate() {
    const invalid =
      !items.length || !!body.querySelector("[data-index]:invalid");
    $("draft").disabled = $("export").disabled = invalid;
    $("import").disabled = $("custom").querySelector("button").disabled =
      !!body.querySelector("[data-index]:invalid");
  }
  validate();
  $("notes").oninput = (e) => {
    notes = e.target.value;
    save();
  };
  $("wipe").onclick = () => {
    if (confirm("Clear all lines and notes?")) {
      items = [];
      notes = "";
      save();
      list();
    }
  };
  $("draft").onclick = () => {
    const text = quote(items, notes);
    modal(
      "Review request",
      `<p>Paste this draft into your email and send it to your chosen supplier.</p><textarea rows="13" readonly id="preview">${esc(text)}</textarea><div class="actions"><button id="back">Back</button><button id="copy" class="primary">Copy request</button></div>`,
    );
    $("back").onclick = list;
    $("copy").onclick = async (e) => {
      try {
        await navigator.clipboard.writeText(text);
        e.target.textContent = "Copied";
      } catch {
        $("preview").select();
        e.target.textContent = "Selected · copy manually";
      }
    };
  };
  $("export").onclick = () => {
    const rows = [
      ["Requested item", "Quantity", "Source", "Notes"],
      ...items.map((x) => [x.id, x.qty, x.link, notes]),
    ];
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob(["\ufeff" + csv(rows)], { type: "text/csv;charset=utf-8" }),
    );
    a.download = "PartMatch-RFQ.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  };
  body.querySelector(".grid").oninput = () => {
    const value = amount(
      ...Array.from({ length: 5 }, (_, i) => $("cost" + i).value),
    );
    $("total").textContent =
      value === null
        ? "Enter a whole quantity, positive unit price and all charges."
        : "Total · " + $("currency").value + " " + value.toFixed(2);
  };
}
$("openList").onclick = list;
render();
