export class ApiError extends Error {
  constructor(status, { message, ...details }) {
    super(message);
    this.status = status;
    Object.assign(this, details);
  }
}

/** Set in boot.js. */
export const inShowcase = () => document.documentElement.classList.contains('is-showcase');

/** Calls the server. Failures always throw an ApiError with a message fit to show. */
export async function api(path, { method = 'GET', body } = {}) {
  if (inShowcase()) {
    const { answer } = await import('./showcase/api.js');
    return answer(path, { method, body });
  }

  let response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      ...(body ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new ApiError(0, { code: 'offline', message: 'No connection. Check your internet and try again.' });
  }
  const data = await response.json().catch(() => null);
  if (response.ok && data) return data;
  throw new ApiError(
    response.status,
    data?.error ?? { code: 'server_error', message: 'Something went wrong on our side. Please try again.' },
  );
}
