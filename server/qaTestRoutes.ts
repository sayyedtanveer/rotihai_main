import type { Express } from "express";
import { z } from "zod";
import { sql,eq } from "drizzle-orm";
import { db } from "@shared/db";
import { users } from "@shared/schema";
import { storage } from "./storage";
import { issueReturnPass,readReturnPass,readTestSession,issueTestSession,newTestNumber,testWindow } from "./qaTestProfile";
import { qaRecipientAllowed } from "./hostedQaPolicy";

const input=z.object({name:z.string().trim().min(1).max(80)}).strict();

export function installTestProfiles(app:Express) {
  app.post("/api/qa/customer-test-return",async(req,res)=>{
    res.set("Cache-Control","private, no-store");
    if(!testWindow()) return res.status(403).json({message:"QA test access has ended."});
    const pass=req.get("Authorization")?.match(/^Bearer ([^ ]{1,2048})$/)?.[1] || "";
    const owner=readReturnPass(pass) ?? readTestSession(pass);
    if(!owner || !z.object({}).strict().safeParse(req.body).success)
      return res.status(401).json({message:"Your QA sign-in has expired."});
    try {
      const user=await storage.getUser(owner.userId);
      if(!user || user.id!==owner.userId || user.phone!==owner.phone || qaRecipientAllowed("phone",user.phone))
        return res.status(403).json({message:"Your saved QA profile is unavailable."});
      const profile={id:user.id,name:user.name,phone:user.phone};
      return res.json({qaTest:true,user:profile,accessToken:issueTestSession(profile),returnPass:issueReturnPass(profile)});
    } catch {return res.status(503).json({message:"Could not reopen your QA profile. Please try again."});}
  });

  const counts=new Map<string,number>();
  let reset=0,total=0;
  app.post("/api/qa/customer-test-session",async(req,res)=>{
    res.set("Cache-Control","private, no-store");
    if (!testWindow()) return res.status(403).json({message:"QA test access is closed. Ask the QA lead for the latest app."});
    const parsed=input.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({message:"Please enter a valid test name."});
    if (Date.now()>=reset) {counts.clear();total=0;reset=Date.now()+600000;}
    const key=req.ip||"unknown",count=counts.get(key)||0;
    if (count>=12 || total>=100) return res.status(429).json({message:"Too many test sign-ins. Try again in ten minutes."});
    counts.set(key,count+1);total++;
    try {
      // Never look up or sign in as the submitted phone. Allocate a fresh user under
      // the same transaction lock and duplicate checks as customer registration.
      const phone=newTestNumber();
      if (qaRecipientAllowed("phone",phone)) throw Error("Reserved contact");
      const result=await db.transaction(async tx=>{
        const user=await storage.reserveGuestReferralCustomer(phone,tx);
        const prior=await tx.execute(sql`SELECT 1 WHERE EXISTS (SELECT FROM orders WHERE phone=${phone})
          OR EXISTS (SELECT FROM subscriptions WHERE phone=${phone})
          OR EXISTS (SELECT FROM pending_checkouts WHERE phone=${phone})`);
        if(prior.rows.length) throw Error("Existing activity");
        const name=parsed.data.name;
        await tx.update(users).set({name}).where(eq(users.id,user.id));
        const profile={id:user.id,name,phone};
        return {qaTest:true,user:profile,accessToken:issueTestSession(profile),returnPass:issueReturnPass(profile)};
      });
      return res.status(201).json(result);
    } catch {
      return res.status(503).json({message:"Could not open a fresh QA profile. Please try again."});
    }
  });
}
