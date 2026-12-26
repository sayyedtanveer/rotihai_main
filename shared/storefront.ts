// The ID is the immutable routing key. The readable suffix is never used for lookup.
export function storefrontPath(id:string,name:string){
  if(!/^[a-zA-Z0-9_-]{1,128}$/.test(id)) throw Error("Invalid storefront identifier");
  const label=name.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu,"-");
  const slug=Array.from(label).slice(0,48).join("").replace(/^-+|-+$/g,"") || "menu";
  return "/order/"+id+"/"+encodeURIComponent(slug);
}
