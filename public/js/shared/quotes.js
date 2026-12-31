export const URGENCIES = { standard: 'Standard', urgent: 'Urgent, within a week', emergency: 'Machine down' };
export const LEAD_STATUSES = ['new', 'contacted', 'quoted', 'won', 'lost'];

// No 0/O or 1/I/L, so a reference can be read out over the phone.
const REF_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

export const newRef = () =>
  `PM-${Array.from(crypto.getRandomValues(new Uint32Array(8)), (value) => REF_ALPHABET[value % REF_ALPHABET.length]).join('')}`;
