import { execFile } from "node:child_process";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { renderInvoicePdf, supportsInvoiceText, type InvoicePrint } from "./businessInvoicePdf";

const execute = promisify(execFile);
const currency = (paise:number) => "INR " + (paise / 100).toFixed(2);
const escape = (text:string) => text.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
const supported = /^[\p{Script=Latin}\p{Script=Devanagari}0-9+=<>\p{P}\p{Z}\p{Sc}\t\r\n]+$/u;
const unicodeText = (document:InvoicePrint) => [document.issuer.name,document.issuer.address,document.recipient.name,
  document.recipient.address,...document.lines.map(line=>line.description)];

export function invoiceHtml(document:InvoicePrint) {
  const {issuer,recipient,lines}=document;
  const name=(value:string)=>escape(value.normalize("NFC"));
  const paragraphs=[
    "<header><h1>"+name(document.title)+"</h1><p><strong>"+name(document.number)+"</strong> · Issued "+name(document.issuedDay)+"</p>",
    "<p>Supply date "+name(document.supplyDay)+" · Place of supply "+name(document.placeOfSupply)+"</p>",
    document.originalNumber ? "<p>Original invoice "+name(document.originalNumber)+"</p>" : "",
    "</header><section><h2>Issuer</h2><p>"+name(issuer.name)+"</p><p>"+name(issuer.address)+"</p><p>GSTIN "+name(issuer.gstin),
    issuer.fssai?" · FSSAI "+name(issuer.fssai):"",
    "</p></section><section><h2>Recipient</h2><p>"+name(recipient.name)+"</p><p>"+name(recipient.address)+"</p>",
    recipient.gstin?"<p>GSTIN "+name(recipient.gstin)+"</p>":"",
    "</section><section><h2>Items and tax</h2>",
    ...lines.map(line=>"<article><h3>"+name(line.description)+"</h3><p>Quantity "+line.quantity+" · HSN/SAC "+name(line.code)+
      " · GST "+(line.rateBps/100).toFixed(2)+"%</p><p>Taxable "+currency(line.taxablePaise)+" · Discount "+currency(line.discountPaise)+
      " · Total "+currency(line.totalPaise)+"</p><p>CGST "+currency(line.cgstPaise)+" · SGST "+currency(line.sgstPaise)+
      " · UTGST "+currency(line.utgstPaise)+" · IGST "+currency(line.igstPaise)+"</p></article>"),
    "</section><p class=total><strong>Document total "+currency(lines.reduce((sum,line)=>sum+line.totalPaise,0))+"</strong></p>",
  ];
  return "<!doctype html><html lang=en><meta charset=utf-8><meta http-equiv=Content-Security-Policy "+
    "content=\"default-src 'none'; style-src 'unsafe-inline'\"><title>"+name(document.title)+" "+name(document.number)+"</title>"+
    "<style>@page{size:A4;margin:18mm}body{font:11pt/1.45 'Noto Sans','Noto Sans Devanagari','Nirmala UI',sans-serif;color:#183026}"+
    "h1{font-size:22pt;margin:0 0 8pt}h2{font-size:13pt;margin:12pt 0 3pt}h3{font-size:11pt;margin:0}p{margin:2pt 0}"+
    "section,article{overflow-wrap:anywhere}section:first-of-type,article{break-inside:avoid}article{border-top:1px solid #b6c6bc;padding:6pt 0}"+
    ".total{border-top:2px solid #183026;margin-top:8pt;padding-top:6pt;break-before:avoid}</style><main>"+paragraphs.join("")+"</main>";
}

export async function renderNewInvoice(document:InvoicePrint) {
  const chromium=process.env.ROTIHAI_INVOICE_CHROMIUM;
  if(!chromium){
    if(unicodeText(document).every(supportsInvoiceText)) return renderInvoicePdf(document);
    throw new Error("Install the reviewed Unicode invoice renderer and fonts before issuing this document.");
  }
  if(!isAbsolute(chromium)||unicodeText(document).some(value=>!supported.test(value.normalize("NFC")))){
    throw new Error("The invoice renderer or the requested script requires review.");
  }
  const parent=await realpath(tmpdir());
  const root=await mkdtemp(join(parent,"rotihai-invoice-"));
  try{
    const input=join(root,"invoice.html"), output=join(root,"invoice.pdf");
    await writeFile(input,invoiceHtml(document),{ mode:0o600, flag:"wx" });
    await execute(chromium,["--headless","--no-first-run","--disable-background-networking","--disable-sync",
      "--disable-extensions","--no-pdf-header-footer","--export-tagged-pdf","--user-data-dir="+join(root,"profile"),
      "--print-to-pdf="+output,pathToFileURL(input).href],{timeout:20000,windowsHide:true,maxBuffer:1048576});
    const pdf=await readFile(output);
    if(pdf.subarray(0,5).toString()!=="%PDF-"||pdf.length>10*1024*1024||!pdf.includes(Buffer.from("/StructTreeRoot"))){
      throw new Error("The renderer could not produce a tagged invoice.");
    }
    return pdf;
  }finally{
    const target=await realpath(root);
    if(dirname(target)===parent && basename(target).startsWith("rotihai-invoice-")){
      await rm(target,{recursive:true,maxRetries:10,retryDelay:150});
    }
  }
}
