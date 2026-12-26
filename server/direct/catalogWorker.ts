import {randomUUID} from "node:crypto";
import type {PoolClient} from "pg";
import type {Runtime} from "./store";
import type {Context} from "./journey";
import {configSchema} from "./journey";
import {scope} from "./protocol";
import {productsFor,fingerprint,graph,reconcile,type Binding} from "./nativeCatalog";

// Missing photos are text-menu only. All other exclusions still block native
// presentation. Only submit the exact SKUs reconciled with this binding.
export function coversPhotoMenu(b:Binding,items:Context["catalog"],rows:ReturnType<typeof productsFor>){
  return rows.length>0 && items.every(i=>i.chef===b.chef_id && !!i.categoryId && b.eligible_categories.includes(i.categoryId))
    && rows.length===items.filter(i=>!!i.image).length;
}

export function canInspectCatalog(rt:Runtime){
  return rt.env==="qa" && scope(process.env)==="qa" && !!rt.shared && !!rt.pilot && rt.allowed();
}
export function catalogEnabled(rt:Runtime){
  return canInspectCatalog(rt) && process.env.DIRECT_META_CATALOG_QA==="true";
}
const matches=`c.environment='qa' AND c.shared_qa AND c.provider='meta_qa' AND c.status='active'
 AND c.revoked_at IS NULL AND b.enabled AND c.id=b.connection_id AND c.chef_id=b.chef_id
 AND c.business_account_id=b.waba AND c.phone_number_id=b.phone`;
