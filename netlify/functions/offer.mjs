function clean(value, limit) {
  if (typeof value !== 'string' || value.length > limit) return '';
  return value.replace(/\s+/g, ' ').trim();
}

function validListing(value) {
  try {
    return ['https:', 'http:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

async function submitOffer(request, env) {
  const origin = request.headers.get('Origin');
  const contentType = request.headers.get('Content-Type')?.split(';')[0];
  if (origin !== new URL(request.url).origin || contentType !== 'application/json') {
    return new Response(null, { status: 403 });
  }

  let fields;
  try {
    const reader = request.body?.getReader();
    if (!reader) return new Response(null, { status: 400 });
    const decoder = new TextDecoder();
    let size = 0;
    let body = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 8192) {
        await reader.cancel();
        return new Response(null, { status: 413 });
      }
      body += decoder.decode(value, { stream: true });
    }
    fields = JSON.parse(body + decoder.decode());
  } catch {
    return new Response(null, { status: 400 });
  }

  if (fields?.website) return new Response(null, { status: 400 });

  const name = clean(fields?.name, 100);
  const phone = clean(fields?.phone, 30);
  const address = clean(fields?.address, 250);
  const listing = clean(fields?.listing, 2048);
  const hasListing = fields?.has_listing === 'on';
  const phoneDigits = phone.replace(/\D/g, '');
  if (!name || !address || fields?.consent !== 'on' ||
      !/^\+?[\d\s().-]+$/.test(phone) || !/^\d{10,15}$/.test(phoneDigits) ||
      (hasListing && !validListing(listing))) {
    return new Response(null, { status: 400 });
  }

  if (!env.TELEGRAM_BOT_TOKEN || !/^\d+$/.test(env.TELEGRAM_CHAT_ID ?? '')) {
    return new Response(null, { status: 503 });
  }

  const message = ['Новая заявка на аренду', '', 'Имя: ' + name,
    'Телефон: ' + phone, 'Адрес: ' + address];
  if (hasListing) message.push('Объявление: ' + listing);

  try {
    const response = await fetch('https://api.telegram.org/bot' + env.TELEGRAM_BOT_TOKEN + '/sendMessage', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: env.TELEGRAM_CHAT_ID,
        text: message.join('\n'),
        link_preview_options: { is_disabled: true },
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (response.ok && (await response.json()).ok === true) {
      return new Response(null, { status: 204 });
    }
  } catch {
    // Avoid logging the request, the upstream URL, or its token.
  }
  return new Response(null, { status: 502 });
}

export default async function handler(request) {
  if (request.method !== 'POST') {
    return new Response(null, {status: 405, headers: {Allow: 'POST'}});
  }
  return submitOffer(request, process.env);
}
