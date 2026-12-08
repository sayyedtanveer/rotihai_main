import https from 'node:https';
import * as tls from 'node:tls';
import axios from 'axios';
import {validCoordinates} from '../../shared/addressLocation';

// Trust the OS certificate store in addition to Node defaults; certificate verification remains enabled.
// Older runtimes can use NODE_EXTRA_CA_CERTS/NODE_USE_SYSTEM_CA instead.
const readCA=(tls as typeof tls & {getCACertificates?:(type:string)=>string[]}).getCACertificates;
const providerAgent=readCA?new https.Agent({ca:[...readCA('default'),...readCA('system')]}):undefined;
type Input={building?:string;street?:string;area:string;pincode:string;city?:string};
type Result={latitude:number;longitude:number;accuracy:'exact'|'street'|'area'|'pincode';source:string;provider?:string;precision:string;requiresConfirmation:true};
const normalize=(s:string)=>s.toLowerCase().replace(/[^a-z0-9]/g,'');
// Provider metadata is evidence, not a guarantee that a building/entrance was found.
export function providerResult(raw:any,provider:'google'|'google_places'|'openstreetmap',input:Input):Result|null{
  const osm=provider==='openstreetmap',parts=raw.address_components||raw.addressComponents||[];
  const component=(type:string)=>parts.find((c:any)=>c.types?.includes(type));
  const short=(c:any)=>c?.short_name||c?.shortText||'',long=(c:any)=>c?.long_name||c?.longText||'';
  const country=osm?raw.address?.country_code:short(component('country'));
  const postcode=osm?raw.address?.postcode:long(component('postal_code'));
  const locality=osm?(raw.address?.suburb||raw.address?.quarter):long(component('sublocality_level_1'));
  if(locality&&input.area&&!normalize(locality).includes(normalize(input.area))&&!normalize(input.area).includes(normalize(locality)))return null;
  const city=osm?(raw.address?.city||raw.address?.town):long(component('locality'));
  if(country&&country.toLowerCase()!=='in')return null;
  if(postcode&&String(postcode).replace(/\s/g,'')!==input.pincode)return null;
  if(city&&normalize(city)!==normalize(input.city||'Mumbai')&&!(normalize(city)==='bombay'&&normalize(input.city||'Mumbai')==='mumbai'))return null;
  const latitude=Number(osm?raw.lat:raw.geometry?.location?.lat??raw.location?.latitude),longitude=Number(osm?raw.lon:raw.geometry?.location?.lng??raw.location?.longitude);
  if(!validCoordinates(latitude,longitude))return null;
  // India bounds also reject obviously misplaced results when country metadata is missing.
  if(latitude<6||latitude>38||longitude<68||longitude>98)return null;
  let accuracy:Result['accuracy']='area';
  if(osm){if(raw.address?.house_number&&(raw.class==='building'||raw.addresstype==='building'||raw.type==='house'))accuracy='exact';else if(['road','street'].includes(raw.addresstype)||raw.class==='highway')accuracy='street';}
  else if(provider==='google'){
    if(!raw.partial_match&&raw.geometry?.location_type==='ROOFTOP'&&(component('street_number')||component('premise')||raw.types?.includes('premise')))accuracy='exact';
    else if(raw.geometry?.location_type==='RANGE_INTERPOLATED'||raw.types?.includes('route'))accuracy='street';
  }else if(raw.types?.includes('route'))accuracy='street'; // Places has no rooftop accuracy contract.
  return {latitude,longitude,accuracy,source:provider==='google_places'?'google':provider,provider,precision:accuracy==='exact'?'rooftop':accuracy,requiresConfirmation:true};
}
export async function geocodeAddress(input:Input,getAreas:()=>Promise<any[]>,http:any=axios,clock=Date.now):Promise<Result|null>{
  const deadline=clock()+11500,key=process.env.GOOGLE_MAPS_API_KEY;
  const timeout=()=>Math.max(1,Math.min(2800,deadline-clock()));
  const attempt=async(fn:()=>Promise<any>)=>{if(clock()>=deadline)return null;try{return await fn();}catch(e:any){
    const code=String(e?.code||'');
    // Do not log provider request URLs, API keys or customer address text.
    console.warn('[GEOCODE-FULL] Provider unavailable',code.includes('CERT')||code.includes('VERIFY')?'TLS trust failure: configure NODE_USE_SYSTEM_CA=1 or NODE_EXTRA_CA_CERTS with your trusted CA':code||'REQUEST_FAILED');return null;
  }};
  const query=(building:boolean)=>[building?input.building:'',input.street,input.area,input.pincode,input.city||'Mumbai','India'].filter(Boolean).join(', ');
  if(key){
    const response=await attempt(()=>http.get('https://maps.googleapis.com/maps/api/geocode/json',{params:{address:query(true),components:'country:IN|postal_code:'+input.pincode,key},httpsAgent:providerAgent,timeout:timeout()}));
    for(const raw of response?.data?.results||[]){const r=providerResult(raw,'google',input);if(r)return r;}
    const places=await attempt(()=>http.post('https://places.googleapis.com/v1/places:searchText',{textQuery:query(true),regionCode:'IN'},{headers:{'X-Goog-Api-Key':key,'X-Goog-FieldMask':'places.location,places.addressComponents,places.types'},httpsAgent:providerAgent,timeout:timeout()}));
    for(const raw of places?.data?.places||[]){const r=providerResult(raw,'google_places',input);if(r)return r;}
  }
  // At most two bounded OSM calls; never run full/street/area ten-second retries.
  for(const q of Array.from(new Set([query(true),[input.area,input.pincode,input.city||'Mumbai','India'].join(', ')]))){
    const response=await attempt(()=>http.get('https://nominatim.openstreetmap.org/search',{params:{q,format:'jsonv2',addressdetails:1,countrycodes:'in',limit:3},headers:{'User-Agent':'RotiHai/1.0 address-confirmation','Accept-Language':'en'},httpsAgent:providerAgent,timeout:timeout()}));
    for(const raw of response?.data||[]){const r=providerResult(raw,'openstreetmap',input);if(r)return r;}
  }
  const areas=await getAreas();
  const area=areas.find(a=>a.isActive&&a.pincodes?.some((p:any)=>String(p).trim()===input.pincode)&&validCoordinates(a.latitude,a.longitude));
  return area?{latitude:area.latitude,longitude:area.longitude,accuracy:'pincode',precision:'pincode',source:'admin_data',requiresConfirmation:true}:null;
}
