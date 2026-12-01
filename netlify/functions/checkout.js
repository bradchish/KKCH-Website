// Creates ONE Stripe Checkout for the whole cart.
// Needs the environment variable STRIPE_SECRET_KEY (set in Netlify, never in the website files).
//
// PRICES LIVE HERE, not in the browser, so nobody can change a price by editing the page.
// To change a price or add an item: edit the list below (price is in whole dollars), and give the
// matching button in pay.html the same data-id.
const CATALOG = {
  'adult-2x':   { name: 'Adult term fees, 2 classes a week', dollars: 240 },
  'adult-1x':   { name: 'Adult term fees, 1 class a week',   dollars: 180 },
  'kid-2x':     { name: 'Kids term fees, 2 classes a week',  dollars: 200 },
  'kid-1x':     { name: 'Kids term fees, 1 class a week',    dollars: 150 },
  'grading':    { name: 'Grading fee',  dollars: 35 },
  'gi':         { name: 'Gi (uniform)', dollars: 50 },
  'gloves':     { name: 'Gloves',       dollars: 20 },
  'shin-pads':  { name: 'Shin pads',    dollars: 20 },
  'mouth-guard':{ name: 'Mouth guard',  dollars: 10 }
};

const MAX_QTY = 20;
const MAX_LINES = 20;

function reply(statusCode, body) {
  return { statusCode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
}

exports.handler = async function (event) {
  if (event.httpMethod !== 'POST') return reply(405, { error: 'Method not allowed' });

  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return reply(500, { error: 'Online checkout is not set up yet.' });

  let items;
  try { items = JSON.parse(event.body || '{}').items; } catch (e) { return reply(400, { error: 'Bad request' }); }
  if (!Array.isArray(items) || items.length === 0 || items.length > MAX_LINES) return reply(400, { error: 'Your cart is empty.' });

  const form = new URLSearchParams();
  const summary = [];
  let i = 0;
  const seen = {};
  for (const it of items) {
    const product = it && CATALOG[it.id];
    const qty = Number(it && it.qty);
    if (!product || seen[it.id] || !Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) {
      return reply(400, { error: 'One of the items in your cart is not valid. Please refresh the page and try again.' });
    }
    seen[it.id] = true;
    form.append(`line_items[${i}][quantity]`, String(qty));
    form.append(`line_items[${i}][price_data][currency]`, 'aud');
    form.append(`line_items[${i}][price_data][unit_amount]`, String(product.dollars * 100));
    form.append(`line_items[${i}][price_data][product_data][name]`, product.name);
    summary.push(`${product.name} x${qty}`);
    i++;
  }

  const host = event.headers['x-forwarded-host'] || event.headers.host || '';
  const proto = host.startsWith('localhost') ? 'http' : 'https';
  const origin = process.env.SITE_URL || `${proto}://${host}`;

  form.append('mode', 'payment');
  form.append('success_url', `${origin}/pay.html?status=success`);
  form.append('cancel_url', `${origin}/pay.html?status=cancelled`);
  // Asks who the payment is for, so you can match it to a student.
  form.append('custom_fields[0][key]', 'student_name');
  form.append('custom_fields[0][type]', 'text');
  form.append('custom_fields[0][label][type]', 'custom');
  form.append('custom_fields[0][label][custom]', "Student's name");
  form.append('metadata[cart]', summary.join(', ').slice(0, 480));
  form.append('payment_intent_data[description]', summary.join(', ').slice(0, 480));

  try {
    const res = await fetch((process.env.STRIPE_API_BASE || 'https://api.stripe.com') + '/v1/checkout/sessions', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString()
    });
    const data = await res.json();
    if (!res.ok || !data.url) {
      console.error('Stripe error:', JSON.stringify(data));
      return reply(502, { error: 'Could not start checkout. Please try again or pay at the dojo.' });
    }
    return reply(200, { url: data.url });
  } catch (e) {
    console.error(e);
    return reply(502, { error: 'Could not reach the payment system. Please try again.' });
  }
};
