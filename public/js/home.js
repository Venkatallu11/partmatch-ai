// Fills the home page with worked examples. The offers are samples; the ranking
// and the costs come from the same code as every search.

import { api, inShowcase } from './api.js';
import { priceLine } from './chart.js';
import { countryName, local, number, percent, plural } from './format.js';
import { html, paint } from './html.js';
import { costBar, costLegend, costScale, picture } from './offers.js';
import { cheapestOffer } from './shared/rank.js';
import { lineSearch } from './shared/parts.js';
import { sampleResult } from './shared/samples.js';
import { LISTS, PHOTOS, SAVED } from './showcase/data.js';
import { state } from './state.js';

const HERO = { text: 'Siemens 3RT2026-1BB40', name: 'Siemens 3RT2026-1BB40 contactor', image: '/img/parts/contactor.webp' };
const SHOWN = 4;

const calm = matchMedia('(prefers-reduced-motion: reduce)');
const slot = (name) => document.querySelector(`#home [data-example="${name}"]`);

export function startHome() {
  const country = document.querySelector('#home select[name=to]');
  drawRanking(country.value);
  country.addEventListener('change', () => drawRanking(country.value));
  drawExamples();
  if (inShowcase()) drawOwner();
}

// ── One part, four sellers, in two orders ───────────────────────────────────

/** The best offers for the hero part, always including the one with the lowest price tag. */
function heroOffers(country) {
  const { offers, currency } = sampleResult({ text: HERO.text, country });
  const exact = offers.filter(({ match, condition }) => match === 'exact' && !condition);
  const byTag = exact.toSorted((a, b) => a.landed.goods - b.landed.goods);
  const door = exact.slice(0, SHOWN);
  if (!door.includes(byTag[0])) door[SHOWN - 1] = byTag[0];
  return { door, tag: byTag.filter((offer) => door.includes(offer)), currency, total: offers.length };
}

let introTimer;

function drawRanking(country) {
  const { door, tag, currency, total } = heroOffers(country);
  const scale = costScale(door);
  const card = slot('ranking');
  clearTimeout(introTimer);

  const row = ({ id, seller, shipsFrom, landed }) => html`<li data-id="${id}">
    <p class="rank-who"><strong>${countryName(shipsFrom)}</strong><span>${seller}</span></p>
    <p class="rank-price"></p>
    <div class="rank-bar">${costBar(landed, scale, currency)}</div></li>`;
  paint(
    card,
    html`<div class="rank-head">${picture(HERO.image, 'picture-large')}
        <div><h2>One part, four sellers</h2><p>${HERO.name}, delivered to ${countryName(country)}</p></div></div>
      <div class="switcher" role="group" aria-label="Order of the offers">
        <button type="button" value="tag">By price tag</button><button type="button" value="door">By cost at your door</button></div>
      <ol class="rank-rows">${tag.map(row)}</ol>
      <p class="rank-note" role="status"></p>
      ${costLegend()}
      <p class="rank-foot"><span>Sample offers, real calculation</span><a href="/search?${new URLSearchParams({ q: HERO.text, to: country })}">See all ${number(total)} offers</a></p>`,
  );

  const list = card.querySelector('ol');
  const rows = new Map([...list.children].map((element) => [element.dataset.id, element]));
  const order = (by) => {
    const atDoor = by === 'door';
    const before = new Map([...rows.values()].map((element) => [element, element.offsetTop]));
    for (const { id, landed } of atDoor ? door : tag) {
      const element = rows.get(id);
      list.append(element);
      element.classList.toggle('is-first', id === (atDoor ? door : tag)[0].id);
      element.querySelector('.rank-price').textContent = local(atDoor ? landed.total : landed.goods, currency);
      element.querySelector('.cost-bar').style.clipPath = `inset(0 ${atDoor ? 0 : 100 - (landed.goods / landed.total) * 100}% 0 0 round 0 4px 4px 0)`;
    }
    for (const [element, top] of before) {
      const moved = top - element.offsetTop;
      if (moved && !calm.matches) {
        element.animate([{ transform: `translateY(${moved}px)` }, { transform: 'none' }], { duration: 700, easing: 'cubic-bezier(0.3, 0.7, 0.2, 1)' });
      }
    }
    for (const button of card.querySelectorAll('.switcher button')) button.setAttribute('aria-pressed', String(button.value === by));
    card.querySelector('.rank-note').textContent = note(atDoor, door, tag, currency);
  };

  card.querySelector('.switcher').onclick = ({ target }) => {
    if (!target.value) return;
    clearTimeout(introTimer);
    order(target.value);
  };
  if (calm.matches) return order('door');
  order('tag');
  // Shows the price tags first, then what they turn into. Starts once the card is in view.
  new IntersectionObserver((entries, observer) => {
    if (!entries.some(({ isIntersecting }) => isIntersecting)) return;
    observer.disconnect();
    introTimer = setTimeout(() => card.contains(list) && order('door'), 1800);
  }, { threshold: 0.5 }).observe(card);
}

