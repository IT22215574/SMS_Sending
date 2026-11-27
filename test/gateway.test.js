const { test } = require('node:test');
const assert = require('node:assert/strict');
const { sendSms, ENDPOINT } = require('../src/gateway');
const credentials = { email: 'test@example.com', apiKey: 'fake-test-key' };
const message = { phone: '0771234567', text: 'ආයුබෝවන් / வணக்கம்' };
test('single SMS uses documented POST JSON, Basic Auth and Ekrain sender', async () => {
  let count = 0;
  const result = await sendSms(credentials, message, async (url, options) => {
    count++;
    assert.equal(url, ENDPOINT);
    assert.equal(options.method, 'POST');
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers.Authorization, 'Basic ' + Buffer.from('test@example.com:fake-test-key').toString('base64'));
    assert.deepEqual(JSON.parse(options.body), { senderID: 'Ekrain', to: message.phone, msg: message.text });
    return new Response(JSON.stringify({ success: true }), { status: 200 });
  });
  assert.equal(result.status, 'accepted'); assert.equal(count, 1);
});
test('network failures are uncertain and never automatically retried', async () => {
  let count = 0;
  const result = await sendSms(credentials, message, async () => { count++; throw new Error('timeout'); });
  assert.equal(result.status, 'unknown'); assert.equal(count, 1);
});
test('unrecognized gateway responses do not claim success', async () => {
  const result = await sendSms(credentials, message, async () => new Response('<html>Maintenance</html>', { status: 200 }));
  assert.equal(result.status, 'unknown');
});
test('credentials echoed by the gateway are redacted from history', async () => {
  const result = await sendSms(credentials, message, async () => new Response(JSON.stringify({ status: 'error', detail: 'fake-test-key test@example.com' }), { status: 401 }));
  assert.equal(result.status, 'failed');
  assert.ok(!result.detail.includes(credentials.apiKey));
  assert.ok(!result.detail.includes(credentials.email));
});
