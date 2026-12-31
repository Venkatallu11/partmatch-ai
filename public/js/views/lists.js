import { api } from '../api.js';
import { countryName, date, number, plural } from '../format.js';
import { html, paint } from '../html.js';
import { parsePartsList } from '../parts-list.js';
import { go, setTitle } from '../router.js';
import { state } from '../state.js';
import { countryOptions, field, onSubmit, toast } from '../ui.js';

const EXAMPLE = {
  name: 'Pump house overhaul',
  parts: ['SKF 6205-2RS x 4', '2 x Donaldson P553000', 'JCB 332/Y8994 seal kit', 'Siemens 3RT2026-1BB40, 2', 'V-belt SPB 2360 x 3', 'Hex bolt M16x60 10.9 qty 40'].join('\n'),
};

const PROMISE = 'Paste a list and see the best match and the cheapest alternative for every line, delivered to you.';

export async function show({ root }) {
  setTitle('Parts lists');
  if (!state.user) {
    paint(
      root,
      html`<div class="narrow stack"><h1>Price a whole parts list at once</h1><p class="lede">${PROMISE}</p>
        <p class="lede">A free account includes one list of five parts.</p>
        <div class="row"><a class="btn" href="/signup?next=/lists">Create a free account</a><a class="btn btn-quiet" href="/login?next=/lists">Log in</a></div></div>`,
    );
    return;
  }

  const { lists } = await api('/lists');
  paint(
    root,
    html`<div class="stack-lg"><div class="stack"><h1>Parts lists</h1><p class="lede">${PROMISE}</p></div>
      ${lists.length > 0 && html`<ul class="offers card-list">${lists.map(listRow)}</ul>`}
      <section class="panel"><h2>New list</h2>${newListForm()}</section></div>`,
  );
  wireForm(root.querySelector('form'));
}

const listRow = ({ id, name, country, lines, priced, createdAt }) => html`<li class="row spread">
  <div><h3><a href="/lists/${id}">${name}</a></h3>
    <p class="soft small">${plural(lines, 'line')}, delivery to ${countryName(country)}. Created ${date(createdAt)}.</p></div>
  <p class="small">${priced === 0 ? 'Not priced yet' : priced === lines ? 'All lines priced' : `${number(priced)} of ${number(lines)} lines priced`}</p></li>`;

const newListForm = () => html`<form>
  <div class="fields-2">
    ${field({ label: 'List name', name: 'name', maxlength: 120, optional: true })}
    <label class="field"><span>Deliver to</span><select class="input" name="country">${countryOptions()}</select></label>
  </div>
  <label class="field"><span>Parts</span>
    <textarea class="input parts-input" name="parts" spellcheck="false" placeholder="SKF 6205-2RS x 4&#10;2 x Donaldson P553000&#10;JCB 332/Y8994 seal kit"></textarea>
    <span class="hint">One part per line, or rows copied from Excel. Quantities are read from the line or from a quantity column.</span></label>
  <p class="space-top-s"><button type="button" class="link" data-example-list>Fill in an example</button></p>
  <label class="field space-top"><span>Or open a file</span><input class="input" type="file" accept=".csv,.tsv,.txt,text/csv,text/plain">
    <span class="hint">CSV or text. From Excel, use Save As and choose CSV.</span></label>
  <div class="field" data-preview hidden></div>
  <p class="form-error" role="alert" hidden></p>
  <div class="space-top"><button class="btn">Create list</button></div>
</form>`;

function preview({ lines, skipped }) {
  const unclear = lines.filter((line) => line.unclear).length;
  const limit = state.user.limits.linesPerList;
  return html`<p class="label" role="status">${plural(lines.length, 'part')} found</p>
    ${lines.length > limit && html`<p class="notice notice-amber">Your plan prices ${plural(limit, 'line')} per list. Remove some, or <a href="/pricing">see plans</a>.</p>`}
    ${unclear > 0 && html`<p class="notice notice-amber">We could not read ${plural(unclear, 'quantity', 'quantities')} and used 1 instead. They are marked below.</p>`}
    ${skipped > 0 && html`<p class="soft small">${plural(skipped, 'row')} had no part and will be left out.</p>`}
    <div class="preview space-top" tabindex="0" role="region" aria-label="Parts found"><table>
      <thead><tr><th scope="col">Part</th><th scope="col" class="right">Quantity</th></tr></thead>
      <tbody>${lines.map(({ part, description, quantity, unclear }) => html`<tr><td>${part}${description && html`<br><span class="soft small">${description}</span>`}</td><td class="right num">${unclear && html`<span class="tag tag-check">Check</span> `}${number(quantity)}</td></tr>`)}</tbody>
    </table></div>`;
}

function wireForm(form) {
  const { parts } = form.elements;
  const box = form.querySelector('[data-preview]');
  const update = () => {
    const parsed = parsePartsList(parts.value);
    box.hidden = parsed.lines.length === 0;
    if (!box.hidden) paint(box, preview(parsed));
  };
  parts.addEventListener('input', update);
  form.querySelector('[data-example-list]').addEventListener('click', () => {
    form.elements.name.value = EXAMPLE.name;
    parts.value = EXAMPLE.parts;
    update();
  });
  form.querySelector('[type=file]').addEventListener('change', async ({ target }) => {
    const [file] = target.files;
    if (!file) return;
    const text = await file.text();
    if (/\0/.test(text.slice(0, 2000)) || text.startsWith('PK')) {
      target.value = '';
      toast('That file is not a CSV. In Excel, use Save As and choose CSV, or copy the cells and paste them.');
      return;
    }
    parts.value = text;
    form.elements.name.value ||= file.name.replace(/\.\w+$/, '');
    update();
  });
  onSubmit(form, async ({ name, country }) => {
    const { lines } = parsePartsList(parts.value);
    const { id } = await api('/lists', {
      method: 'POST',
      body: { name, country, lines: lines.map(({ part, description, quantity }) => ({ part, description, quantity })) },
    });
    go(`/lists/${id}`);
  });
}
