// Supabase Edge Function: POST /functions/v1/send-notification
// Processes notification_outbox asynchronously so notification delivery never blocks or rolls back CRM writes.

import { getServiceClient } from '../_shared/auth.ts';
import { jsonError, jsonSuccess } from '../_shared/response.ts';

Deno.serve(async (req: Request) => {
  const correlationId = req.headers.get('x-correlation-id') || crypto.randomUUID();
  if (req.method !== 'POST') {
    return jsonError('METHOD_NOT_ALLOWED', 'POST required.', correlationId, 405);
  }

  // Only callable internally with server secret key
  const authHeader = req.headers.get('Authorization') || '';
  const secretKey = Deno.env.get('SUPABASE_SECRET_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  if (!secretKey || authHeader !== `Bearer ${secretKey}`) {
    return jsonError('UNAUTHORIZED', 'Internal service authorization required.', correlationId, 401);
  }

  const admin = getServiceClient();
  const provider = Deno.env.get('NOTIFICATION_PROVIDER') || 'disabled';
  const resendKey = Deno.env.get('RESEND_API_KEY') || '';
  const fromEmail = Deno.env.get('NOTIFICATION_FROM_EMAIL') || '';

  const { data: pending } = await admin
    .from('notification_outbox')
    .select('id, event_type, recipient, payload_redacted, attempts')
    .eq('status', 'pending')
    .order('created_at', { ascending: true })
    .limit(20);

  let sentCount = 0;
  let failedCount = 0;

  for (const job of pending || []) {
    if (provider !== 'resend' || !resendKey || !fromEmail || job.recipient === 'unconfigured') {
      await admin
        .from('notification_outbox')
        .update({ status: 'skipped_unconfigured', last_error: 'Notification provider or recipient is not configured.' })
        .eq('id', job.id);
      continue;
    }

    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromEmail,
          to: job.recipient.split(',').map((e: string) => e.trim()).filter(Boolean),
          subject: `[Prakut CRM] ${job.event_type}`,
          text: `Event: ${job.event_type}\nDetails: ${JSON.stringify(job.payload_redacted)}`,
        }),
      });

      if (!res.ok) {
        throw new Error(`Provider HTTP ${res.status}`);
      }

      await admin
        .from('notification_outbox')
        .update({ status: 'sent', sent_at: new Date().toISOString(), attempts: job.attempts + 1, last_error: null })
        .eq('id', job.id);
      sentCount += 1;
    } catch (err) {
      const nextRetry = new Date(Date.now() + 15 * 60 * 1000).toISOString();
      await admin
        .from('notification_outbox')
        .update({
          status: 'failed',
          attempts: job.attempts + 1,
          last_error: err instanceof Error ? err.message : 'Delivery failed',
          next_retry_at: nextRetry,
        })
        .eq('id', job.id);
      failedCount += 1;
    }
  }

  return jsonSuccess({ processed: (pending || []).length, sent: sentCount, failed: failedCount }, correlationId, 200);
});
