// Shared rules for a customer's single default delivery address. No pricing policy here.
export const addressFields = ['building','street','area','city','pincode','landmark'] as const;
export function validCoordinates(lat: unknown, lon: unknown): boolean {
  return typeof lat==='number' && typeof lon==='number' && Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat)<=90 && Math.abs(lon)<=180;
}
const text=(v:unknown)=>typeof v==='string'?v.trim():typeof v==='number'?String(v):'';
export function savedAddress(user:any):Record<string,string>|null {
  if(user?.addressBuilding!=null || user?.addressPincode!=null) return Object.fromEntries(addressFields.map(k=>[k,text(user['address'+k[0].toUpperCase()+k.slice(1)])]));
  if(!user?.address)return null;
  let a:any;try{a=JSON.parse(user.address);}catch{a={building:user.address};}
  if(!a || typeof a!=='object'||Array.isArray(a))return null;
  return Object.fromEntries(addressFields.map(k=>[k,text(a[k]||a['address'+k[0].toUpperCase()+k.slice(1)]||(k==='building'?a.houseNumber:k==='area'?a.areaName:''))]));
}
export const addressIdentity=(a:any)=>['building','street','area','city','pincode'].map(k=>text(a?.[k]||(k==='city'?'Mumbai':'')).toLowerCase().replace(/\s+/g,' ')).join('|');
export function addressProfile(user:any){
  return {...Object.fromEntries(addressFields.map(k=>['address'+k[0].toUpperCase()+k.slice(1),user['address'+k[0].toUpperCase()+k.slice(1)]??null])),locationSource:user.locationSource??'legacy',locationPrecision:user.locationPrecision??'legacy',locationConfirmed:user.locationConfirmed===true,locationConfirmedAt:user.locationConfirmedAt??null};
}
// Only called with the authenticated customer's stored profile. Never accepts an owner ID.
export function addressUpdate(body:any,user:any,now=new Date()):Record<string,any>{
  let next=body.defaultDeliveryAddress;
  if(next===undefined&&typeof body.address==='string'){
    try{const parsed=JSON.parse(body.address);if(parsed&&typeof parsed==='object'&&!Array.isArray(parsed)&&parsed.building&&parsed.street&&parsed.area&&parsed.pincode)next=parsed;}catch{/* Unsplit historical text remains intact. */}
  }
  if(next!==undefined && (!next||typeof next!=='object'||Array.isArray(next)))throw new Error('Provide a valid delivery address.');
  const update:Record<string,any>={};
  const lat=body.latitude??next?.latitude,lon=body.longitude??next?.longitude;
  if((lat!==undefined||lon!==undefined)&&!validCoordinates(lat,lon))throw new Error('Provide valid latitude and longitude together.');
  if(next){
    const fields=Object.fromEntries(addressFields.map(k=>[k,text(next[k])])) as Record<string,string>;
    if(addressFields.some(k=>fields[k].length>500)||!/^\d{6}$/.test(fields.pincode)||!fields.building||!fields.street||!fields.area)throw new Error('Complete building, street, area and six-digit pincode.');
    const old=savedAddress(user),changed=addressIdentity(old)!==addressIdentity(fields);
    const moved=lat!==undefined&&(Number(user.latitude)!==lat||Number(user.longitude)!==lon);
    const confirmed=next.locationConfirmed===true;
    if(confirmed&&!validCoordinates(lat,lon))throw new Error('Confirm the delivery location before saving.');
    // New clients identify themselves via this metadata. Old clients remain compatible but cannot retain stale confirmation.
    if(next.locationConfirmed!==undefined&&!confirmed&&(changed||moved))throw new Error('Confirm the updated delivery location before saving.');
    for(const k of addressFields)update['address'+k[0].toUpperCase()+k.slice(1)]=fields[k]||null;
    const retained=!changed&&!moved&&user.locationConfirmed===true;
    update.locationConfirmed=confirmed||retained;
    update.locationConfirmedAt=confirmed?now:retained?user.locationConfirmedAt:null;
    update.locationSource=confirmed?'customer_pin':retained?user.locationSource:'legacy';
    update.locationPrecision=confirmed?'customer_selected':retained?user.locationPrecision:'legacy';
    update.address=JSON.stringify({...fields,locationSource:update.locationSource,locationPrecision:update.locationPrecision,locationConfirmed:update.locationConfirmed});
    if(changed&&lat===undefined){update.latitude=null;update.longitude=null;}
  }else if(body.address!==undefined){
    if(typeof body.address!=='string'||body.address.length>3000)throw new Error('Provide a valid address.');
    if(body.address!==user.address){for(const k of addressFields)update['address'+k[0].toUpperCase()+k.slice(1)]=null;update.locationConfirmed=false;update.locationConfirmedAt=null;update.locationSource='legacy';update.locationPrecision='legacy';if(lat===undefined){update.latitude=null;update.longitude=null;}}
    update.address=body.address.trim();
  }
  if(lat!==undefined){update.latitude=lat;update.longitude=lon;if(!next&&(Number(user.latitude)!==lat||Number(user.longitude)!==lon)){update.locationConfirmed=false;update.locationConfirmedAt=null;update.locationSource='legacy';update.locationPrecision='legacy';}}
  return update;
}

// Reuse the same mapper for accounts created by checkout/payment, not just profile PUT.
export function orderAddressUpdate(order:any,user:any={}){
  const fields={building:text(order.addressBuilding),street:text(order.addressStreet),area:text(order.addressArea),city:text(order.addressCity)||'Mumbai',pincode:text(order.addressPincode),landmark:text(order.addressLandmark)};
  if(!fields.building||!fields.street||!fields.area||!/^\d{6}$/.test(fields.pincode))return {};
  const latitude=order.customerLatitude??order.billingSnapshot?.input?.latitude,longitude=order.customerLongitude??order.billingSnapshot?.input?.longitude;
  const point=validCoordinates(latitude,longitude)?{latitude,longitude}:{};
  return addressUpdate({defaultDeliveryAddress:{...fields,...(order.locationConfirmed===true&&'latitude' in point?{locationConfirmed:true}:{})},...point},user);
}
// Old registration/subscription clients may still send JSON in address. Split it safely on every write.
export function legacyUserAddressUpdate(input:any,user:any={}){
  if(typeof input.address!=='string'||addressFields.some(k=>input['address'+k[0].toUpperCase()+k.slice(1)]!==undefined))return {};
  const coordinates=validCoordinates(input.latitude,input.longitude)?{latitude:input.latitude,longitude:input.longitude}:{};
  let value=input.address;
  try{const parsed=JSON.parse(value);if(parsed&&typeof parsed==='object'&&!Array.isArray(parsed)){const fields=savedAddress({address:value});if(fields?.building&&fields.street&&fields.area&&/^\d{6}$/.test(fields.pincode))value=JSON.stringify(fields);}}catch{}
  const update=addressUpdate({address:value,...coordinates},user);
  if(input.latitude===null||input.longitude===null){
    update.latitude=null;update.longitude=null;update.locationConfirmed=false;update.locationConfirmedAt=null;update.locationSource='legacy';update.locationPrecision='legacy';
    try{const mirror=JSON.parse(update.address);if(mirror&&typeof mirror==='object')update.address=JSON.stringify({...mirror,locationConfirmed:false,locationSource:'legacy',locationPrecision:'legacy'});}catch{}
  }
  return update;
}

export function needsMapSelection(precision:string,selected=false){return !selected&&!['rooftop','customer_selected'].includes(precision);}
