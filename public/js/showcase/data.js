// The account the showcase opens with. People, companies and figures are made up,
// and every address ends in example.com, which belongs to nobody.

export const DEMO_USER = { name: 'Demo user', email: 'demo@example.com', company: 'Example Engineering', plan: 'business' };

/** What the demo account has used this month on each plan. */
export const USED = { free: { searches: 12, photos: 1 }, pro: { searches: 214, photos: 18 }, business: { searches: 386, photos: 41 } };

export const LISTS = [
  {
    id: 'shutdown',
    name: 'Annual shutdown, plant 2',
    hoursAgo: 50,
    priced: true,
    lines: [
      ['SKF 6205-2RS', 'Conveyor motor bearing', 8],
      ['Parker D1VW020BNJW', 'Directional valve, press 4', 1],
      ['Siemens 3RT2026-1BB40', 'Contactor, main panel', 3],
      ['Festo DSBC-50-100-PPVA-N3', 'Pusher cylinder, packing line', 2],
      ['Donaldson P553000', 'Lube filter, standby generator', 4],
      ['JCB 332/Y8994', 'Bucket cylinder seal kit, 3DX', 2],
      ['Timken 30205', 'Idler roller bearing', 6],
      ['Hex bolt M16x60 10.9', 'Guard frames', 100],
    ],
  },
  {
    id: 'conveyor',
    name: 'Conveyor spares, first quarter',
    hoursAgo: 3,
    priced: false,
    lines: [
      ['Timken 30205', 'Drive pulley', 4],
      ['V-belt SPB 2360', 'Main drive', 3],
      ['Inductive proximity sensor M18 PNP', 'Belt speed', 2],
      ['SKF 6205-2RS', 'Return rollers', 12],
      ['Cable 3G1.5 oil resistant', 'Per metre, sensor run', 50],
    ],
  },
];

/** `weeks` is each weekly price against today's, oldest first. */
export const SAVED = [
  { query: 'Donaldson P553000', watch: true, weeks: [1.21, 1.21, 1.2, 1.22, 1.22, 1.21, 1.19, 1.19, 1.06, 1.02, 1, 1] },
  { query: 'SKF 6205-2RS', watch: true, weeks: [0.97, 0.97, 0.98, 0.96, 0.97, 0.97, 0.99, 0.98, 1, 1, 1.01, 1] },
  { query: 'Parker D1VW020BNJW', watch: true, weeks: [1.09, 1.11, 1.1, 1.1, 1.08, 1.05, 1.06, 1.03, 1.03, 1, 1.01, 1] },
  { query: 'Siemens 3RT2026-1BB40', watch: false, weeks: [0.93, 0.93, 0.94, 0.94, 0.97, 0.97, 0.98, 1, 1, 1] },
  { query: 'JCB 332/Y8994', watch: true, weeks: [1.04, 1.04, 1.04, 1.01, 1.01, 1.02, 1, 1] },
];

