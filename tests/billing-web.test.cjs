const test=require('node:test'),assert=require('node:assert/strict'),esbuild=require('esbuild'),React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
function component(){const code=esbuild.buildSync({entryPoints:['client/src/components/SavedOrderBill.tsx'],bundle:true,platform:'node',format:'cjs',write:false,packages:'external',alias:{'@shared':'./shared'},jsx:'automatic'}).outputFiles[0].text;const m={exports:{}};new Function('require','module','exports',code)(require,m,m.exports);return m.exports.SavedOrderBill;}
test('admin and customer receipts render the saved complete backend bill',()=>{const SavedOrderBill=component();const bill={subtotalPaise:20000,deliveryFeePaise:2000,platformFeePaise:400,discountPaise:1000,walletCreditPaise:5000,bonusCreditPaise:0,payablePaise:16400};const html=renderToStaticMarkup(React.createElement(SavedOrderBill,{order:{total:164,paymentStatus:'pending',billingSnapshot:{bill,distance:{billingDistanceKm:1.8}}}}));for(const label of ['Item Total','Delivery Fee','Platform Fee','Coupon discount','Wallet credit','Order Total','164.00','Pending confirmation'])assert.ok(html.includes(label),label);assert.ok(!html.includes('Checkout bonus'));assert.ok(!html.includes('1.8'));assert.ok(!html.includes('999.00'));});
test('legacy receipts retain saved totals and never reprice historical orders',()=>{const SavedOrderBill=component();const html=renderToStaticMarkup(React.createElement(SavedOrderBill,{order:{subtotal:100,deliveryFee:0,platformFee:5,discount:10,walletAmountUsed:20,total:75,paymentStatus:'paid'}}));assert.ok(html.includes('75.00'));assert.ok(html.includes('0.00'));assert.ok(html.includes('paid'));});

test('incomplete historical bills display saved total without inventing balancing fees',()=>{const SavedOrderBill=component();const html=renderToStaticMarkup(React.createElement(SavedOrderBill,{order:{subtotal:100,deliveryFee:0,total:83,paymentStatus:'paid'}}));assert.ok(html.includes('83.00'));assert.ok(html.includes('Detailed breakdown unavailable'));assert.ok(!html.includes('Platform Fee'));});

test('actual order schema accepts paise-preserving rupee amounts',()=>{const code=esbuild.buildSync({entryPoints:['shared/schema.ts'],bundle:true,platform:'node',format:'cjs',write:false,packages:'external'}).outputFiles[0].text;const m={exports:{}};new Function('require','module','exports',code)(require,m,m.exports);const result=m.exports.insertOrderSchema.safeParse({customerName:'Fixture Customer',phone:'9000000000',address:'Fixture address',items:[{id:'p',name:'Meal',price:89.1,quantity:3}],subtotal:267.3,deliveryFee:20,platformFee:4,discount:0,walletAmountUsed:.3,total:291,paymentStatus:'pending',status:'pending'});assert.equal(result.success,true,JSON.stringify(result.error?.flatten()));assert.equal(result.data.subtotal,267.3);assert.equal(result.data.walletAmountUsed,.3);});

test('admin product schema accepts whole rupee discounts and rejects invalid amounts',()=>{
 const code=esbuild.buildSync({entryPoints:['shared/schema.ts'],bundle:true,platform:'node',format:'cjs',write:false,packages:'external'}).outputFiles[0].text;const m={exports:{}};new Function('require','module','exports',code)(require,m,m.exports);
 const schema=m.exports.insertProductSchema.pick({offerPercentage:true});
 for(const offerPercentage of [0,1,5,100])assert.equal(schema.safeParse({offerPercentage}).success,true);
 for(const offerPercentage of [-1,1.25,'5',1000000,null])assert.equal(schema.safeParse({offerPercentage}).success,false);
});

test('web checkout shows crossed original amount and product savings while preserving final payable',()=>{
 const code=esbuild.buildSync({entryPoints:['client/src/components/OrderSummaryCard.tsx'],bundle:true,platform:'node',format:'cjs',write:false,packages:'external',alias:{'@shared':'./shared','@':'./client/src'},jsx:'automatic'}).outputFiles[0].text;
 const m={exports:{}};new Function('require','module','exports',code)(require,m,m.exports);
 const html=renderToStaticMarkup(React.createElement(m.exports.default,{cart:{items:[{id:'p',name:'Roti',price:10,originalPrice:11,quantity:3}]},subtotal:30,originalItemsTotal:33,itemDiscountSavings:3,deliveryFee:20,platformFee:4,total:54,discount:0,isBelowDeliveryMinimum:true,defaultExpanded:true}));
 assert.ok(html.includes('line-through'));assert.ok(html.includes('33'));assert.ok(html.includes('-₹3'));assert.ok(html.includes('54'));assert.ok(html.includes('30'));
});

