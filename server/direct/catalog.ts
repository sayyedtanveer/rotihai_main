import {and,eq,inArray} from "drizzle-orm";
import {db} from "@shared/db";
import {products,productVariants,categories} from "@shared/schema";
import {discountedUnitPricePaise,paise} from "@shared/billing";
import {storage} from "../storage";
import {publicProductCondition} from "../publicCatalogEligibility";
import {buildRestaurantConfig,calculateRestaurantStatus} from "../utils/restaurantStatus";
import {getActiveOffersForProducts} from "../services/offerService";
import {issueQuote} from "../billing";
import {digest} from "./protocol";
import type {Config,Context,Item} from "./journey";

export async function catalog(chef:string,config:Config,binding:string,conversation:string):Promise<Context>{
  const kitchen=await storage.getChefById(chef,true);
  const open=!!kitchen && kitchen.isVerified && kitchen.fulfillmentMode!=="preorder" &&
    calculateRestaurantStatus(buildRestaurantConfig(kitchen)).isCurrentlyOpen;
  const menu=open && config.ordering ? await db.select({p:products,category:categories.name}).from(products)
    .innerJoin(categories,eq(categories.id,products.categoryId))
    .where(and(eq(products.chefId,chef),eq(products.isAvailable,true),publicProductCondition()))
    .orderBy(categories.displayOrder,products.sortOrder,products.id):[];
  const ids=menu.map(x=>x.p.id);
  const variants=ids.length?await db.select().from(productVariants).where(and(inArray(productVariants.productId,ids),
    eq(productVariants.isAvailable,true),eq(productVariants.isActive,true))).orderBy(productVariants.sortOrder,productVariants.id):[];
  const offers=await getActiveOffersForProducts(ids);
  const items:Item[]=[];
  for(const {p,category} of menu){
    if(p.fulfillmentMode==="preorder")continue;
    const offer=offers.get(p.id);
    for(const v of p.hasVariants?variants.filter(v=>v.productId===p.id):[undefined]){
      const stock=v?.stockQuantity??p.stockQuantity;
      if(stock<1)continue;
      const price=discountedUnitPricePaise(v?.price??p.price,p.offerPercentage);
      const promo=offer?paise(offer.promotionalPrice):undefined;
      const discounted=promo!==undefined && promo<price;
      items.push({chef,category,categoryId:p.categoryId,veg:p.isVeg,id:p.id,name:p.name,description:p.description||"",stock,
        variantId:v?.id,size:v?.displayName||v?.name,image:p.image?.startsWith("https://")?p.image:undefined,
        price,offer:discounted?promo:undefined,limit:discounted?offer?.maxOrderQuantity:undefined});
    }
  }
  return {config,chef,storeName:kitchen?.name,catalog:items,open,now:Date.now(),binding,async quote(lines,fields,point){
    // No notes, street or contact data in the billing snapshot. Only the coverage inputs.
    const q=await issueQuote({chefId:chef,items:lines.map(({id,variantId,quantity})=>({id,variantId,quantity})),
      addressPincode:fields[5],customerLatitude:point[0],customerLongitude:point[1]},"guest",conversation);
    return {ref:q.quoteId,expires:Date.parse(q.expiresAt),bill:q.bill,original:q.originalSubtotalPaise,
      savings:q.productSavingsPaise,version:digest(conversation,JSON.stringify([q.pricingVersion,q.inputHash,q.delivery,q.items,q.bill,q.tax])),
      lines:q.items.map(i=>[i.name,i.variantName].filter(Boolean).join(" ").slice(0,48)+" · "+i.quantity+" × ₹"+Number(i.price).toFixed(2)+" → ₹"+(i.lineTotalPaise/100).toFixed(2))};
  }};
}