type Row=Binding&{fingerprint:string;address_flow?:string;journey_config:unknown};
function route(rt:Runtime,b:Row){
  if(!rt.pilot?.matches(b.connection_id,b.chef_id,b.waba,b.phone))return;
  const phone=rt.pilot.hotels.find(h=>h.connection===b.connection_id)?.displayNumber;
  return phone?"https://wa.me/"+phone.slice(1):undefined;
}
export async function syncOne(rt:Runtime,dependencies?:{menu:typeof import("./catalog").catalog;call:ReturnType<typeof graph>}){
  if(!catalogEnabled(rt))return;
  const lease=randomUUID();
  const {rows:[b]}=await rt.pool.query<Row>(`WITH picked AS (
    SELECT b.connection_id,c.journey_config FROM wa_catalog_bindings b,wa_connections c
    JOIN chefs h ON h.id=c.chef_id JOIN wa_settings s ON s.environment=c.environment
    WHERE ${matches} AND s.enabled AND h.is_verified AND h.is_active AND b.due_at<=now()
      AND c.id=ANY($1::uuid[]) AND EXISTS(SELECT 1 FROM partner_users p WHERE p.chef_id=c.chef_id)
    ORDER BY b.due_at LIMIT 1 FOR UPDATE OF b SKIP LOCKED)
    UPDATE wa_catalog_bindings x SET lease=$2,due_at=now()+interval '3 minutes'
    FROM picked WHERE picked.connection_id=x.connection_id RETURNING x.*,picked.journey_config`,[rt.pilot!.connections,lease]);
  if(!b)return;
  let result="retry",count=0,stamp="";
  try{
    const link=route(rt,b);
    if(!link||!b.eligible_categories.length)throw Error("scope");
    const cfg=configSchema.parse(b.journey_config);
    const load=dependencies?.menu??(await import("./catalog")).catalog;
    const ctx=await load(b.chef_id,cfg,"sync","sync");
    const rows=productsFor(b,ctx.catalog,cfg.name,link);
    count=rows.length;stamp=fingerprint(rows);
    const call=dependencies?.call??graph(process.env.DIRECT_CATALOG_TOKEN||"");
    result=await reconcile(b,rows,async(path,data)=>{
      if(!catalogEnabled(rt)||!route(rt,b))throw Error("scope");
      if(data){
        const ok=await rt.pool.query(`SELECT 1 FROM wa_catalog_bindings b,wa_connections c
          WHERE ${matches} AND b.connection_id=$1 AND b.lease=$2 AND b.catalog=$3 AND b.business=$4
          AND b.eligible_categories=$5 AND b.due_at>now() AND c.journey_config=$6
          AND b.waba=$7 AND b.phone=$8 AND b.chef_id=$9
          AND EXISTS(SELECT 1 FROM wa_settings WHERE environment='qa' AND enabled)
          AND EXISTS(SELECT 1 FROM chefs WHERE id=b.chef_id AND is_active AND is_verified)
          AND EXISTS(SELECT 1 FROM partner_users WHERE chef_id=b.chef_id)`,
          [b.connection_id,lease,b.catalog,b.business,b.eligible_categories,JSON.stringify(cfg),b.waba,b.phone,b.chef_id]);
        if(!ok.rowCount)throw Error("scope");
      }
      return call(path,data);
    });
    if(result==="synced" && !coversPhotoMenu(b,ctx.catalog,rows))result="incomplete";
  }catch(err){
    if(err instanceof Error&&["scope","permission","visibility","link","rejected"].includes(err.message))result=err.message;
  }
  await rt.pool.query(`UPDATE wa_catalog_bindings SET result=$2,lease=NULL,checked_at=now(),
    synced_at=CASE WHEN $2='synced' THEN now() ELSE synced_at END,
    item_count=$3,fingerprint=$4,failures=CASE WHEN $2 IN ('synced','review','pending') THEN 0 ELSE failures+1 END,
    due_at=now()+make_interval(secs=>CASE WHEN $2='pending' THEN 30 WHEN $2='synced' THEN 90
      WHEN $2='review' THEN 300 ELSE least(1800,60*power(2,least(failures,5))) END)
    WHERE lease=$1 AND catalog=$5 AND enabled AND waba=$6 AND phone=$7 AND chef_id=$8 AND business=$9
    AND eligible_categories=$10`,[lease,result,count,stamp,b.catalog,b.waba,b.phone,b.chef_id,b.business,b.eligible_categories]);
}
export async function nativeContext(db:PoolClient,rt:Runtime,c:string,ctx:Context){
  if(!catalogEnabled(rt)||!ctx.open||!ctx.config.ordering)return;
  const {rows:[b]}=await db.query<Row>(`SELECT b.* FROM wa_catalog_bindings b,wa_connections c
    WHERE ${matches} AND b.connection_id=$1 AND b.showcase AND b.result='synced'
    AND b.synced_at>now()-interval '4 minutes' AND b.item_count BETWEEN 1 AND 30`,[c]);
  if(!b||ctx.chef!==b.chef_id)return;
  const link=route(rt,b);
  if(!link)return;
  const rows=productsFor(b,ctx.catalog,ctx.config.name,link);
  if(!coversPhotoMenu(b,ctx.catalog,rows)||fingerprint(rows)!==b.fingerprint)return;
  ctx.native={catalog:b.catalog,flow:b.address_flow,draft:true,ids:rows.map(row=>row.retailer_id)};
}
export async function syncStatus(db:PoolClient,rt:Runtime,c:string){
  if(!catalogEnabled(rt))return;
  const {rows:[r]}=await db.query(`SELECT b.result,b.synced_at,b.item_count,b.showcase,
    b.due_at<now()-interval '3 minutes' AS overdue FROM wa_catalog_bindings b,wa_connections c
    WHERE ${matches} AND b.connection_id=$1`,[c]);
  if(!r)return {message:"Ask Admin to verify a dedicated WhatsApp catalog and authorize menu sync."};
  const hints:Record<string,string>={incomplete:"Check menu photos, descriptions and approved categories. Chat ordering remains available.",
    link:"Connect the authorized catalog in WhatsApp Manager.",permission:"Ask Admin to review catalog permissions.",
    scope:"Ask Admin to check catalog ownership and approved categories.",visibility:"Admin must hide the storefront and enable the cart.",
    rejected:"Check rejected products with Admin.",pending:"Updating menu…",review:"Waiting for Meta product review."};
  return {last:r.synced_at,message:r.overdue?"Sync delayed. Ask Admin to check the connection.":r.result==="synced"?
    "Catalog checked · "+r.item_count+" eligible items"+(r.showcase?"":" · ordering preview off"):
    hints[r.result]??"Sync unavailable. Retrying automatically."};
}