/** Quote requests as the owner sees them. `own` ones were sent by the demo account. */
export const REQUESTS = [
  {
    ref: 'PM-7KQ2MZRD', hoursAgo: 2, status: 'new', urgency: 'emergency', country: 'IN',
    name: 'Anika', company: 'Example Cement', email: 'anika@example.com',
    part: 'Hydraulic pump for a kiln thrust roller', quantity: '1',
    notes: 'The nameplate is unreadable. Flange is SAE B, two bolts, 22.2 mm keyed shaft. The kiln is down.',
  },
  {
    ref: 'PM-R4WXH8TB', hoursAgo: 21, status: 'new', urgency: 'urgent', country: 'DE',
    name: 'Tomasz', company: 'Sample Foods', email: 'tomasz@example.com',
    part: 'Parker D1VW020BNJW', quantity: '6', notes: 'We need them in one delivery, with a test certificate.',
  },
  {
    ref: 'PM-9CNV5EGA', hoursAgo: 27, status: 'contacted', urgency: 'standard', own: true, listId: 'shutdown',
    part: 'Parts list: Annual shutdown, plant 2 (8 lines)', quantity: null, notes: 'Please quote everything from one source if you can.',
    internalNote: 'Asked two sellers for a combined shipment. One parcel saves seven clearance fees.',
  },
  {
    ref: 'PM-JD3YU6QF', hoursAgo: 49, status: 'contacted', urgency: 'standard', country: 'GB',
    name: 'Grace', company: 'Demo Quarry', email: 'grace@example.com', phone: '+44 1632 960215',
    part: 'Slewing ring for a 20 tonne excavator, 132 teeth', quantity: '1',
    notes: 'Outer diameter 1,310 mm. We can send photos of the seal.', internalNote: 'Waiting for the bolt circle.',
  },
  {
    ref: 'PM-V2KBT7MC', hoursAgo: 98, status: 'quoted', urgency: 'urgent', country: 'AE',
    name: 'Omar', company: 'Example Ports', email: 'omar@example.com',
    part: 'SKF 22228 CCK/W33', quantity: '4', notes: null, internalNote: 'Quoted from stock in Dubai, valid for 14 days.',
  },
  {
    ref: 'PM-H6ZPA4XN', hoursAgo: 147, status: 'quoted', urgency: 'standard', own: true,
    part: 'Bronze bush 60 x 75 x 80 mm with grease groove', quantity: '12', notes: 'Drawing on request.',
    internalNote: 'Two workshops asked. The second can deliver in nine days.',
  },
  {
    ref: 'PM-E8RGS3WK', hoursAgo: 214, status: 'won', urgency: 'standard', country: 'AU',
    name: 'Hanna', company: 'Sample Creek Mine', email: 'hanna@example.com', phone: '+61 491 570 156',
    part: 'Conveyor roller 89 x 600 mm', quantity: '120', notes: 'Same shaft ends as last year.', internalNote: 'Ordered. Ships on one pallet.',
  },
  {
    ref: 'PM-B5MTC9YU', hoursAgo: 290, status: 'won', urgency: 'emergency', country: 'US',
    name: 'Diego', company: 'Demo Bottling', email: 'diego@example.com', phone: '+1 202 555 0143',
    part: 'Seal kit for a 160 mm press cylinder', quantity: '2', notes: null, internalNote: 'Sent by air on the same day.',
  },
  {
    ref: 'PM-X3FQJ2HD', hoursAgo: 405, status: 'lost', urgency: 'standard', country: 'FR',
    name: 'Camille', company: 'Example Paper Mill', email: 'camille@example.com',
    part: 'Control board for a 1994 winder drive', quantity: '1', notes: null, internalNote: 'Repaired locally.',
  },
];

export const CUSTOMERS = [
  // name, company, plan, searches this month, days since joining
  ['Lena', 'Demo Dairy', 'free', 4, 1],
  ['Anika', 'Example Cement', 'pro', 61, 3],
  ['Marcus', 'Sample Rail Services', 'free', 12, 6],
  ['Tomasz', 'Sample Foods', 'pro', 88, 9],
  ['Yuki', 'Example Robotics', 'free', 19, 14],
  ['Grace', 'Demo Quarry', 'business', 412, 22],
  ['Pieter', 'Example Cranes', 'free', 7, 27],
  ['Omar', 'Example Ports', 'business', 530, 41],
  ['Hanna', 'Sample Creek Mine', 'pro', 143, 58],
  ['Diego', 'Demo Bottling', 'pro', 97, 73],
  ['Camille', 'Example Paper Mill', 'free', 0, 80],
  ['Kwame', 'Sample Agro Works', 'pro', 54, 96],
];

export const TOP_SEARCHES = [
  ['skf 6205-2rs', 41], ['donaldson p553000', 37], ['parker d1vw020bnjw', 29], ['siemens 3rt2026-1bb40', 26],
  ['jcb 332/y8994', 22], ['hydraulic hose 1/2 inch r2', 19], ['timken 30205', 17], ['cat 1r-0750', 15],
];
export const SEARCHES_WITHOUT_OFFERS = [
  ['winder drive control board 1994', 5], ['left hand fan blade 412 mm', 4], ['kiln thrust roller pump', 3], ['cast gear segment 14 teeth', 2],
  ['bronze worm wheel 62 teeth', 2], ['brake coil 110 v dc 1978', 2], ['slewing ring 132 teeth', 1], ['press felt guide roll', 1],
];
/** Offers found per search in each market. */
export const MARKET_YIELD = { EBAY: 21, US: 18, DE: 12, GB: 11, IN: 9, CN: 8, AU: 6, JP: 5, AE: 3 };

