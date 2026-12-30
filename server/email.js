import { config } from './config.js';

const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

/**
 * Sends one plain, readable email. `paragraphs` are text; `rows` is an optional
 * list of [label, value]; `button` is an optional { label, url }.
 * Returns whether it was handed over for delivery. Never throws, because a
 * failed email must not undo the work it reports on.
 */
export async function sendEmail({ to, subject, paragraphs, rows = [], button, replyTo }) {
  if (!config.emailReady || !to) return false;

  const text = [
    ...paragraphs,
    rows.map(([label, value]) => `${label}: ${value}`).join('\n'),
    button ? `${button.label}: ${button.url}` : '',
    'PartMatch AI',
  ]
    .filter(Boolean)
    .join('\n\n');

  const html = `<!doctype html><html><body style="margin:0;background:#f3f5f8;padding:24px;font-family:Arial,sans-serif;color:#0b1c3d">
<div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #dbe1ea;border-radius:8px;padding:28px">
<p style="margin:0 0 20px;font-weight:bold">PartMatch AI</p>
${paragraphs.map((p) => `<p style="margin:0 0 16px;line-height:1.5">${escapeHtml(p)}</p>`).join('')}
${
  rows.length
    ? `<table style="width:100%;border-collapse:collapse;margin:0 0 20px">${rows
        .map(
          ([label, value]) =>
            `<tr><td style="padding:8px 12px 8px 0;border-top:1px solid #dbe1ea;color:#56627a;vertical-align:top;white-space:nowrap">${escapeHtml(label)}</td><td style="padding:8px 0;border-top:1px solid #dbe1ea;white-space:pre-wrap">${escapeHtml(value)}</td></tr>`,
        )
        .join('')}</table>`
    : ''
}
${
  button
    ? `<p style="margin:0"><a href="${escapeHtml(button.url)}" style="display:inline-block;background:#0b7a63;color:#ffffff;text-decoration:none;padding:12px 20px;border-radius:6px;font-weight:bold">${escapeHtml(button.label)}</a></p>`
    : ''
}
</div></body></html>`;

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${config.resendKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        from: config.emailFrom,
        to: [to],
        subject,
        text,
        html,
        ...(replyTo ? { reply_to: replyTo } : {}),
      }),
      signal: AbortSignal.timeout(8_000),
    });
    if (response.ok) return true;
    console.error(`[email] rejected with ${response.status}:`, (await response.text()).slice(0, 300));
  } catch (error) {
    console.error('[email] could not be sent:', error.message);
  }
  return false;
}
