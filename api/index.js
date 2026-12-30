import { handleRequest } from '../server/app.js';

// Vercel entry point. vercel.json sends every /api/* request here.
export default { fetch: handleRequest };
