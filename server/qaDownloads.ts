import type { Express } from "express";
import { createHash, timingSafeEqual } from "node:crypto";
import QRCode from "qrcode";

const roles = ["customer","partner","rider"] as const;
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
      if (!item || !/^https:\/\/expo\.dev\/artifacts\/eas\/[\w-]+\.apk$/.test(item.url)
        || !(Date.parse(item.expiry) > Date.now()+60000) || !(Date.parse(item.date) <= Date.now())
        || !/^\d+\.\d+\.\d+$/.test(item.version)) return off;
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
