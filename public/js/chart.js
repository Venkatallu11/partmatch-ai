// Small charts drawn as SVG. Every one has its numbers in text or a table nearby.
import { html, paint } from './html.js';

/** The shape of a price over time, with today's price marked. */
export function sparkline(values, label) {
  const [width, height, inset] = [150, 44, 6];
  const low = Math.min(...values);
  const range = Math.max(...values) - low;
  const x = (index) => inset + (index / Math.max(values.length - 1, 1)) * (width - 2 * inset);
  const y = (value) => (range ? height - inset - ((value - low) / range) * (height - 2 * inset) : height / 2);
  const points = values.map((value, index) => `${x(index).toFixed(1)},${y(value).toFixed(1)}`);
  const [endX, endY] = points.at(-1).split(',');
  return html`<svg class="spark" viewBox="0 0 ${width} ${height}" role="img" aria-label="${label}">
    <polyline points="${points.join(' ')}"/><circle cx="${endX}" cy="${endY}" r="5"/></svg>`;
}

/** Rounds an axis up to 1, 2 or 5 times a power of ten. */
function axisTop(highest) {
  if (highest <= 4) return 4;
  const power = 10 ** Math.floor(Math.log10(highest));
  return [1, 2, 4, 5, 10].map((step) => step * power).find((top) => top >= highest);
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
