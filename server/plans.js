import { PLANS } from '../public/js/shared/plans.js';
import { config } from './config.js';

export function isAdmin(user) {
  // The address must be verified, otherwise anyone could sign up as the owner.
  return Boolean(user?.email_verified_at) && config.adminEmails.includes(user.email);
}

export function planFor(user) {
  if (isAdmin(user)) return PLANS.business;
  return PLANS[user?.plan] ?? PLANS.free;
}