/** Photos to try, with the answers prepared from them. */
export const PHOTOS = [
  {
    id: 'bearing',
    label: 'A worn bearing',
    alt: 'A used ball bearing on a workbench. Its outer ring is marked 6205-2RS C3',
    answer: {
      isPart: true, partType: 'Deep groove ball bearing', brand: null, partNumber: '6205-2RS C3',
      specifications: [
        { name: 'Seals', value: 'Rubber seal on both sides (2RS)' },
        { name: 'Internal clearance', value: 'C3, larger than normal' },
      ],
      searchQuery: '6205-2RS C3 bearing', confidence: 'high',
      advice: 'No maker is visible, so measure the bore, outside diameter and width before you order.',
    },
  },
  {
    id: 'nameplate',
    label: 'A motor nameplate',
    alt: 'The metal nameplate of a blue three-phase motor: 1.5 kW, 1440 r/min, frame 90L',
    answer: {
      isPart: true, partType: 'Three-phase electric motor', brand: null, partNumber: null,
      specifications: [
        { name: 'Power', value: '1.5 kW' },
        { name: 'Speed', value: '1440 r/min at 50 Hz' },
        { name: 'Voltage', value: '230 / 400 V' },
        { name: 'Frame', value: '90L' },
        { name: 'Protection', value: 'IP55' },
        { name: 'Efficiency', value: 'IE3, 85.3 %' },
        { name: 'Bearings', value: '6205-2Z at both ends' },
      ],
      searchQuery: 'three-phase motor 1.5 kW 1440 rpm 90L IE3', confidence: 'high',
      advice: 'The plate does not say how the motor is mounted. Check whether it stands on feet or bolts on by its flange.',
    },
  },
  {
    id: 'filter',
    label: 'An oily filter',
    alt: 'A dirty blue spin-on filter in a puddle of oil. Its label reads P553000, lube filter',
    answer: {
      isPart: true, partType: 'Spin-on lube filter', brand: null, partNumber: 'P553000',
      specifications: [{ name: 'Type', value: 'Full flow' }],
      searchQuery: 'P553000 lube filter', confidence: 'medium',
      advice: 'The maker is not on the label. Compare the thread and the gasket with your old filter.',
    },
  },
];

/** The buyer country that goes with a time zone, so amounts open in the visitor's own currency. */
const TIME_ZONES = {
  AE: ['Asia/Dubai'],
  AT: ['Europe/Vienna'],
  BE: ['Europe/Brussels'],
  BR: ['America/Araguaina', 'America/Bahia', 'America/Belem', 'America/Campo_Grande', 'America/Cuiaba', 'America/Fortaleza', 'America/Maceio', 'America/Manaus', 'America/Porto_Velho', 'America/Recife', 'America/Sao_Paulo'],
  CA: ['America/Edmonton', 'America/Halifax', 'America/Moncton', 'America/Montreal', 'America/Regina', 'America/St_Johns', 'America/Toronto', 'America/Vancouver', 'America/Winnipeg'],
  CN: ['Asia/Shanghai', 'Asia/Urumqi'],
  DE: ['Europe/Berlin', 'Europe/Busingen'],
  DK: ['Europe/Copenhagen'],
  EG: ['Africa/Cairo'],
  ES: ['Atlantic/Canary', 'Europe/Madrid'],
  FR: ['Europe/Paris'],
  GB: ['Europe/Belfast', 'Europe/London'],
  ID: ['Asia/Jakarta', 'Asia/Jayapura', 'Asia/Makassar', 'Asia/Pontianak'],
  IE: ['Europe/Dublin'],
  IN: ['Asia/Calcutta', 'Asia/Kolkata'],
  IT: ['Europe/Rome'],
  JP: ['Asia/Tokyo'],
  KE: ['Africa/Nairobi'],
  MX: ['America/Cancun', 'America/Chihuahua', 'America/Hermosillo', 'America/Merida', 'America/Mexico_City', 'America/Monterrey', 'America/Tijuana'],
  MY: ['Asia/Kuala_Lumpur', 'Asia/Kuching'],
  NG: ['Africa/Lagos'],
  NL: ['Europe/Amsterdam'],
  NZ: ['Pacific/Auckland'],
  PH: ['Asia/Manila'],
  PL: ['Europe/Warsaw'],
  PT: ['Atlantic/Madeira', 'Europe/Lisbon'],
  SA: ['Asia/Riyadh'],
  SE: ['Europe/Stockholm'],
  SG: ['Asia/Singapore'],
  TH: ['Asia/Bangkok'],
  ZA: ['Africa/Johannesburg'],
};

export function countryOfTimeZone(zone = '') {
  if (zone.startsWith('Australia/')) return 'AU';
  return Object.keys(TIME_ZONES).find((country) => TIME_ZONES[country].includes(zone)) ?? 'US';
}