function loadModule(entryPoint) {
 const code=esbuild.buildSync({entryPoints:[entryPoint],bundle:true,platform:'node',format:'cjs',write:false,packages:'external',alias:{'@shared':'./shared'}}).outputFiles[0].text;
 const m={exports:{}};
 new Function('require','module','exports',code)(require,m,m.exports);
 return m.exports;
}

test('a recovered order with the same payable still needs review when distance or delivery fee differs',()=>{
 const {savedCheckoutMatchesQuote,savedBillingDistance}=loadModule('client/src/lib/orderPresentation.ts');
 const quote={bill:{deliveryFeePaise:3000,payablePaise:7200},distance:{billingDistanceKm:1.4}};
 const order={total:'72.00',deliveryFee:'30.00',distance:'1.10',billingSnapshot:{distance:{billingDistanceKm:1.4}}};
 assert.equal(savedBillingDistance(order),1.4);
 assert.equal(savedCheckoutMatchesQuote(order,quote),true);
 assert.equal(savedCheckoutMatchesQuote({...order,billingSnapshot:null},quote),false);
 assert.equal(savedCheckoutMatchesQuote({...order,deliveryFee:20},quote),false);
 assert.equal(savedBillingDistance({distance:'  '}),undefined);
});

test('admin directions use the order pin or order address and reject placeholders',()=>{
 const {orderDirectionsUrl}=loadModule('client/src/lib/orderDirections.ts');
 const chef={latitude:'19.0728',longitude:'72.8826',address:'Fixture Kitchen'};
 const order={customerLatitude:null,customerLongitude:'',addressBuilding:'12',addressStreet:'Test Street',addressPincode:'400070'};
 const fallback=new URL(orderDirectionsUrl(order,chef)).searchParams;
 assert.equal(fallback.get('origin'),'Fixture Kitchen');
 assert.equal(fallback.get('destination'),'12, Test Street, 400070');
 assert.equal(new URL(orderDirectionsUrl({...order,customerLatitude:'19.08',customerLongitude:72.89},chef)).searchParams.get('destination'),'19.08,72.89');
 assert.equal(orderDirectionsUrl({customerLatitude:0,customerLongitude:'0'},chef),null);
});

test('compact cart shows an estimate only from a current quote and keeps fees under disclosure',()=>{
 const code=esbuild.buildSync({entryPoints:['client/src/components/CartCard.tsx'],bundle:true,platform:'node',format:'cjs',write:false,packages:'external',alias:{'@shared':'./shared','@':'./client/src'},jsx:'automatic',define:{'import.meta.env':'{}'}}).outputFiles[0].text;
 const m={exports:{}};
 new Function('require','module','exports',code)(require,m,m.exports);
 const props={categoryName:'Meals',chefName:'Kitchen',items:[],subtotal:42};
 const pending=renderToStaticMarkup(React.createElement(m.exports.default,props));
 assert.match(pending,/Delivery and taxes are confirmed at checkout/);
 assert.doesNotMatch(pending,/₹20|Estimated total|To Pay/);
 const bill={subtotalPaise:4200,deliveryFeePaise:3000,platformFeePaise:250,packagingFeePaise:500,
  gstAdditionalPaise:600,discountPaise:900,walletCreditPaise:0,bonusCreditPaise:0,payablePaise:7650};
 const quote={bill,tax:{includedPaise:238,additionalPaise:600},expiresAt:new Date(Date.now()+60000).toISOString()};
 const priced=renderToStaticMarkup(React.createElement(m.exports.default,{...props,quote}));
 assert.match(priced,/Estimated total.*₹76\.50/);
 assert.match(priced,/Estimated delivery fee.*₹30\.00/);
 assert.match(priced,/<details[^>]*>[\s\S]*Packaging fee[\s\S]*Platform fee[\s\S]*Additional GST[\s\S]*GST already included[\s\S]*Coupon discount/);
 const expired=renderToStaticMarkup(React.createElement(m.exports.default,{...props,quote:{...quote,expiresAt:new Date(0).toISOString()}}));
 assert.match(expired,/Estimate expired/);
 assert.doesNotMatch(expired,/₹76\.50|Estimated total|To Pay/);
 const failed=renderToStaticMarkup(React.createElement(m.exports.default,{...props,quote,quoteError:true}));
 assert.match(failed,/Estimate unavailable/);
 assert.doesNotMatch(failed,/₹76\.50|Estimated total/);
});

