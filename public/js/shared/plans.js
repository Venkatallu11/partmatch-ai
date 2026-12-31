// What each plan includes. The pricing page, the account page and every limit
// read this one table. The amounts charged live in Stripe; priceUsd is what the
// pricing page shows when Stripe cannot be reached.
export const PLANS = {
  free: {
    id: 'free',
    name: 'Free',
    priceUsd: 0,
    searchesPerMonth: 30,
    photosPerMonth: 3,
    lists: 1,
    linesPerList: 5,
    savedParts: 10,
    priceWatches: 0,
    csvExport: false,
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    priceUsd: 29,
    searchesPerMonth: 500,
    photosPerMonth: 50,
    lists: 50,
    linesPerList: 50,
    savedParts: 200,
    priceWatches: 25,
    csvExport: true,
  },
  business: {
    id: 'business',
    name: 'Business',
    priceUsd: 99,
    searchesPerMonth: 2500,
    photosPerMonth: 250,
    lists: 500,
    linesPerList: 200,
    savedParts: 2000,
    priceWatches: 200,
    csvExport: true,
  },
};

/** What to tell someone who has reached a limit of their plan. */
export const LIMIT_REACHED = {
  lists: ({ lists }) =>
    lists === 1
      ? 'Your plan includes one parts list. Delete it or upgrade to add another.'
      : `Your plan includes ${lists} parts lists. Delete one to add another.`,
  linesPerList: ({ linesPerList }, lines) => `Your plan allows ${linesPerList} lines per list. This one has ${lines}.`,
  savedParts: ({ savedParts }) => `Your plan includes ${savedParts} saved parts. Remove one or upgrade.`,
  priceWatches: ({ priceWatches }) =>
    priceWatches ? `Your plan includes ${priceWatches} price watches.` : 'Price watch is part of the Pro plan.',
};

/** Searches per day for visitors without an account. */
export const VISITOR_SEARCHES_PER_DAY = 5;