function note(atDoor, door, [lowest], currency) {
  const from = countryName(lowest.shipsFrom);
  if (!atDoor) return `The offer from ${from} looks cheapest.`;
  const extra = lowest.landed.total - door[0].landed.total;
  return extra > 0
    ? `With shipping, duty and tax, the one from ${from} costs ${local(extra, currency)} more.`
    : `The one from ${from} is still cheapest, but costs ${local(lowest.landed.total, currency)} at your door.`;
}

// ── What each feature gives back ────────────────────────────────────────────

function drawExamples() {
  const { country } = state;

  const [{ lines }] = LISTS;
  const priced = lines.slice(0, 5).map(([part, description, quantity]) => {
    const result = sampleResult({ text: lineSearch({ part, description }), country, quantity });
    return { part, quantity, best: result.best, cheapest: cheapestOffer(result), currency: result.currency };
  });
  const { currency } = priced[0];
  const sum = (offer) => priced.reduce((total, line) => total + line[offer].landed.total, 0);
  const [best, cheapest] = [sum('best'), sum('cheapest')];
  paint(
    slot('list'),
    html`<table class="mini"><thead><tr><th scope="col">Part</th><th scope="col" class="right">Best match</th><th scope="col" class="right">Cheapest</th></tr></thead>
      <tbody>${priced.map(
        (line) => html`<tr><td><div class="mini-part">${picture(line.best.image, 'picture-small')}<span>${line.part}<small>${plural(line.quantity, 'piece')}</small></span></div></td>
          <td class="right num">${local(line.best.landed.total, currency)}</td><td class="right num">${local(line.cheapest.landed.total, currency)}</td></tr>`,
      )}</tbody>
      <tfoot><tr><th scope="row">Total delivered</th><td class="right num">${local(best, currency)}</td><td class="right num"><strong>${local(cheapest, currency)}</strong></td></tr></tfoot></table>`,
  );

  const [{ id, answer }] = PHOTOS;
  paint(
    slot('photo'),
    html`<img class="mini-photo" src="/img/photos/${id}.webp" alt="" width="1200" height="900" loading="lazy">
      <dl class="mini-facts"><div><dt>Part</dt><dd>${answer.partType}</dd></div><div><dt>Number</dt><dd class="pn">${answer.partNumber}</dd></div></dl>`,
  );

  const [{ query, weeks }] = SAVED;
  const today = cheapestOffer(sampleResult({ text: query, country })).landed.total;
  const week = (index) => new Date(Date.now() - (weeks.length - 1 - index) * 7 * 86_400_000);
  paint(
    slot('price'),
    html`<div class="mini-price"><p><strong>${query}</strong><span class="figure">${local(today, currency)}</span><span class="tag tag-exact">Down ${percent(1 - 1 / weeks[0])}</span></p>
      ${priceLine(weeks.map((share, index) => ({ at: week(index), usd: today * share })), currency, { width: 340, height: 120 })}</div>`,
  );

  paint(
    slot('quote'),
    html`<div class="mini-quote"><p><span class="tag tag-emergency">Machine down</span></p><p><strong>Hydraulic pump for a kiln thrust roller</strong></p>
      <p class="soft small">The nameplate is unreadable. Flange is SAE B, two bolts, 22.2 mm keyed shaft.</p>
      <ol class="steps"><li class="is-done">Received</li><li class="is-done">In progress</li><li>Quoted</li><li>Ordered</li></ol></div>`,
  );
}

/** What the person running the site sees. */
async function drawOwner() {
  const { totals, days } = await api('/admin/overview');
  const top = Math.max(...days.map(({ searches }) => searches));
  paint(
    slot('owner'),
    html`<div class="mini-owner"><div class="mini-figures">
        <p><span class="figure">${number(totals.new_leads)}</span><span class="soft small">quote requests</span></p>
        <p><span class="figure">${number(totals.searches)}</span><span class="soft small">searches in 30 days</span></p></div>
      <svg class="mini-columns" viewBox="0 0 300 80" preserveAspectRatio="none">${days.map(({ searches }, index) => html`<rect x="${index * 10 + 1}" y="${80 - (searches / top) * 80}" width="8" height="${(searches / top) * 80}"/>`)}</svg></div>`,
  );
}