test('Web cart estimates follow the server delivery version and never display an invalid V2 fee as zero',()=>{
 const build = entryPoint => {
  const code = esbuild.buildSync({
   entryPoints: [entryPoint],bundle:true,platform:'node',format:'cjs',write:false,packages:'external',
   alias:{'@shared':'./shared','@':'./client/src'},jsx:'automatic',define:{'import.meta.env':'{}'}
  }).outputFiles[0].text;
  const m={exports:{}};
  new Function('require','module','exports',code)(require,m,m.exports);
  return m.exports;
 };
 const previousStorage = Object.getOwnPropertyDescriptor(globalThis,'localStorage');
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
  getItem:()=>null, setItem:()=>{}, removeItem:()=>{}
 }});
 try {
  const {useCart} = build('client/src/hooks/use-cart.ts');
  const CartCard = build('client/src/components/CartCard.tsx').default;
  const cart = {categoryId:'meals',categoryName:'Meals',chefId:'kitchen',chefName:'Kitchen',
   chefLatitude:19.07,chefLongitude:72.88,chefFreeDeliveryThreshold:200,
   items:[{id:'p',name:'Meal',price:200,quantity:1,image:null}]};
  const rate = {id:'local',name:'Local',minDistance:'0',maxDistance:'5',price:30,
   minOrderAmount:200,isActive:true,pincode:'400070'};
  useCart.setState({carts:[cart],userLatitude:19.071,userLongitude:72.881,
   isLocationExact:true,deliverySettings:[rate]});
  const preview = (pincode = '400070') => useCart.getState().getAllCartsWithDelivery(pincode)[0];
  assert.equal(preview().deliveryFee,undefined);
  useCart.setState({deliveryPricingVersion:1});
  assert.equal(preview().deliveryFee,0);
  assert.doesNotMatch(renderToStaticMarkup(React.createElement(CartCard,{...preview(),subtotal:200})),/Free delivery unlocked|Estimated total/);
  useCart.setState({deliveryPricingVersion:2});
  for(const price of [80,180,200,250,500]){
   useCart.setState({carts:[{...cart,items:[{...cart.items[0],price}]}]});
   const estimate=preview();
   assert.equal(estimate.deliveryFee,30);
   assert.equal(estimate.freeDeliveryEligible,false);
   const html=renderToStaticMarkup(React.createElement(CartCard,{...estimate,subtotal:price}));
   assert.match(html,/Delivery and taxes are confirmed at checkout/);
   assert.doesNotMatch(html,/₹30|Estimated total|Free delivery|Minimum Order/);
  }
  assert.equal(preview('').deliveryFee,undefined);
  useCart.setState({deliverySettings:[{...rate,price:0}]});
  const unavailable=preview();
  assert.equal(unavailable.deliveryFee,undefined);
  assert.equal(unavailable.pricingUnavailable,true);
  const html=renderToStaticMarkup(React.createElement(CartCard,{...unavailable,subtotal:500}));
  assert.match(html,/Delivery and taxes are confirmed at checkout/);
  assert.doesNotMatch(html,/Free delivery|Minimum Order|₹0(?:<|$)/);
  const small={...cart.items[0],variantId:'small',variantName:'Small'};
  const large={...cart.items[0],variantId:'large',variantName:'Large'};
  useCart.setState({carts:[{...cart,items:[small,large]}]});
  useCart.getState().updateQuantity(cart.categoryId,small.id,3,cart.chefId,small.variantId);
  useCart.getState().updateSpecialInstructions(cart.categoryId,large.id,'Less spicy',cart.chefId,large.variantId);
  const variants=useCart.getState().carts[0].items;
  assert.deepEqual(variants.map(item=>[item.variantName,item.quantity,item.specialInstructions]),
    [['Small',3,undefined],['Large',1,'Less spicy']]);
  useCart.getState().updateQuantity(cart.categoryId,small.id,0,cart.chefId,small.variantId);
  assert.deepEqual(useCart.getState().carts[0].items.map(item=>item.variantId),['large']);
 }finally{
  if(previousStorage)Object.defineProperty(globalThis,'localStorage',previousStorage);
  else delete globalThis.localStorage;
 }
});
