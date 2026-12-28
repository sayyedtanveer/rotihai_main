const offset = "+05:30";
export function couponTimestamp(input:unknown,end:boolean){
  if(typeof input!=="string" || !/^\d{4}-\d\d-\d\d$/.test(input))return input instanceof Date?input:new Date(String(input));
  const date=new Date(input+"T00:00:00"+offset);
  if(!Number.isFinite(date.getTime()) || couponDay(date)!==input)return new Date(NaN);
  return new Date(date.getTime()+(end?86400000-1:0));
}
export function couponDay(input:string|Date){
  return new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(input));
}
