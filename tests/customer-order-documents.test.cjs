const assert = require('node:assert/strict');
const test = require('node:test');
const esbuild = require('esbuild');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

let result;
let query;
const { outputFiles } = esbuild.buildSync({
  entryPoints: ['client/src/components/OrderTaxDocuments.tsx'],
  bundle: true, platform: 'node', format: 'cjs', write: false, jsx: 'automatic',
  packages: 'external', alias: { '@shared': './shared', '@': './client/src' },
});
const moduleResult = { exports: {} };
new Function('require', 'module', 'exports', outputFiles[0].text)(name => name === '@tanstack/react-query'
  ? { useQuery: options => { query = options; return result; } } : require(name), moduleResult, moduleResult.exports);
const { OrderTaxDocuments } = moduleResult.exports;
const invoice = {
  id: 'archived-invoice', issued_at: '2021-09-28T12:00:00Z', kind: 'customer',
  invoice_number: 'TEST/21/000001', issuer: { name: 'Fixture issuer', gstin: '27ABCDE1234F1Z5' },
  taxablePaise: 16762, gstPaise: 838, totalPaise: 17600,
};
const credit = { ...invoice, id: 'archived-credit', invoice_number: 'TEST/21/000002', kind: 'credit' };

function render(data, { authenticated = true, error = false, historicalRefundPaise } = {}) {
  result = { isPending: false, isError: error, data };
  return renderToStaticMarkup(React.createElement(OrderTaxDocuments, {
    orderId: 'issued-or-historical-order', customerId: authenticated ? 'customer' : null,
    userToken: authenticated ? 'token' : null, historicalRefundPaise,
  }));
}

test('normal order shows no fake invoice or refund action while issuance is pending', () => {
  const html = render({ rows: [], refundTotalPaise: 0 });
  assert.match(html, /Bill &amp; Invoice/);
  assert.match(html, /Invoice not yet available/);
  assert.doesNotMatch(html, /Download invoice|Refunded|Download credit note/);
});

test('issued historical invoice offers a real document action without repeating legal details', () => {
  const html = render({ rows: [invoice], refundTotalPaise: 0 });
  assert.match(html, /Download invoice/);
  assert.doesNotMatch(html, /Refunded|Invoice not yet available|Fixture issuer|27ABCDE|Taxable|TEST\/21/);
});

test('authorized synthetic partial refund shows its real credit note and a clear test marker', () => {
  const html = render({ rows: [invoice, credit], refundTotalPaise: 1000, testMode: true });
  assert.match(html, /TEST MODE/);
  assert.match(html, /Refunded <strong[^>]*>₹10\.00/);
  assert.match(html, /Download credit note/);
  assert.doesNotMatch(html, /GSTIN|Fixture issuer|TEST\/21|GST credit/);
});

test('full refund with no issued credit note shows only its confirmed amount', () => {
  const html = render({ rows: [invoice], refundTotalPaise: 17600 });
  assert.match(html, /Refunded <strong[^>]*>₹176\.00/);
  assert.doesNotMatch(html, /Download credit note|Refund Receipt|TEST MODE/);
});

test('legacy refund entries have one total and an unavailable service has no fake documents', () => {
  const html = render({ rows: [invoice, credit, { ...credit, id: 'next-credit' }],
    refunds: [{ id: 'part', amountPaise: 1000 }, { id: 'rest', amountPaise: 16600 }] });
  assert.equal(html.match(/Refunded/g)?.length, 1);
  assert.match(html, /₹176\.00/);
  assert.match(html, /Download credit note 1/);
  assert.match(html, /Download credit note 2/);
  const unavailable = render(undefined, { error: true });
  assert.match(unavailable, /temporarily unavailable/);
  assert.doesNotMatch(unavailable, /Download invoice|Refunded/);
});

test('anonymous sessions do not request documents', () => {
  const html = render(undefined, { authenticated: false });
  assert.equal(query.enabled, false);
  assert.match(html, /Sign in to view your invoice/);
  assert.doesNotMatch(html, /Download invoice/);
});

test('historical recorded refund remains visible once only after the order document request succeeds', () => {
  const oldOnly = render({ rows: [], refundTotalPaise: 0 }, { historicalRefundPaise: 750 });
  assert.match(oldOnly, /Refunded <strong[^>]*>₹7\.50/);
  assert.doesNotMatch(oldOnly, /Download credit note|Refund Receipt/);
  const partial = render({ rows: [], refundTotalPaise: 1000 }, { historicalRefundPaise: 750 });
  assert.match(partial, /₹10\.00/);
  assert.doesNotMatch(partial, /₹7\.50/);
  const denied = render(undefined, { error: true, historicalRefundPaise: 750 });
  assert.doesNotMatch(denied, /Refunded/);
});
