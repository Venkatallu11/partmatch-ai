import { api } from './api.js';

// The contact address is a setting on the server, so it is filled in here.
const { contactEmail } = await api('/config');
if (contactEmail) {
  for (const link of document.querySelectorAll('[data-contact]')) {
    link.href = `mailto:${contactEmail}`;
    link.textContent = contactEmail;
  }
}
