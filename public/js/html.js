// Templates that escape every value. Offers, names and notes come from other
// people, so nothing reaches the page as markup unless it was written here.

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

class Markup {
  constructor(text) {
    this.text = text;
  }
}

function toText(value) {
  if (value instanceof Markup) return value.text;
  if (Array.isArray(value)) return value.map(toText).join('');
  if (value === null || value === undefined || value === false) return '';
  return String(value).replace(/[&<>"']/g, (char) => ESCAPES[char]);
}

/** html`<p>${value}</p>` returns markup. Nested html`` and arrays of it are kept as they are. */
export function html(strings, ...values) {
  return new Markup(strings.reduce((text, part, index) => text + toText(values[index - 1]) + part));
}

export function paint(element, markup) {
  if (!(markup instanceof Markup)) throw new TypeError('paint() needs an html`` template');
  element.innerHTML = markup.text;
}
