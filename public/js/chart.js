// Small charts drawn as SVG. Every one has its numbers in text or a table nearby.
import { date, local } from './format.js';
import { html, paint } from './html.js';

/** The shape of a price over time, with today's price marked. Each week tells its price on hover. */
export function priceLine(history, currency, { width = 210, height = 60 } = {}) {
  const inset = 7;
  const prices = history.map(({ usd }) => usd);
  const low = Math.min(...prices);
  // Small wobbles should look small, so the range is never less than a tenth of the price.
  const range = Math.max(Math.max(...prices) - low, low / 10);
  const step = (width - 2 * inset) / Math.max(prices.length - 1, 1);
  const x = (index) => (inset + index * step).toFixed(1);
  const y = (usd) => (height - inset - ((usd - low) / range) * (height - 2 * inset)).toFixed(1);
  const line = prices.map((usd, index) => `${x(index)},${y(usd)}`).join(' ');
  const last = prices.length - 1;
  return html`<svg class="spark" viewBox="0 0 ${width} ${height}" role="img" aria-label="Landed cost went from ${local(prices[0], currency)} to ${local(prices[last], currency)}">
    <polygon points="${x(0)},${height} ${line} ${x(last)},${height}"/><polyline points="${line}"/><circle cx="${x(last)}" cy="${y(prices[last])}" r="5"/>
    ${history.map(({ at, usd }, index) => html`<rect x="${x(index - 0.5)}" width="${step.toFixed(1)}" height="${height}"><title>${date(at)}: ${local(usd, currency)}</title></rect>`)}</svg>`;
}

/** A bar under a table's row, to compare rows at a glance. */
export const shareBar = (share) => html`<svg class="share" height="4" aria-hidden="true"><rect width="${share * 100}%" height="4" rx="2"/></svg>`;

/** Rounds an axis up to a number that is easy to read, and whose half is whole. */
function axisTop(highest) {
  if (highest <= 4) return 4;
  const power = 10 ** Math.floor(Math.log10(highest));
  return [1, 1.2, 1.6, 2, 3, 4, 6, 8, 10].map((step) => Math.round(step * power)).find((top) => top >= highest && top % 2 === 0);
}

/**
 * Columns over time. `points` is [{ label, value, text }], where text is what
 * screen readers say. Works with a pointer, touch and the keyboard, and is
 * redrawn when its width changes so the labels keep their size.
 */
export function columnChart(element, points, { label }) {
  const [height, left, bottom] = [220, 44, 26];
  const top = axisTop(Math.max(...points.map(({ value }) => value)));
  const plot = height - bottom - 8;
  const y = (value) => 8 + plot * (1 - value / top);
  let width = 0;
  let slot = 0;

  paint(element, html`<div></div><p class="tip" hidden><strong></strong><span></span></p>`);
  const tip = element.querySelector('.tip');

  const draw = () => {
    if (!element.clientWidth || element.clientWidth === width) return;
    width = element.clientWidth;
    slot = (width - left) / points.length;
    const bar = Math.max(2, Math.min(24, slot - 2));
    const labelEvery = Math.ceil(points.length / Math.max(2, Math.floor((width - left) / 90)));

    const column = ({ value, text }, index) => {
      const x = left + index * slot + (slot - bar) / 2;
      const tall = (value / top) * plot;
      const r = Math.min(4, tall, bar / 2);
      // Rounded at the value, square on the baseline.
      return html`<rect class="slot" data-index="${index}" x="${left + index * slot}" y="8" width="${slot}" height="${plot}" tabindex="${index === points.length - 1 ? 0 : -1}" role="img" aria-label="${text}"/>
        ${value > 0 && html`<path class="bar" pointer-events="none" d="M${x},${8 + plot}v${-(tall - r)}q0,${-r} ${r},${-r}h${bar - 2 * r}q${r},0 ${r},${r}v${tall - r}z"/>`}`;
    };

    paint(
      element.firstElementChild,
      html`<svg width="${width}" height="${height}" role="group" aria-label="${label}">
        ${[1, 0.5].map((share) => html`<line class="grid" x1="${left}" x2="${width}" y1="${y(top * share)}" y2="${y(top * share)}"/>`)}
        ${[1, 0.5, 0].map((share) => html`<text x="${left - 8}" y="${y(top * share) + 4}" text-anchor="end">${(top * share).toLocaleString()}</text>`)}
        ${points.map(column)}
        <line class="base" x1="${left}" x2="${width}" y1="${8 + plot}" y2="${8 + plot}"/>
        ${points.map((point, index) => (points.length - 1 - index) % labelEvery === 0 && html`<text x="${index === points.length - 1 ? width : left + (index + 0.5) * slot}" y="${height - 6}" text-anchor="${index === points.length - 1 ? 'end' : 'middle'}">${point.label}</text>`)}
      </svg>`,
    );
  };

  const showTip = (target) => {
    if (!target?.matches?.('.slot')) return;
    const index = Number(target.dataset.index);
    tip.querySelector('strong').textContent = points[index].value.toLocaleString();
    tip.querySelector('span').textContent = points[index].label;
    tip.hidden = false;
    const half = tip.offsetWidth / 2;
    tip.style.left = `${Math.min(Math.max(left + (index + 0.5) * slot, half), width - half)}px`;
    tip.style.top = `${y(points[index].value)}px`;
  };
  const hideTip = () => (tip.hidden = true);
  element.addEventListener('pointerover', ({ target }) => showTip(target));
  element.addEventListener('pointerleave', hideTip);
  element.addEventListener('focusin', ({ target }) => showTip(target));
  element.addEventListener('focusout', hideTip);
  // One tab stop for the chart; the arrow keys move along it.
  element.addEventListener('keydown', (event) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    const next = step && element.querySelector(`.slot[data-index="${Number(event.target.dataset.index) + step}"]`);
    if (!next) return;
    event.preventDefault();
    event.target.tabIndex = -1;
    next.tabIndex = 0;
    next.focus();
  });
  new ResizeObserver(draw).observe(element);
}
