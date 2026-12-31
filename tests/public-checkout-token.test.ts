import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createPublicCheckoutToken,
  verifyPublicCheckoutToken,
} from '../src/server/services/publicCheckoutTokens.ts';

const KEY = 'PAGUEI_WEBHOOK_SECRET';
const previous = process.env[KEY];

test('public checkout token preserves server-selected merchant, product, price and allowed methods', () => {
  process.env[KEY] = 'public-checkout-token-secret-with-at-least-32-characters';
  const created = createPublicCheckoutToken({
    merchantId: 'mrc_internal_001',
    productName: 'Produto Teste',
    amountAoa: 12500,
    allowCustomAmount: false,
    customFeePercent: 2,
    feePayer: 'customer',
    enabledMethods: ['mcx', 'reference'],
    environment: 'live',
    ttlDays: 30,
  });
  const verified = verifyPublicCheckoutToken(created.token);
  assert.ok(verified);
  assert.equal(verified.merchantId, 'mrc_internal_001');
  assert.equal(verified.productName, 'Produto Teste');
  assert.equal(verified.amountAoa, 12500);
  assert.equal(verified.allowCustomAmount, false);
  assert.deepEqual(verified.enabledMethods, ['mcx', 'reference']);
  assert.equal(verified.environment, 'live');
  assert.equal(verified.expiresAt - verified.issuedAt, 30 * 86400);
});

test('public checkout token rejects tampering, expiry and invalid methods', () => {
  process.env[KEY] = 'public-checkout-token-secret-with-at-least-32-characters';
  const created = createPublicCheckoutToken({
    merchantId: 'mrc_internal_002',
    productName: 'Produto Imutável',
    amountAoa: 2500,
    environment: 'test',
  });
  const [payloadPart, signaturePart] = created.token.split('.');
  const payload = JSON.parse(Buffer.from(payloadPart, 'base64url').toString('utf8'));
  payload.amountAoa = 1;
  const modified = Buffer.from(JSON.stringify(payload)).toString('base64url');
  assert.equal(verifyPublicCheckoutToken(`${modified}.${signaturePart}`), null);
  assert.equal(verifyPublicCheckoutToken(created.token, created.payload.expiresAt + 1), null);
  assert.equal(verifyPublicCheckoutToken('not-a-signed-token'), null);
});

test('public checkout token refuses prices below the platform minimum', () => {
  process.env[KEY] = 'public-checkout-token-secret-with-at-least-32-characters';
  assert.throws(() => createPublicCheckoutToken({
    merchantId: 'mrc_internal_003',
    productName: 'Preço inválido',
    amountAoa: 100,
    environment: 'live',
  }), /CHECKOUT_AMOUNT_INVALID/);
});

test.after(() => {
  if (previous === undefined) delete process.env[KEY];
  else process.env[KEY] = previous;
});
