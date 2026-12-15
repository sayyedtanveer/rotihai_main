import { onBusinessSetup, managedChoices } from "./businessSwitchState";
import type { Express, Request, Response } from "express";
import { z } from "zod";
import { db, sql } from "@shared/db";
import { requireAdminOrManager, type AuthenticatedAdminRequest } from "./adminAuth";
import { invalidateCachePrefix } from "./cache";
import { openEvidence, sealEvidence, validateEvidenceUpload } from "./onboardingPrivateData";
import { saveImageFile, deleteImageFile } from "./imageService";
import { Router } from "express";
import { applicationPath, selfOnboardingEnabled } from "./partnerSelfOnboarding";
import { OtpError } from "./services/customerOtp";
import { updateCatalogMetadata } from "./catalogMetadata";
import { localQaState } from "./localQaOnboarding";

const variantFields = z.object({
  id: z.string().min(1).max(160),
  name: z.string().trim().min(1).max(100),
  price: z.number().int().positive().max(100000),
}).strict();
const productFields = z.object({
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().min(2).max(1000),
  categoryId: z.string().trim().min(1).max(160),
  price: z.number().int().positive().max(100000),
  isVeg: z.boolean(),
  fulfillmentMode: z.enum(["inherit", "instant", "preorder"]),
  preparationMinutes: z.number().int().positive().max(1440),
  variants: z.array(variantFields).max(16).optional().refine(values => !values ||
    new Set(values.map(value => value.id)).size === values.length &&
    new Set(values.map(value => value.name.toLowerCase())).size === values.length, "Use different names for each size."),
}).strict();
const money = z.number().int().positive().max(100000);
const validPrice = (value: unknown) => money.safeParse(value).success;
const idSchema = z.string().min(1).max(160);
const photoSchema = z.object({
  type: z.enum(["image/jpeg", "image/png"]),
  content: z.string().max(2796204),
}).strict();
const saveSchema = z.object({
  id: idSchema,
  revision: z.number().int().nonnegative(),
  values: productFields,
  submit: z.boolean(),
  priceBasis: z.literal("hotel_agreed").optional(),
  photo: photoSchema.optional(),
}).strict();
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Identity = { chefId: string; caseId: string; editable: boolean };
type Photo = { type: "image/jpeg" | "image/png"; sealed: ReturnType<typeof sealEvidence> };
type Pending = {
  values: z.infer<typeof productFields>;
  state: "draft" | "submitted" | "correction";
  photo?: Photo;
  reason?: string;
  priceBasis?: "hotel_agreed";
};

function call(handle: (req: Request, res: Response) => Promise<unknown>) {
  return async (req: Request, res: Response) => {
    res.set({ "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" });
    try { await handle(req, res); }
    catch (error) {
      if (error instanceof OtpError) return res.status(error.status).json({ message: error.message });
      if (error instanceof z.ZodError) return res.status(400).json({ message: "Check your menu item details.", fields: error.issues.map(issue => issue.path.join(".")) });
      return res.status(503).json({ message: "Menu service is temporarily unavailable. Please try again." });
    }
  };
}

async function caseMenu(tx: Tx, chefId: string) {
  const { rows } = await tx.execute(sql`SELECT p.id,p.name,p.description,p.price,p.hotel_price,p.image,p.category_id,p.is_veg,
    stock_quantity,is_available,fulfillment_mode,has_variants,partner_catalog_revision,partner_preparation_minutes,
    partner_catalog_state,partner_catalog_pending - 'photo' AS pending,
    partner_catalog_pending ? 'photo' AS pending_photo,
    COALESCE((SELECT jsonb_agg(jsonb_build_object('id',v.id,'name',v.name,'price',v.price,'hotel_price',v.hotel_price) ORDER BY v.sort_order,v.id)
      FROM public.product_variants v WHERE v.product_id=p.id AND v.is_active), '[]'::jsonb) AS variants
    FROM public.products p WHERE chef_id=${chefId} ORDER BY p.name,p.id LIMIT 200`);
  const { rows: categories } = await tx.execute(sql`SELECT id,name FROM public.categories ORDER BY display_order,name`);
  const { rows: [chef] } = await tx.execute(sql`SELECT chef_type FROM public.chefs WHERE id=${chefId}`);
  return { products: rows, categories, hotel: chef?.chef_type === "restaurant" };
}

