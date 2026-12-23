import type { Express } from "express";
import { createHash, timingSafeEqual } from "node:crypto";
import QRCode from "qrcode";
import {GetObjectCommand,HeadObjectCommand,S3Client} from "@aws-sdk/client-s3";
import {getSignedUrl} from "@aws-sdk/s3-request-presigner";

const roles = ["customer","partner","rider"] as const;
type Role = typeof roles[number];
const Bucket = "rotihai-qa-apks";
const mime = "application/vnd.android.package-archive";

// Separate, read-only credentials scoped to the APK bucket. Never use the document store.
async function privateBuild(role:Role, item:Record<string,unknown>) {
  const {QA_APK_R2_ACCESS_KEY_ID:accessKeyId,QA_APK_R2_SECRET_ACCESS_KEY:secretAccessKey} = process.env;
  const {sha256,bytes} = item;
  const account = process.env.QA_APK_R2_ACCOUNT_ID;
  if (process.env.ROTIHAI_HOSTED_QA !== "true" || !accessKeyId || !secretAccessKey ||
      !account || !/^[a-f0-9]{32}$/.test(account) ||
      typeof sha256 !== "string" || !/^[a-f0-9]{64}$/.test(sha256) ||
      typeof bytes !== "number" || !Number.isSafeInteger(bytes) || bytes < 4 || bytes > 250_000_000) return {role};
  const client = new S3Client({region:"auto", endpoint:`https://${account}.r2.cloudflarestorage.com`,
    credentials:{accessKeyId,secretAccessKey},forcePathStyle:true,maxAttempts:1,
    requestChecksumCalculation:"WHEN_REQUIRED",responseChecksumValidation:"WHEN_REQUIRED"});
  const object = {Bucket,Key:`android/${role}/${sha256}.apk`};
  try {
    const head = await client.send(new HeadObjectCommand(object),{abortSignal:AbortSignal.timeout(8000)});
    if(head.ContentLength !== bytes || head.Metadata?.sha256 !== sha256 || head.ContentType !== mime) return {role};
    const ttl = Math.min(300,Math.floor((Date.parse(String(item.expiry))-Date.now())/1000));
    if (!(ttl > 60)) return {role};
    const expiry = new Date(Date.now()+ttl*1000).toISOString();
    const url = await getSignedUrl(client,new GetObjectCommand(object),{expiresIn:ttl});
    return {role,url,expiry,bytes,sha256,version:item.version,date:item.date,
      notes:String(item.notes||"Internal Android build").slice(0,180),qr:await QRCode.toDataURL(url,{margin:2,width:320})};
  } catch {return {role};}
  finally {client.destroy();}
}

export function installQaDownloads(app: Express) {
  app.post("/api/qa-downloads", async (req, res) => {
    res.set("Cache-Control","private, no-store");
    const hash = process.env.QA_DOWNLOAD_KEY_SHA256 || "";
    const key = req.get("Authorization")?.match(/^Bearer ([a-f0-9]{64})$/i)?.[1];
    if (!key || !/^[0-9a-f]{64}$/.test(hash) ||
        !timingSafeEqual(createHash("sha256").update(key).digest(), Buffer.from(hash,"hex"))) {
      return res.sendStatus(403);
    }
    let config;
    try { config = JSON.parse(process.env.QA_ANDROID_BUILDS || "{}"); }
    catch { return res.sendStatus(503); }
    res.json(await Promise.all(roles.map(async role => {
      const item = config?.[role];
      const off = {role};
      if (!item
        || !(Date.parse(item.expiry) > Date.now()+60000) || !(Date.parse(item.date) <= Date.now())
        || !/^\d+\.\d+\.\d+$/.test(item.version)) return off;
      if (item.source === "r2") return privateBuild(role,item);
      if (item.source || !/^https:\/\/expo\.dev\/artifacts\/eas\/[\w-]+\.apk$/.test(item.url)) return off;
      try {
        const response = await fetch(item.url,{headers:{Range:"bytes=0-3"},signal:AbortSignal.timeout(10000)});
        const reader = response.body?.getReader();
        const bytes = (await reader?.read())?.value;
        await reader?.cancel();
        if (!response.ok || !bytes || bytes[0]!==80 || bytes[1]!==75 || bytes[2]!==3 || bytes[3]!==4) return off;
        return {role,url:item.url,version:item.version,expiry:item.expiry,date:item.date,
          notes:String(item.notes||"Internal Android build").slice(0,180),qr:await QRCode.toDataURL(item.url,{margin:2,width:240})};
      } catch { return off; }
    })));
  });
}
