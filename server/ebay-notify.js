import { createHash } from 'node:crypto';
import { config } from './config.js';
import { HttpError } from './http.js';

/** eBay checks it owns this address by asking for a hash only we can compute. */
export async function ebayChallenge(ctx) {
  const code = ctx.url.searchParams.get('challenge_code');
  if (!code) return { status: 'eBay endpoint active' };
  if (!config.ebayVerificationToken) {
    throw new HttpError(503, 'not_configured', 'Not configured.', { log: 'EBAY_VERIFICATION_TOKEN is not set' });
  }
  return {
    challengeResponse: createHash('sha256')
      .update(code + config.ebayVerificationToken + config.ebayNotifyEndpoint)
      .digest('hex'),
  };
}

/**
 * Account-deletion notices only need acknowledging: eBay seller names and IDs
 * are dropped as results arrive (see search/providers.js), so none are stored.
 */
export async function ebayDeletionNotice() {
  return { status: 'received' };
}
