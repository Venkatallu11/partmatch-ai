import { config } from './config.js';

// What each plan includes. The pricing page, the account page and every
// server-side limit read this one table. The amounts charged live in Stripe;
// priceUsd is what the pricing page shows when Stripe cannot be reached.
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

/** Searches per day for visitors without an account. */
export const VISITOR_SEARCHES_PER_DAY = 5;

export function isAdmin(user) {
  // The address must be verified, otherwise anyone could sign up as the owner.
  return Boolean(user?.email_verified_at) && config.adminEmails.includes(user.email);
}

export function planFor(user) {
  if (isAdmin(user)) return PLANS.business;
  return PLANS[user?.plan] ?? PLANS.free;
}
