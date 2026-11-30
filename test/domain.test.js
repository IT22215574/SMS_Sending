const { test } = require('node:test');
const assert = require('node:assert/strict');
const { normalizePhone, messageInfo, classifyResponse } = require('../src/domain');

test('ten local digits are accepted without changing the leading zero', () => {
  assert.equal(normalizePhone('0771234567'), '0771234567');
});
test('foreign, landline, malformed, and incomplete numbers are rejected', () => {
  for (const input of ['', '0112345678', '+447712345678', '+94 0771234567', '077123456', '07712345678', '0771234567abc', null]) assert.throws(() => normalizePhone(input));
});
test('length warnings require exactly ten digits', () => {
  for (const input of ['', '077123456', '07712345678', '94771234567', '0094771234567']) assert.throws(() => normalizePhone(input), /exactly 10 digits/);
});
test('local and +94 numbers ignore whitespace and normalize to local digits', () => {
  for (const input of ['077 123 4567', '+94771234567', ' +94 77 123 4567 ', '077\u00a0123\u202f4567', '0771234567\n']) assert.equal(normalizePhone(input), '0771234567');
});
test('letters and unsupported punctuation are rejected', () => {
  for (const input of ['077123456a', '(077) 123-4567', '077+1234567']) assert.throws(() => normalizePhone(input), /numbers only/);
  assert.throws(() => normalizePhone('0111234567'), /start with 07/);
});
test('GSM extended characters consume two units and multipart boundaries are respected', () => {
  assert.equal(messageInfo('a'.repeat(160)).parts, 1);
  assert.equal(messageInfo('a'.repeat(161)).parts, 2);
  assert.equal(messageInfo('a'.repeat(306)).parts, 2);
  assert.equal(messageInfo('a'.repeat(307)).parts, 3);
  assert.equal(messageInfo('^'.repeat(80)).parts, 1);
  assert.equal(messageInfo('^'.repeat(81)).parts, 2);
});
test('Sinhala, Tamil and emoji use Unicode accounting', () => {
  assert.equal(messageInfo('ආයුබෝවන්').encoding, 'Unicode');
  assert.equal(messageInfo('வணக்கம்').encoding, 'Unicode');
  assert.equal(messageInfo('😀'.repeat(35)).parts, 1);
  assert.equal(messageInfo('😀'.repeat(36)).parts, 2);
  assert.equal(messageInfo('අ'.repeat(134)).parts, 2);
  assert.equal(messageInfo('අ'.repeat(135)).parts, 3);
  assert.equal(messageInfo('').parts, 0);
});
test('only explicit gateway outcomes are classified as accepted or failed', () => {
  assert.equal(classifyResponse(200, { success: true }), 'accepted');
  assert.equal(classifyResponse(200, { status: 'success' }), 'accepted');
  assert.equal(classifyResponse(200, { success: false }), 'failed');
  assert.equal(classifyResponse(200, { status: 'error' }), 'failed');
  assert.equal(classifyResponse(200, { message: 'Something happened' }), 'unknown');
  assert.equal(classifyResponse(200, 'sent'), 'unknown');
  assert.equal(classifyResponse(401, { success: true }), 'failed');
  assert.equal(classifyResponse(500, { success: true }), 'unknown');
});