export function registerPartnerCatalogDrafts(
  app: Express,
  identify: (tx: Tx, req: Request, write: boolean) => Promise<Identity>,
  permitReview: (tx: Tx, adminId: string) => Promise<void>,
) {
  if (!selfOnboardingEnabled()) {
    if(process.env.ROTIHAI_HOSTED_QA==="true" && !managedChoices()){
      const late=Router();
      app.use(late);
      onBusinessSetup(()=>registerPartnerCatalogDrafts(late as unknown as Express,identify,permitReview));
    }
    return;
  }
  const path = applicationPath + "/menu";
  const admin = "/api/admin/business-operations/onboarding/:id/menu";

  app.get(path, call(async (req, res) =>
    res.json(await db.transaction(async tx => caseMenu(tx, (await identify(tx, req, false)).chefId)))));

  app.put(path, call(async (req, res) => {
    const input = saveSchema.parse(req.body);
    const bytes = input.photo && validateEvidenceUpload(input.photo.content, input.photo.type);
    if (input.photo && !bytes) throw new OtpError(400, "Choose a valid JPEG or PNG photo up to 2 MB.");
    const result = await db.transaction(async tx => {
      const owner = await identify(tx, req, true);
      if (!owner.editable) throw new OtpError(409, "Wait for review before changing this menu.");
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${"partner-catalog:" + owner.chefId},0))`);
      const existing = (await tx.execute(sql`SELECT chef_id,image,partner_catalog_revision,partner_catalog_pending FROM public.products
        WHERE id=${input.id} FOR UPDATE`)).rows[0];
      if (existing && existing.chef_id !== owner.chefId) throw new OtpError(404, "This menu item is unavailable.");
      if (!existing && !z.string().uuid().safeParse(input.id).success) throw new OtpError(400, "Start a new menu item.");
      if (Number(existing?.partner_catalog_revision ?? 0) !== input.revision) {
        throw new OtpError(409, "This item changed. Refresh your menu before saving again.");
      }
      const { rows: [chef] } = await tx.execute(sql`SELECT chef_type FROM public.chefs WHERE id=${owner.chefId} FOR SHARE`);
      const hotel = chef?.chef_type === "restaurant";
      if (hotel !== (input.priceBasis === "hotel_agreed")) {
        throw new OtpError(400, "Refresh the menu and enter prices using the current form.");
      }
      const previous = existing?.partner_catalog_pending as Pending | undefined;
      if (previous?.state === "submitted") throw new OtpError(409, "This menu change is currently under review.");
      const photo = bytes && input.photo
        ? { type: input.photo.type, sealed: sealEvidence(bytes, "product-photo:" + input.id) }
        : previous?.photo;
      if (input.submit && !photo && !existing?.image) throw new OtpError(400, "Add a food photo before sending this dish for review.");
      if (!(await tx.execute(sql`SELECT id FROM public.categories WHERE id=${input.values.categoryId} FOR SHARE`)).rows.length) {
        throw new OtpError(400, "Choose an existing menu category.");
      }
      const pending: Pending = { values: input.values, ...(input.priceBasis ? { priceBasis: input.priceBasis } : {}), state: input.submit ? "submitted" : "draft", ...(photo ? { photo } : {}) };
      const revision = input.revision + 1;
      const data = JSON.stringify(pending);
      if (existing) {
        await tx.execute(sql`UPDATE public.products SET partner_catalog_pending=${data}::jsonb,partner_catalog_revision=${revision}
          WHERE id=${input.id} AND chef_id=${owner.chefId}`);
      } else {
        const { name, description, price, categoryId, isVeg, fulfillmentMode } = input.values;
        await tx.execute(sql`INSERT INTO public.products
          (id,chef_id,name,description,price,category_id,is_veg,fulfillment_mode,is_available,
          partner_catalog_state,partner_catalog_revision,partner_catalog_pending)
          VALUES(${input.id},${owner.chefId},${name},${description},${hotel ? 0 : price},${categoryId},${isVeg},${fulfillmentMode},false,
          'private',${revision},${data}::jsonb)`);
      }
      return { id: input.id, revision, status: pending.state };
    });
    return res.json(result);
  }));

  app.patch(path + "/:productId/availability", call(async (req, res) => {
    const input = z.object({
      isAvailable: z.boolean().optional(), stockQuantity: z.number().int().min(0).max(100000).optional(),
    }).strict().refine(value => Object.keys(value).length > 0).parse(req.body);
    await db.transaction(async tx => {
      const owner = await identify(tx, req, true);
      const result = await tx.execute(sql`UPDATE public.products SET
        stock_quantity=COALESCE(${input.stockQuantity ?? null},stock_quantity),
        is_available=CASE WHEN COALESCE(${input.stockQuantity ?? null},stock_quantity)=0 THEN false
          ELSE COALESCE(${input.isAvailable ?? null},is_available) END
        WHERE id=${idSchema.parse(req.params.productId)} AND chef_id=${owner.chefId}
          AND partner_catalog_state='published'
          AND EXISTS (SELECT 1 FROM public.chefs WHERE id=${owner.chefId} AND is_active) RETURNING id`);
      if (!result.rows.length) throw new OtpError(409, "Availability can be changed after the item and kitchen go live.");
    });
    invalidateCachePrefix("products");
    return res.json(input);
  }));

  const adminIdentity = async (tx: Tx, req: Request) => {
    const adminId = (req as AuthenticatedAdminRequest).admin!.adminId;
    await permitReview(tx, adminId);
    const caseId = z.string().uuid().parse(req.params.id);
    const row = (await tx.execute(sql`SELECT c.chef_id,h.chef_type FROM public.business_onboarding_cases c
      JOIN public.chefs h ON h.id=c.chef_id WHERE c.id=${caseId} FOR SHARE OF c`)).rows[0];
    if (!row?.chef_id) throw new OtpError(404, "This kitchen application is unavailable.");
    return { adminId, chefId: String(row.chef_id), caseId, hotel: row.chef_type === "restaurant" };
  };

  const readPhoto = (tx: Tx, chefId: string, productId: string) =>
    tx.execute(sql`SELECT partner_catalog_pending->'photo' AS photo FROM public.products
      WHERE id=${productId} AND chef_id=${chefId}`);
  const sendPhoto = (res: Response, photo: Photo | undefined, productId: string) => {
    if (!photo) throw new OtpError(404, "The draft photo is unavailable.");
    return res.type(photo.type).send(openEvidence(photo.sealed, "product-photo:" + productId));
  };

  app.get(path + "/:productId/photo", call(async (req, res) => {
    const productId = idSchema.parse(req.params.productId);
    const result = await db.transaction(async tx => readPhoto(tx, (await identify(tx, req, false)).chefId, productId));
    return sendPhoto(res, result.rows[0]?.photo as Photo | undefined, productId);
  }));
  app.get(admin, requireAdminOrManager(), call(async (req, res) =>
    res.json(await db.transaction(async tx => {
      const actor = await adminIdentity(tx, req);
      return { ...(await caseMenu(tx, actor.chefId)), hotel: actor.hotel };
    }))));
  app.get(admin + "/:productId/photo", requireAdminOrManager(), call(async (req, res) => {
    const productId = idSchema.parse(req.params.productId);
    const result = await db.transaction(async tx => readPhoto(tx, (await adminIdentity(tx, req)).chefId, productId));
    return sendPhoto(res, result.rows[0]?.photo as Photo | undefined, productId);
  }));

  app.post(admin + "/:productId", requireAdminOrManager(), call(async (req, res) => {
    const productId = idSchema.parse(req.params.productId);
    const input = z.discriminatedUnion("action", [
      z.object({ action: z.literal("approve"), revision: z.number().int().positive(),
        hotelPrice: money.optional(), customerPrice: money.optional(),
        variantPrices: z.record(idSchema, z.object({ hotelPrice: money.optional(), customerPrice: money.optional() }).strict()).optional(),
      }).strict(),
      z.object({ action: z.literal("correction"), revision: z.number().int().positive(),
        reason: z.string().trim().min(3).max(300) }).strict(),
    ]).parse(req.body);
    let temporaryAsset: string | undefined;
    try {
      await db.transaction(async tx => {
        const actor = await adminIdentity(tx, req);
        if (await localQaState(tx, actor.caseId)) throw new OtpError(409, "Local QA menu items remain private.");
        const row = (await tx.execute(sql`SELECT partner_catalog_pending,partner_catalog_revision,partner_catalog_state,image,hotel_price,price,
          catalog_metadata,has_variants,name,description,category_id,is_veg
          FROM public.products WHERE id=${productId} AND chef_id=${actor.chefId} FOR UPDATE`)).rows[0];
        const pending = row?.partner_catalog_pending as Pending | undefined;
        if (pending?.state !== "submitted" || row?.partner_catalog_revision !== input.revision) {
          throw new OtpError(409, "Refresh to review the latest submitted revision.");
        }
        if (input.action === "correction") {
          const corrected = JSON.stringify({ ...pending, state: "correction", reason: input.reason });
          await tx.execute(sql`UPDATE public.products SET partner_catalog_pending=${corrected}::jsonb,
            partner_catalog_revision=partner_catalog_revision+1 WHERE id=${productId}`);
        } else {
          const values = productFields.parse(pending.values);
          const agreed = pending.priceBasis === "hotel_agreed";
          const hotelPrice = actor.hotel ? (agreed ? values.price : input.hotelPrice) : Number(row.hotel_price);
          const customerPrice = actor.hotel ? (input.customerPrice ?? (agreed && row.partner_catalog_state !== "private" ? Number(row.price) : undefined)) : values.price;
          if (actor.hotel && (!validPrice(hotelPrice) || !validPrice(customerPrice))) {
            throw new OtpError(400, "Review the agreed Hotel price and enter a customer selling price before publishing.");
          }
          const existing = (await tx.execute(sql`SELECT id,name,is_active,price,hotel_price FROM public.product_variants
            WHERE product_id=${productId} FOR UPDATE`)).rows;
          const variants = values.variants ?? [];
          const prepared = variants.map(variant => {
            const saved = existing.find(entry => entry.id === variant.id);
            const review = input.variantPrices?.[variant.id];
            const supplier = actor.hotel ? (agreed ? variant.price : review?.hotelPrice) : undefined;
            const selling = actor.hotel ? (review?.customerPrice ?? (agreed ? saved?.price : undefined)) : variant.price;
            if (actor.hotel && (!validPrice(supplier) || !validPrice(selling))) {
              throw new OtpError(400, "Review both prices for " + variant.name + " before publishing.");
            }
            return { ...variant, saved, supplier, selling };
          });
          if (actor.hotel && existing.some(variant => variant.is_active && !validPrice(variant.hotel_price) &&
            !prepared.some(entry => entry.id === variant.id))) {
            throw new OtpError(400, "Add an agreed price for each existing active size before publishing.");
          }
          let image = row.image as string | null;
          if (pending.photo) {
            const buffer = openEvidence(pending.photo.sealed, "product-photo:" + productId);
            const result = await saveImageFile({ buffer, size: buffer.length, mimetype: pending.photo.type } as Express.Multer.File, "rotihai");
            if (!result.success || !result.url) throw new OtpError(503, "Photo storage is unavailable. The draft is still saved.");
            image = result.url;
            temporaryAsset = result.public_id;
          }
          for (const variant of prepared) {
            const saved = variant.saved;
            if (saved) {
              if (!saved.is_active || saved.name !== variant.name) {
                throw new OtpError(409, "Existing sizes keep their names. Ask Admin to rename or restore a size.");
              }
              await tx.execute(sql`UPDATE public.product_variants SET price=${variant.selling},
                hotel_price=COALESCE(${variant.supplier ?? null},hotel_price),updated_at=now()
                WHERE id=${variant.id} AND product_id=${productId}`);
            } else {
              if (!z.string().uuid().safeParse(variant.id).success) throw new OtpError(409, "Start a new menu size.");
              const result = await tx.execute(sql`INSERT INTO public.product_variants
                (id,product_id,name,price,hotel_price) VALUES (${variant.id},${productId},${variant.name},${variant.selling},
                  ${variant.supplier ?? null}) ON CONFLICT DO NOTHING RETURNING id`);
              if (!result.rows.length) throw new OtpError(409, "A conflicting menu size already exists. Request a dish correction.");
            }
          }
          const hasVariants = Boolean(row.has_variants || values.variants?.length);
          const metadata = updateCatalogMetadata({
            id: productId, chefId: actor.chefId, catalogMetadata: row.catalog_metadata, hasVariants: row.has_variants,
            name: row.name, description: row.description, categoryId: row.category_id, isVeg: row.is_veg,
          }, { name: values.name, description: values.description, categoryId: values.categoryId, isVeg: values.isVeg, hasVariants }, []);
          await tx.execute(sql`UPDATE public.products SET name=${values.name},description=${values.description},price=${customerPrice},
            category_id=${values.categoryId},is_veg=${values.isVeg},fulfillment_mode=${values.fulfillmentMode},image=${image},
            partner_preparation_minutes=${values.preparationMinutes},hotel_price=${hotelPrice},
            has_variants=${hasVariants},catalog_metadata=${JSON.stringify(metadata)}::jsonb,
            is_available=CASE WHEN partner_catalog_state='private' THEN true ELSE is_available END,
            partner_catalog_state='published',partner_catalog_pending=NULL,partner_catalog_revision=partner_catalog_revision+1
            WHERE id=${productId}`);
        }
        await tx.execute(sql`INSERT INTO public.business_onboarding_security_events(case_id,action,actor_id,object_id)
          VALUES(${actor.caseId},${"catalog_" + input.action},${actor.adminId},${productId + ":" + input.revision})`);
      });
    } catch (error) {
      if (temporaryAsset) await deleteImageFile(temporaryAsset);
      throw error;
    }
    invalidateCachePrefix("products");
    return res.json({ action: input.action });
  }));
}
