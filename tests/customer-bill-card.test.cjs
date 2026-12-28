const assert = require('node:assert/strict');
const { existsSync } = require('node:fs');
const test = require('node:test');
const esbuild = require('esbuild');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

function load(entry) {
  const { outputFiles } = esbuild.buildSync({
    entryPoints: [entry], bundle: true, platform: 'node', format: 'cjs', write: false,
    jsx: 'automatic', packages: 'external', alias: { '@shared': './shared', '@': './client/src' },
  });
  const module = { exports: {} };
  new Function('require', 'module', 'exports', outputFiles[0].text)(require, module, module.exports);
  return module.exports;
}

const { CustomerBillCard, billChargeRows } = load('client/src/components/CustomerBillCard.tsx');
const { customerTaxDisclosure: web } = load('shared/customerTaxDisclosure.ts');
const nativeAdapter = require('node:path').join(process.env.ROTIHAI_TEST_MOBILE_ROOT || '.local/gst-mobile','src/core/api/customerTaxDisclosure.ts');

const line = (id, charge, inclusive, gstPaise) => ({
  id, charge, inclusive, gstPaise, description: 'Fixture secret product', ruleId: 'internal-rule',
  code: '9968', issuer: { name: 'Fixture issuer' },
});
const food = line('fixture-food', 'food', false, 500);
const packaged = line('fixture-goods', 'food', true, 238);
const delivery = line('fixture-delivery', 'delivery', false, 100);

const cases = [
  { name: 'mixed with delivery and included GST', lines: [food, packaged, delivery],
    includedPaise: 238, additionalPaise: 600, gstPaise: 838, payablePaise: 17600,
    amount: '+₹6.00', totalText: '₹176.00', delivery: true },
  { name: 'all inclusive', lines: [{ ...food, inclusive: true }, packaged],
    includedPaise: 738, additionalPaise: 0, gstPaise: 738, payablePaise: 17000,
    amount: 'Included', totalText: '₹170.00' },
  { name: 'all additional', lines: [food, delivery],
    includedPaise: 0, additionalPaise: 600, gstPaise: 600, payablePaise: 17600,
    amount: '+₹6.00', totalText: '₹176.00', delivery: true },
  { name: 'zero GST', lines: [{ ...food, gstPaise: 0 }],
    includedPaise: 0, additionalPaise: 0, gstPaise: 0, payablePaise: 17000, totalText: '₹170.00' },
  { name: 'discount and platform GST', lines: [food, packaged, delivery, line('fee', 'platform', false, 20)],
    includedPaise: 238, additionalPaise: 620, gstPaise: 858, payablePaise: 16820,
    amount: '+₹6.20', totalText: '₹168.20', delivery: true, discountPaise: 1000, platformFeePaise: 200 },
];

for (const entry of cases) {
  test('customer bill presents the server amounts for ' + entry.name, () => {
    const { lines, includedPaise, additionalPaise, gstPaise, payablePaise } = entry;
    const tax = { version: 1, supplyDay: '2026-12-07', lines, includedPaise, additionalPaise, gstPaise };
    const bill = { subtotalPaise: 15000, deliveryFeePaise: 2000, discountPaise: entry.discountPaise ?? 0,
      platformFeePaise: entry.platformFeePaise ?? 0, walletCreditPaise: 0, bonusCreditPaise: 0, payablePaise };
    const html = renderToStaticMarkup(React.createElement(CustomerBillCard, {
      rows: billChargeRows(bill), tax, total: bill.payablePaise,
    }));
    assert.ok(html.includes('Item Total'));
    assert.ok(html.includes('Delivery Fee'));
    assert.ok(html.includes('To Pay'));
    assert.ok(html.includes(entry.totalText));
    assert.doesNotMatch(html, /Fixture secret|fixture-food|internal-rule|9968|Fixture issuer/);
    if (!additionalPaise) {
      assert.doesNotMatch(html, /<details|GST &amp; Other Charges/);
      return;
    }
    const summary = html.match(/<summary\b[^>]*>.*?<\/summary>/)?.[0];
    assert.ok(summary?.includes(entry.amount));
    assert.ok(summary.includes('View tax breakdown'));
    assert.doesNotMatch(summary, /Food GST|Delivery GST|Total GST accounted for/);
    assert.doesNotMatch(html, /<details\b[^>]*\sopen[\s=>]/);
    assert.doesNotMatch(html,/Total GST accounted for|Additional GST payable/);
    assert.doesNotMatch(html, /GST included in (?:item )?prices|Included GST is already part/);
    assert.equal(html.includes('Food GST (included in price)'), false);
    assert.doesNotMatch(html, /included in price|₹2\.38/);

    assert.equal(html.includes('Delivery GST'), !!entry.delivery);
    assert.equal(html.includes('Coupon discount'), !!entry.discountPaise);
    assert.equal(html.includes('Platform fee GST'), !!entry.platformFeePaise);
  });
}

test('Android and Web present the same supplied snapshot amounts', { skip: !existsSync(nativeAdapter) }, () => {
  const { customerTaxDisclosure: android } = load(nativeAdapter);
  for (const { name, lines, includedPaise, additionalPaise, gstPaise } of cases) {
    const tax = { version: 1, supplyDay: '2026-12-07', lines, includedPaise, additionalPaise, gstPaise };
    // The web accounting helper also holds included tax. Both customer views must hide it.
    const ledger=web(tax);
    assert.equal(ledger?.includedPaise??0,includedPaise,name);
    assert.equal(ledger?.totalPaise??0,gstPaise,name);
    assert.equal(ledger?.additionalPaise??0,additionalPaise,name);
    const visible=additionalPaise ? {additionalPaise,additional:ledger.additional} : undefined;
    assert.deepEqual(android(tax),visible,name);
    assert.equal((visible?.additional??[]).reduce((n,line)=>n+line.paise,0),additionalPaise,name);
  }
});

test('a real packaging charge stays outside the government tax breakdown', () => {
  const tax = { version: 1, lines: [delivery], includedPaise: 0, additionalPaise: 100, gstPaise: 100 };
  const html = renderToStaticMarkup(React.createElement(CustomerBillCard, {
    rows: [{ label: 'Item Total', paise: 15000 }, { label: 'Packaging Fee', paise: 500 }],
    tax, total: 15600,
  }));
  const [charges, disclosure] = html.split('<details');
  assert.match(charges, /Packaging Fee/);
  assert.doesNotMatch(disclosure, /Packaging Fee/);
});

test("customer sees only reconciled GST components without changing payable",()=>{
 const render=(sgstPaise)=>renderToStaticMarkup(React.createElement(CustomerBillCard,{
  rows:[{label:"Meal",paise:20000}],total:21000,tax:{version:1,gstPaise:1000,includedPaise:0,additionalPaise:1000,
  lines:[{...food,rateBps:500,gstPaise:1000,cgstPaise:500,sgstPaise,utgstPaise:0,igstPaise:0}]}
 }));
 const html=render(500);
 assert.doesNotMatch(html,/Food GST|Additional GST payable|Total GST accounted for/);
 for(const label of ["CGST (2.5%)","SGST (2.5%)"])assert.ok(html.includes(label));
 assert.equal(html.split("₹5.00").length-1,2);
 assert.ok(html.includes("₹210.00"));
 assert.doesNotMatch(render(499),/CGST|SGST/);
});
