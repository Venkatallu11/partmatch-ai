// Photo identification in the showcase: three photos to choose from, with
// answers prepared from them. The live product reads the visitor's own photos.

import { api } from '../api.js';
import { html, paint } from '../html.js';
import { answer } from '../views/identify.js';
import { PHOTOS } from './data.js';

export async function show({ root, query }) {
  paint(
    root,
    html`<div class="stack"><h1>Identify a part from a photo</h1>
        <p class="lede">Choose a photo, as if you had taken it at the machine. The markings are read and turned into a search.</p></div>
      <div class="photos" role="group" aria-label="Photos to try">${PHOTOS.map(
        ({ id, label, alt }) => html`<button type="button" class="photo" value="${id}" aria-pressed="false">
          <img src="/img/photos/${id}.webp" alt="${alt}" width="1200" height="900"><span>${label}</span></button>`,
      )}</div>
      <div class="reading" hidden><div class="reading-photo"></div><section data-result tabindex="-1"></section></div>
      <p class="fineprint">These photos are computer-made, and their answers were prepared for the showcase. In the live product you take your own photo, and AI reads it.</p>`,
  );

  const reading = root.querySelector('.reading');
  const result = root.querySelector('[data-result]');
  let latest;

  const read = async (id) => {
    latest = id;
    const { alt } = PHOTOS.find((photo) => photo.id === id);
    for (const button of root.querySelectorAll('.photo')) button.setAttribute('aria-pressed', String(button.value === id));
    reading.hidden = false;
    reading.classList.add('is-reading');
    paint(reading.firstElementChild, html`<img src="/img/photos/${id}.webp" alt="${alt}" width="1200" height="900">`);
    paint(result, html`<p class="notice" role="status">Reading the photo.</p>`);
    if (reading.getBoundingClientRect().top > innerHeight / 2) reading.scrollIntoView({ behavior: 'smooth', block: 'start' });
    const found = await api('/identify', { method: 'POST', body: { photo: id } });
    if (latest !== id) return;
    reading.classList.remove('is-reading');
    paint(result, answer(found));
  };

  root.addEventListener('click', ({ target }) => {
    const button = target.closest('.photo');
    if (button) read(button.value);
  });
  const chosen = PHOTOS.find(({ id }) => id === query.get('photo'));
  if (chosen) await read(chosen.id);
}
