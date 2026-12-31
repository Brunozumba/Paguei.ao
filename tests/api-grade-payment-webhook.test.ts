import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import { verifyApiGradePaymentCallback } from '../src/server/services/apiGradePaymentWebhook.ts';

test('ApiGrade callback accepts exact raw-body signature and rejects body tampering', () => {
  const secret = 'callback-secret-that-has-at-least-32-characters';
  const timestamp = String(Math.floor(Date.now() / 1000));
  const raw = Buffer.from(JSON.stringify({
    event: 'payment.succeeded',
    payment: { id: 'pay_apigrade_001', reference: 'PG-0001', amountAoa: 2500, status: 'succeeded' },
  }));
  const signature = crypto.createHmac('sha256', secret).update(`${timestamp}.`).update(raw).digest('hex');
  assert.equal(verifyApiGradePaymentCallback(raw, timestamp, `sha256=${signature}`, secret), true);
  assert.equal(verifyApiGradePaymentCallback(Buffer.concat([raw, Buffer.from(' ')]), timestamp, signature, secret), false);
});

test('ApiGrade callback rejects stale timestamps, malformed signatures and short secrets', () => {
  const secret = 'callback-secret-that-has-at-least-32-characters';
  const raw = Buffer.from('{}');
  const stale = '1600000000';
  const signature = crypto.createHmac('sha256', secret).update(`${stale}.`).update(raw).digest('hex');
  assert.equal(verifyApiGradePaymentCallback(raw, stale, signature, secret), false);
  assert.equal(verifyApiGradePaymentCallback(raw, String(Math.floor(Date.now() / 1000)), 'invalid', secret), false);
  assert.equal(verifyApiGradePaymentCallback(raw, String(Math.floor(Date.now() / 1000)), signature, 'short'), false);
});
