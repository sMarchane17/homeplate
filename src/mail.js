// Courriels par Resend. Sans RESEND_API_KEY et MAIL_FROM, rien n'est envoyé.
export async function sendMail({ to, subject, text }) {
  const { RESEND_API_KEY: key, MAIL_FROM: from } = process.env;
  if (!key || !from) return;
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to, subject, text }),
    signal: AbortSignal.timeout(5000),
  });
  if (!r.ok) throw new Error(`Resend ${r.status}`);
}
