import {createCipheriv,createDecipheriv,hkdfSync,randomBytes} from "node:crypto";
function material(secret:string){
  return Buffer.from(hkdfSync("sha256",secret,"rotihai-direct","journey-v1",32));
}
export function seal(secret:string,scope:string,value:unknown){
  const nonce=randomBytes(12);
  const cipher=createCipheriv("aes-256-gcm",material(secret),nonce);
  cipher.setAAD(Buffer.from(scope));
  const encrypted=Buffer.concat([cipher.update(JSON.stringify(value),"utf8"),cipher.final()]);
  return Buffer.concat([nonce,cipher.getAuthTag(),encrypted]).toString("base64url");
}
export function unseal<T>(secret:string,scope:string,value:string):T{
  const raw=Buffer.from(value,"base64url");
  const cipher=createDecipheriv("aes-256-gcm",material(secret),raw.subarray(0,12));
  cipher.setAAD(Buffer.from(scope));
  cipher.setAuthTag(raw.subarray(12,28));
  return JSON.parse(Buffer.concat([cipher.update(raw.subarray(28)),cipher.final()]).toString("utf8"));
}
