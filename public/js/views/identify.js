import { api, inShowcase } from '../api.js';
import { number, plural } from '../format.js';
import { html, paint } from '../html.js';
import { shrinkPhoto, toBase64 } from '../image.js';
import { setTitle, showError } from '../router.js';
import { refreshMe, state } from '../state.js';
import { formEnd, onSubmit, searchForm } from '../ui.js';

const CONFIDENCE = {
  high: 'We are confident about this match.',
  medium: 'This is a likely match. Check it before you order.',
  low: 'This is a best guess. Check it carefully before you order.',
};

export async function show({ root, query }) {
  setTitle('Identify a part');
  if (inShowcase()) return (await import('../showcase/photos.js')).show({ root, query });
  const { features } = state.config;
  if (!features.identify) {
    paint(
      root,
      html`<div class="narrow stack"><h1>Identify a part from a photo</h1>
        <p class="lede">Photo identification is not switched on yet.${features.quotes && ' You can describe the part in a quote request and we will identify it for you.'}</p>
        <div class="row">${features.quotes && html`<a class="btn" href="/quotes">Request a quote</a>`}<a class="btn btn-quiet" href="/search">Search parts</a></div></div>`,
    );
    return;
  }

  const intro = html`<h1>Identify a part from a photo</h1>
    <p class="lede">Take a clear photo of the part, its label or any stamped numbers. We read the markings and suggest what to search for.</p>`;
  if (!state.user) {
    paint(
      root,
      html`<div class="narrow stack">${intro}<div class="row"><a class="btn" href="/signup?next=/identify">Create a free account</a><a class="btn btn-quiet" href="/login?next=/identify">Log in</a></div></div>`,
    );
    return;
  }

  paint(
    root,
    html`<div class="narrow stack-lg"><div class="stack">${intro}</div>
      <form class="stack">
        <label class="drop"><span data-photo class="stack"><strong>Choose or take a photo</strong><span class="soft">You can also drop one here. JPEG, PNG or WebP.</span></span>
          <input class="visually-hidden" type="file" accept="image/jpeg,image/png,image/webp"></label>
        <label class="field"><span>What do you know about it? <span class="optional">optional</span></span><textarea class="input" name="description" maxlength="1000"></textarea>
          <span class="hint">Which machine it came from, sizes you measured, or letters you can read.</span></label>
        ${formEnd('Identify part')}
        <p class="soft small"><span data-left>${left()}</span> The photo is sent to our AI provider to be read, and we do not keep it.</p>
      </form>
      <section data-result tabindex="-1"></section></div>`,
  );
  wire(root);
}

function left() {
  const { used, limit } = state.user.photos;
  return `${number(Math.max(limit - used, 0))} of ${plural(limit, 'identification')} left this month.`;
}

function wire(root) {
  const form = root.querySelector('form');
  const input = form.querySelector('[type=file]');
  const drop = form.querySelector('.drop');
  const result = root.querySelector('[data-result]');
  let photo = null;

  const choose = async (file) => {
    if (!file) return;
    try {
      photo = await shrinkPhoto(file);
    } catch (error) {
      photo = null;
      return showError(result, error, { retry: () => input.click() });
    }
    result.replaceChildren();
    const image = new Image();
    image.src = URL.createObjectURL(photo);
    image.alt = 'Your photo';
    image.onload = () => URL.revokeObjectURL(image.src);
    form.querySelector('[data-photo]').replaceChildren(image, 'Choose a different photo');
  };
  input.addEventListener('change', () => choose(input.files[0]));
  drop.addEventListener('dragover', (event) => {
    event.preventDefault();
    drop.classList.add('is-over');
  });
  drop.addEventListener('dragleave', () => drop.classList.remove('is-over'));
  drop.addEventListener('drop', (event) => {
    event.preventDefault();
    drop.classList.remove('is-over');
    choose(event.dataTransfer.files[0]);
  });

  onSubmit(form, async ({ description }) => {
    paint(result, html`<p class="notice" role="status">Reading the photo. This can take up to a minute.</p>`);
    try {
      const found = await api('/identify', { method: 'POST', body: { description, ...(photo ? { image: await toBase64(photo) } : {}) } });
      paint(result, answer(found));
      result.focus({ preventScroll: true });
      result.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (error) {
      result.replaceChildren();
      throw error;
    }
    await refreshMe();
    root.querySelector('[data-left]').textContent = left();
  });
}

export function answer({ isPart, partType, brand, partNumber, specifications, searchQuery, confidence, advice }) {
  if (!isPart) {
    return html`<div class="notice notice-amber">That does not look like a machine part. Try a closer photo of the part, its label or its markings.</div>`;
  }
  const fact = (label, value) => value && html`<dt>${label}</dt><dd>${value}</dd>`;
  return html`<div class="panel stack"><h2>${partType ?? 'Part'}</h2>
    <p class="${confidence !== 'high' && 'estimate'}">${CONFIDENCE[confidence]}</p>
    <dl class="facts">${fact('Brand', brand)}${fact('Part number', partNumber && html`<span class="pn">${partNumber}</span>`)}
      ${specifications.map(({ name, value }) => fact(name, value))}</dl>
    ${advice && html`<p class="notice">${advice}</p>`}
    ${searchQuery ? html`<p class="soft">Correct the search below if you can see something we missed.</p>${searchForm({ q: searchQuery })}` : html`<p>There is not enough to search for yet. Add a clearer photo or more details above.</p>`}
  </div>`;
}
