import type { InvoiceLine } from "./businessInvoiceModel";

export type InvoicePrint = {
  title:string; number:string; issuedDay:string; supplyDay:string; placeOfSupply:string;
  issuer:{name:string;address:string;gstin:string;fssai?:string};
  recipient:{name:string;address:string;gstin?:string};
  lines:InvoiceLine[]; originalNumber?:string;
};

const price=(amount:number)=>"INR "+(amount/100).toFixed(2);
const safe=(value:string)=>Array.from(value.normalize("NFKC")).map(c=>c.charCodeAt(0)>=32 && c.charCodeAt(0)<=126?c:"?").join("")
  .replace(/[\\()]/g,"\\$&");
export const supportsInvoiceText=(value:string)=>/^[\x20-\x7e\r\n\t]*$/.test(value.normalize("NFKC"));

function wrap(value:string,max:number) {
  const lines:string[]=[];
  for(const paragraph of value.trim().split(/\r?\n/)){
    let row="";
    for(const word of paragraph.split(/\s+/)){
      if(row && row.length+word.length+1>max){lines.push(row);row="";}
      const parts=word.match(new RegExp(".{1,"+max+"}","g")) ?? [];
      for(const part of parts.slice(0,-1)) lines.push(part);
      row=[row,parts.at(-1)].filter(Boolean).join(" ");
    }
    lines.push(row);
  }
  return lines;
}

export function renderInvoicePdf(document:InvoicePrint) {
  const pages:string[][]=[];
  let page:string[]=[];
  let y=0;
  const text=(value:string,x:number,size=11,bold=false)=>{
    page.push("BT /"+(bold?"Bold":"Regular")+" "+size+" Tf "+x+" "+y+" Td ("+safe(value)+") Tj ET");
  };
  const row=(line:string,bold=false)=>{text(line,48,11,bold);y-=16;};
  const start=()=>{
    page=[];pages.push(page); y=787;
    page.push("0.12 0.26 0.18 rg");
    text(document.title,48,21,true);y-=35;
    row(document.number+"  |  Issued "+document.issuedDay,true);
    row("Supply date "+document.supplyDay+"  |  Place of supply "+document.placeOfSupply);
    if(document.originalNumber) row("Original invoice "+document.originalNumber);
    y-=8;
  };
  start();
  row("Issuer",true);
  for(const line of wrap(document.issuer.name+" - "+document.issuer.address,86))row(line);
  row("GSTIN "+document.issuer.gstin+(document.issuer.fssai?"  |  FSSAI "+document.issuer.fssai:""));
  y-=8;row("Recipient",true);
  for(const line of wrap(document.recipient.name+" - "+document.recipient.address,86))row(line);
  if(document.recipient.gstin)row("GSTIN "+document.recipient.gstin);
  y-=10;
  for(const [index,line] of document.lines.entries()){
    const description=wrap(line.description,82);
    const roomForTotal=index===document.lines.length-1 ? 24 : 0;
    if(y<90+roomForTotal+description.length*16)start();
    for(const part of description)row(part,true);
    row("Qty "+line.quantity+"  |  HSN/SAC "+line.code+"  |  GST "+(line.rateBps/100).toFixed(2)+"%");
    row("Taxable "+price(line.taxablePaise)+"  |  Discount "+price(line.discountPaise)+"  |  Total "+price(line.totalPaise));
    row("CGST "+price(line.cgstPaise)+"  SGST "+price(line.sgstPaise)+"  UTGST "+price(line.utgstPaise)+"  IGST "+price(line.igstPaise));
    y-=8;
  }
  row("Document total "+price(document.lines.reduce((sum,line)=>sum+line.totalPaise,0)),true);
  const objects:string[]=[
    "<< /Type /Catalog /Pages 2 0 R >>","",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>",
  ];
  const children:number[]=[];
  for(const [index,content] of pages.entries()){
    const streamId=objects.length+1;
    const stream=content.join("\n")+"\nBT /Regular 9 Tf 48 35 Td (RotiHai | "+(index+1)+" / "+pages.length+") Tj ET\n";
    objects.push("<< /Length "+Buffer.byteLength(stream)+" >>\nstream\n"+stream+"endstream");
    children.push(objects.length+1);
    objects.push("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /Regular 3 0 R /Bold 4 0 R >> >> /Contents "+streamId+" 0 R >>");
  }
  objects[1]="<< /Type /Pages /Count "+children.length+" /Kids ["+children.map(id=>id+" 0 R").join(" ")+"] >>";
  let pdf="%PDF-1.4\n";
  const offsets=[0];
  for(const [index,object] of objects.entries()){
    offsets.push(Buffer.byteLength(pdf));pdf+=(index+1)+" 0 obj\n"+object+"\nendobj\n";
  }
  const xref=Buffer.byteLength(pdf);
  pdf+="xref\n0 "+offsets.length+"\n0000000000 65535 f \n";
  pdf+=offsets.slice(1).map(offset=>String(offset).padStart(10,"0")+" 00000 n \n").join("");
  pdf+="trailer\n<< /Size "+offsets.length+" /Root 1 0 R >>\nstartxref\n"+xref+"\n%%EOF\n";
  return Buffer.from(pdf);
}
