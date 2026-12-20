import {test} from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { randomBytes } from "node:crypto";
import { fileError,MiB,signature,validateSelection } from "../shared/evidenceLimits";
import { screenStaticPng,processDocument,pdfPolicy,validateInput } from "../server/documentProcessing";
import { digest,sealEvidence } from "../server/onboardingPrivateData";

test("5 MB applies only to image evidence on kitchen configuration",()=>{
 for(const type of ["image/jpeg","image/png","application/pdf"]){
   assert.equal(fileError("legal_identity",type,2*MiB),undefined);
   assert.ok(fileError("legal_identity",type,2*MiB+1));
   assert.ok(fileError("menu_readiness",type,5*MiB+1));
   assert.equal(!fileError("menu_readiness",type,5*MiB),type!=="application/pdf");
 }
 assert.ok(fileError("legal_identity","image/svg+xml",10));
 assert.ok(fileError("legal_identity","image/png",0));
});
test("client and server reject disguised or corrupted evidence",async()=>{
 const file=new File(["%PDF-1.7"],"photo.jpg",{type:"image/jpeg"});
 await assert.rejects(validateSelection(file,"legal_identity"));
 assert.throws(()=>validateInput("legal_identity",{bytes:Buffer.from("%PDF-1.7"),mediaType:"application/pdf"}));
 await assert.rejects(processDocument("legal_identity",{bytes:Buffer.from([255,216,255,0,0,0,255,217]),mediaType:"image/jpeg"},false));
});
test("no amplification or metadata leakage, orientation preserved",async()=>{
 const input=await sharp(randomBytes(600*800*3),{raw:{width:600,height:800,channels:3}}).jpeg({quality:100}).withMetadata({orientation:6}).toBuffer();
 const stored=await processDocument("legal_identity",{bytes:input,mediaType:"image/jpeg"},false);
 const info=await sharp(stored.bytes).metadata();
 assert.equal(info.width,800);assert.equal(info.height,600);
 assert.ok(!info.exif);assert.ok(stored.bytes.length<=input.length);
 assert.equal(stored.originalHash,digest(input));assert.equal(stored.storedHash,digest(stored.bytes));
});
test("small PNG stays byte identical and kitchen photos respect aspect ratio",async()=>{
 const small=await sharp({create:{width:20,height:15,channels:3,background:"white"}}).png().toBuffer();
 assert.equal(signature(small),"image/png");
 assert.deepEqual((await processDocument("bank_beneficiary",{bytes:small,mediaType:"image/png"},false)).bytes,small);
 const large=await sharp(randomBytes(2600*1300*3),{raw:{width:2600,height:1300,channels:3}}).jpeg({quality:90}).toBuffer();
 const stored=await processDocument("menu_readiness",{bytes:large,mediaType:"image/jpeg"},false);
 const info=await sharp(stored.bytes).metadata();
 assert.ok(info.width<=2200);assert.equal(info.width,2*info.height);
 assert.ok(stored.bytes.length<large.length);
});
test("PDF inspection rejects active content and over-limit pages and flags signatures",()=>{
 const report=(extra:string,pages=1)=>JSON.stringify({qpdf:[{[extra]:true}],pages:Array(pages).fill({})});
 for(const key of ["/JavaScript","/Launch","/EmbeddedFiles","/OpenAction"])assert.throws(()=>pdfPolicy(report(key)));
 assert.throws(()=>pdfPolicy(report("/Page",21)));
 assert.equal(pdfPolicy(report("/ByteRange")).signed,true);
 assert.equal(pdfPolicy(report("/Page")).signed,false);
});
test("encrypted private reads bind the case and revision, verify checksums and preserve database reads",async()=>{
 process.env.DATABASE_URL="postgresql://localhost:1/unreachable";
 process.env.ROTIHAI_ONBOARDING_EVIDENCE_KEY=randomBytes(32).toString("base64");
 const {readDocument}=await import("../server/privateDocuments");
 const input=Buffer.from("SYNTHETIC ONLY"), context="document:caseA:identity:2", checksum=digest(input);
 const {ciphertext,...tag}=sealEvidence(input,context);
 const mock={get:async()=>Buffer.from(ciphertext,"base64"),put:async()=>{},remove:async()=>{}};
 const ref={...tag,provider:"r2",key:"opaque"};
 assert.deepEqual(await readDocument(ref,context,checksum,mock),input);
 assert.deepEqual(await readDocument({...tag,ciphertext},context,checksum,mock),input);
 await assert.rejects(readDocument(ref,"document:caseB:identity:2",checksum,mock));
 await assert.rejects(readDocument(ref,context,"invalid",mock));
 await assert.rejects(readDocument(ref,context,checksum,{...mock,get:async()=>randomBytes(14)}));
});

test("static QA PNG screening requires reproducible pixels and a single complete stream",async()=>{
 const generate=()=>sharp({create:{width:180,height:120,channels:4,background:"white"}});
 const clean=await generate().png().toBuffer();
 await screenStaticPng(clean);
 const damaged=Buffer.from(clean);damaged[40]^=1;
 for(const file of [damaged,Buffer.concat([clean,clean]),clean.subarray(0,-12),
   await generate().withMetadata().png().toBuffer(),await generate().jpeg().toBuffer(),
   await sharp({create:{width:4097,height:2,channels:3,background:"white"}}).png().toBuffer()])
   await assert.rejects(screenStaticPng(file));
});

test("QA worker accepts only a signed job and rejects changed or foreign reports",async()=>{
 const {generateKeyPairSync,sign,randomUUID}=await import("node:crypto");
 const {validWorkerSignature,requestScan}=await import("../server/qaDocumentScanner");
 const keys=generateKeyPairSync("ed25519");
 const pub=keys.publicKey.export({type:"spki",format:"der"}).toString("base64");
 const body={time:Date.now(),nonce:randomUUID(),action:"report",report:{hash:"abc",verdict:"rejected"}};
 const sig=sign(null,Buffer.from("rotihai-qa-scan-v1\n"+JSON.stringify(body)),keys.privateKey).toString("base64");
 assert.equal(validWorkerSignature(pub,body,sig),true);
 assert.equal(validWorkerSignature(pub,{...body,report:{...body.report,verdict:"clean"}},sig),false);
 assert.equal(validWorkerSignature("invalid",body,sig),false);
 assert.throws(()=>requestScan(Buffer.from("test"),"image/png"));
});
