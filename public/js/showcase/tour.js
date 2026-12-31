// Walks a visitor through the showcase, one feature at a time.

import { html, paint } from '../html.js';
import { go, here } from '../router.js';

const SEARCH = '/search?q=Siemens+3RT2026-1BB40&qty=2';

const STEPS = [
  {
    path: SEARCH,
    target: '.answer',
    title: 'One search, two answers',
    text: 'The cheapest exact match and the cheapest alternative, from sellers in eight countries, for the quantity you need.',
  },
  {
    path: SEARCH,
    target: '.offers .offer',
    open: '.offers .cost',
    title: 'Every total can be checked',
    text: 'Goods, shipping, duty, customs and tax are listed for each offer, in your currency. Estimates are marked.',
  },
  {
    path: '/lists/shutdown',
    target: '[data-summary]',
    title: 'A whole parts list at once',
    text: 'Paste a list from Excel and every line is priced, with a total for the best matches and one for the cheapest offers.',
  },
  {
    path: '/identify?photo=bearing',
    target: '[data-result]',
    title: 'No part number? A photo will do',
    text: 'The markings on the part are read and turned into a search.',
  },
  {
    path: '/saved',
    target: '.saved',
    title: 'Parts you buy again',
    text: 'Watched parts are checked every week. When a price drops, the buyer gets an email.',
  },
  {
    path: '/quotes?part=Slewing+ring+for+a+20+tonne+excavator&qty=1',
    target: '[data-form]',
    title: 'Hard to find? Ask for a quote',
    text: "Try sending this one. It arrives in the owner's view, and nothing leaves your browser.",
  },
  {
    path: '/admin?tab=overview',
    target: '.tiles',
    title: "The owner's view",
    text: 'Requests, customers, and what buyers searched for without finding it. That is where the next sale is.',
  },
];

let bar = null;
let current = 0;

export function startTour() {
  if (!bar) {
    bar = document.createElement('section');
    bar.className = 'tour';
    bar.setAttribute('aria-label', 'Tour');
    bar.addEventListener('click', ({ target }) => {
      if (target.matches('[data-step]')) showStep(current + Number(target.dataset.step));
      if (target.matches('[data-end]')) endTour();
    });
    document.body.append(bar);
    document.documentElement.classList.add('has-tour');
  }
  return showStep(0);
}

function endTour() {
  bar.remove();
  bar = null;
  document.documentElement.classList.remove('has-tour');
  unmark();
}

const unmark = () => document.querySelector('.tour-target')?.classList.remove('tour-target');

async function showStep(index) {
  current = index;
  const step = STEPS[index];
  const last = index === STEPS.length - 1;
  paint(
    bar,
    html`<div class="tour-text" role="status"><p class="small">Step ${index + 1} of ${STEPS.length}</p><h2>${step.title}</h2><p>${step.text}</p></div>
      <div class="row">${index > 0 && html`<button type="button" class="btn btn-on-navy" data-step="-1">Back</button>`}
        ${last ? html`<button type="button" class="btn btn-mint" data-end>Finish</button>` : html`<button type="button" class="btn btn-mint" data-step="1">Next</button>`}
        ${!last && html`<button type="button" class="link" data-end>End tour</button>`}</div>`,
  );
  unmark();
  if (here() !== step.path) await go(step.path);
  if (!bar || current !== index) return;

  // Opening a page moves the focus to its heading. Bring it back for the next step.
  bar.querySelector('.btn-mint').focus({ preventScroll: true });
  if (step.open) document.querySelector(step.open).open = true;
  const target = document.querySelector(step.target);
  if (!target) return;
  target.classList.add('tour-target');
  const { top } = target.getBoundingClientRect();
  if (top < 0 || top > innerHeight * 0.35) scrollBy({ top: top - 96, behavior: 'smooth' });
}
