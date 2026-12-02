const DEFAULT_AFROMESSAGE_URL = 'https://api.afromessage.com/api/send';
const SMS_TIMEOUT_MS = 5000;

/**
 * Triggers an SMS confirmation after a registration transaction commits.
 * Never throws so slow or unavailable SMS providers never fail registration.
 */
export const sendRegistrationConfirmationSms = async ({
  phoneNumber,
  attendeeName,
  eventTitle,
  deadline,
  ticketCode,
}) => {
  const apiKey = process.env.AFROMESSAGE_API_KEY;
  if (!apiKey) {
    console.warn(
      `[SMS] AFROMESSAGE_API_KEY is not configured; skipped SMS for ticket ${ticketCode}.`
    );
    return { sent: false, skipped: true };
  }

  const baseUrl = process.env.AFROMESSAGE_BASE_URL || DEFAULT_AFROMESSAGE_URL;
  const sender = process.env.AFROMESSAGE_SENDER_ID || undefined;
  const formattedDeadline = new Date(deadline).toISOString();
  const message = `Hi ${attendeeName}, your registration for "${eventTitle}" is confirmed. Ticket Code: ${ticketCode}. Event deadline: ${formattedDeadline}.`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), SMS_TIMEOUT_MS);

  try {
    const response = await fetch(baseUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        ...(sender ? { from: sender } : {}),
        to: phoneNumber,
        message,
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const responseText = await response.text().catch(() => '');
      console.error(
        `[SMS] Provider responded with ${response.status}: ${responseText}`
      );
      return { sent: false, status: response.status };
    }

    return { sent: true };
  } catch (error) {
    console.error('[SMS] Failed to send confirmation SMS:', error.message);
    return { sent: false, error: error.message };
  } finally {
    clearTimeout(timeout);
  }
};
