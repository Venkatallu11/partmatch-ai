// Every setting comes from the environment and is read on access, so nothing
// secret is ever written into the code or sent to the browser.

const text = (name) => (process.env[name] ?? '').trim();

const whole = (name, fallback) => {
  const value = Number.parseInt(text(name), 10);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
};

const list = (name) =>
  text(name)
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);

export const config = {
  get isProduction() {
    return Boolean(process.env.VERCEL) || process.env.NODE_ENV === 'production';
  },
  get databaseUrl() {
    return text('DATABASE_URL') || text('POSTGRES_URL');
  },
  /** Public address, used in emails and payment redirects. */
  get appUrl() {
    if (text('APP_URL')) return text('APP_URL').replace(/\/+$/, '');
    const vercelDomain = text('VERCEL_PROJECT_PRODUCTION_URL');
    return vercelDomain ? `https://${vercelDomain}` : '';
  },

  // Search providers
  get serperKey() {
    return text('SERPER_API_KEY');
  },
  get ebayClientId() {
    return text('EBAY_CLIENT_ID');
  },
  get ebayClientSecret() {
    return text('EBAY_CLIENT_SECRET');
  },
  get ebayCampaignId() {
    return text('EBAY_CAMPAIGN_ID');
  },
  get ebayVerificationToken() {
    return text('EBAY_VERIFICATION_TOKEN');
  },
  get ebayNotifyEndpoint() {
    return text('EBAY_NOTIFY_ENDPOINT') || `${this.appUrl}/api/ebay-notify`;
  },
  get exchangeRateKey() {
    return text('EXCHANGE_RATE_API_KEY');
  },
  /** Sample offers instead of live ones. Never switched on automatically in production. */
  get demoMode() {
    return text('DEMO_MODE') === '1';
  },
  get searchReady() {
    return this.demoMode || this.googleReady || this.ebayReady;
  },
  /** eBay's search is free of charge. */
  get ebayReady() {
    return Boolean(this.ebayClientId && this.ebayClientSecret);
  },
  /** Google Shopping costs credit, so a key alone does not switch it on. */
  get googleReady() {
    return Boolean(this.serperKey) && this.dailyCallLimit > 0;
  },
  /** Paid upstream calls allowed per day before free usage is paused. Nothing is spent at 0. */
  get dailyCallLimit() {
    return whole('DAILY_API_CALL_LIMIT', 0);
  },

  // Photo identification. Needs the key, an explicit model choice and a daily limit to spend from.
  get anthropicKey() {
    return text('ANTHROPIC_API_KEY');
  },
  get anthropicModel() {
    return text('ANTHROPIC_MODEL');
  },
  get identifyReady() {
    return Boolean(this.anthropicKey && this.anthropicModel) && this.dailyCallLimit > 0;
  },

  // Email
  get resendKey() {
    return text('RESEND_API_KEY');
  },
  get emailFrom() {
    return text('EMAIL_FROM');
  },
  /** Resend's shared test address. What it sends only reaches the owner of the Resend account. */
  get emailTestSender() {
    return /@resend\.dev>?$/i.test(this.emailFrom);
  },
  /** Can customers be emailed? */
  get emailReady() {
    return Boolean(this.resendKey && this.emailFrom) && !this.emailTestSender;
  },
  /** Can this address be emailed? The owner's already can with the test sender. */
  canEmail(address) {
    if (!address || !this.resendKey) return false;
    const isOwner = this.adminEmails.includes(address) || address === this.leadsEmail;
    return this.emailReady || (this.emailTestSender && isOwner);
  },
  get adminEmails() {
    return list('ADMIN_EMAILS');
  },
  get leadsEmail() {
    return text('LEADS_EMAIL') || this.adminEmails[0] || '';
  },
  /** Quote requests are taken once somebody gets to see them. */
  get quotesReady() {
    return this.demoMode || this.canEmail(this.leadsEmail);
  },
  get contactEmail() {
    return text('CONTACT_EMAIL');
  },

  // Billing
  get stripeKey() {
    return text('STRIPE_SECRET_KEY');
  },
  get stripeWebhookSecret() {
    return text('STRIPE_WEBHOOK_SECRET');
  },
  get stripePrices() {
    return { pro: text('STRIPE_PRICE_PRO'), business: text('STRIPE_PRICE_BUSINESS') };
  },
  get billingReady() {
    const { pro, business } = this.stripePrices;
    return Boolean(this.stripeKey && this.stripeWebhookSecret && pro && business);
  },

  get cronSecret() {
    return text('CRON_SECRET');
  },
};
