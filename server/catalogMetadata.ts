import { createHash } from 'crypto';
import { z } from 'zod';
import { catalogMetadataInputSchema, discoverySchema, preparationSchema, scopeSchema, type CatalogMetadata } from '../shared/catalogMetadata';

export class CatalogMetadataError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export type CatalogActor = { adminId: string; role: string };
export const metadataCommandSchema = z.object({
  catalogMetadata: catalogMetadataInputSchema.nullable().optional(),
  catalogMetadataRevision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
  catalogMetadataAction: z.enum(['save', 'verify']).optional(),
});
export type MetadataCommand = z.infer<typeof metadataCommandSchema>;
export function parseMetadataCommand(body: Record<string, unknown>): MetadataCommand | undefined {
  if (!Object.keys(body).some(k => k.startsWith('catalogMetadata'))) return;
  if (Object.keys(body).some(k => k.startsWith('catalogMetadata') && !['catalogMetadata','catalogMetadataRevision','catalogMetadataAction'].includes(k))) throw new CatalogMetadataError(400, 'Unknown metadata command');
  const parsed = metadataCommandSchema.safeParse(body);
  if (!parsed.success) throw new CatalogMetadataError(400, parsed.error.message);
  if (parsed.data.catalogMetadataRevision === undefined) throw new CatalogMetadataError(400, 'Metadata revision is required');
  return parsed.data;
}
const recipeKeys = ['name', 'description', 'chefId', 'categoryId', 'section', 'isVeg', 'hasVariants'];
export function recipeFingerprint(product: any, variants: any[], scope: CatalogMetadata['scope']): string {
  const recipe = recipeKeys.map(k => [k, product[k] ?? null]);
  const scoped = [...scope.variantIds].sort().map(id => {
    const v = variants.find(v => v.id === id && v.productId === product.id);
    return v ? [id, v.productId, v.name, v.displayName ?? null, v.description ?? null] : [id, 'MISSING'];
  });
  return createHash('sha256').update(JSON.stringify([recipe, scope, scoped])).digest('hex');
}
const storedSchema = z.object({
 schemaVersion:z.literal(1),revision:z.number().int().min(1).max(Number.MAX_SAFE_INTEGER-1),
 discovery:discoverySchema,defaultPreparation:preparationSchema,scope:scopeSchema,evidenceBasis:z.string().max(2000),
 review:z.object({status:z.enum(['draft','verified']),reviewedRevision:z.number().int().positive().optional(),reviewerId:z.string().optional(),reviewedAt:z.string().optional(),recipeFingerprint:z.string().optional(),policyVersion:z.literal(1).optional()}).strict(),
}).strict();
export function validStoredMetadata(value:unknown): value is CatalogMetadata { return storedSchema.safeParse(value).success; }
export function metadataIsCurrent(product: any, variants: any[]): boolean {
  const m: CatalogMetadata | null = product.catalogMetadata;
  if (!validStoredMetadata(m) || m.schemaVersion !== 1 || !Number.isSafeInteger(m.revision) || !m.scope || !Array.isArray(m.scope.variantIds)) return false;
  return (m.review as any)?.policyVersion === 1 && !['lowSugar','lowSalt','lowOil'].some(key=>(m.defaultPreparation as any)[key] && (m.defaultPreparation as any)[key] !== 'UNKNOWN') && m.review?.status === 'verified' && m.review.reviewedRevision === m.revision && !!m.review.reviewerId && !!m.review.reviewedAt && m.review.recipeFingerprint === recipeFingerprint(product, variants, m.scope);
}
export function updateCatalogMetadata(product: any, changes: any, variants: any[], command?: MetadataCommand, actor?: CatalogActor): CatalogMetadata | null {
  const old: CatalogMetadata | null = product.catalogMetadata ?? null;
  if (old && !validStoredMetadata(old)) {
    if (command) throw new CatalogMetadataError(409, "Stored metadata is invalid or unsupported; administrative recovery is required.");
    return old; // Preserve corrupt data without publishing claims or rewriting records.
  }
  const nextProduct = { ...product, ...changes };
  if (!command) {
    if (!old) return null;
    if (recipeKeys.some(k => k in changes && changes[k] !== product[k])) return { ...old, revision: old.revision + 1, review: { status: 'draft' } };
    return old;
  }
  if (!actor || !['manager', 'super_admin'].includes(actor.role)) throw new CatalogMetadataError(403, 'Admin permission required');
  if (command.catalogMetadataRevision !== (old?.revision ?? 0)) throw new CatalogMetadataError(409, 'Metadata changed. Reload the product before saving.');
  if (command.catalogMetadataAction === 'verify' && actor.role !== 'super_admin') throw new CatalogMetadataError(403, 'Only a super admin can verify recipe facts');
  const input = command.catalogMetadata;
  // A cleared document retains its monotonic revision to prevent stale writes (ABA).
  const cleared = input === null;
  const m: CatalogMetadata = {
    schemaVersion: 1, revision: (old?.revision ?? 0) + 1,
    discovery: cleared ? {} : { ...old?.discovery, ...input?.discovery },
    defaultPreparation: cleared ? {} : { ...old?.defaultPreparation, ...input?.defaultPreparation },
    scope: cleared ? { base: false, variantIds: [] } : input?.scope ?? old?.scope ?? { base: false, variantIds: [] },
    evidenceBasis: cleared ? '' : input?.evidenceBasis ?? old?.evidenceBasis ?? '',
    review: { status: 'draft' },
  };
  if (m.scope.base && nextProduct.hasVariants) throw new CatalogMetadataError(400, 'Variant products require explicit variant scope, not base scope');
  if (m.scope.variantIds.some(id => !variants.some(v => v.id === id && v.productId === product.id))) throw new CatalogMetadataError(400, 'Scope contains a variant outside this product');
  if (m.defaultPreparation.vegan === 'YES' && nextProduct.isVeg !== true) throw new CatalogMetadataError(400, 'A non-vegetarian product cannot be verified vegan');
  if (m.discovery.spiceLevel === 'none' && m.discovery.tasteTags?.includes('spicy')) throw new CatalogMetadataError(400, 'No-spice and spicy facts conflict; review the recipe');
  if (command.catalogMetadataAction === 'verify') {
    if (cleared || !m.evidenceBasis || !(m.scope.base || m.scope.variantIds.length)) throw new CatalogMetadataError(400, 'Verification requires evidence and explicit recipe scope');
    if (!Object.values(m.discovery).some(v => Array.isArray(v) ? v.length : v != null) && !Object.values(m.defaultPreparation).some(v => v !== 'UNKNOWN')) throw new CatalogMetadataError(400, 'No known facts to verify');
    const evidence = m.evidenceBasis;
    const dateText = evidence.match(/^Date:\s*(\d{4}-\d{2}-\d{2})\s*$/m)?.[1];
    const date = dateText ? new Date(dateText+'T00:00:00Z') : null;
    if (!/^Source:\s*\S.+$/m.test(evidence) || !/^Recipe:\s*\S.+$/m.test(evidence) || !/^Facts:\s*\S.+$/m.test(evidence) || !date || !Number.isFinite(date.getTime()) || date.toISOString().slice(0,10) !== dateText || date.getTime() > Date.now()) throw new CatalogMetadataError(400, 'Evidence requires Source, Date (YYYY-MM-DD), Recipe and Facts lines with a valid nonfuture date');
    if (['lowSugar','lowSalt','lowOil'].some(key => (m.defaultPreparation as any)[key] && (m.defaultPreparation as any)[key] !== 'UNKNOWN')) throw new CatalogMetadataError(400, 'Low sugar/salt/oil must remain UNKNOWN until substantiation standards are approved');
    m.review = { policyVersion: 1, status: 'verified', reviewedRevision: m.revision, reviewerId: actor.adminId, reviewedAt: new Date().toISOString(), recipeFingerprint: recipeFingerprint(nextProduct, variants, m.scope) };
  }
  return m;
}
// An allow-list, never a spread of the stored document. Used at every customer/partner boundary.
export function publicCatalogMetadata(product: any, variants: any[] = []) {
  const m: CatalogMetadata | null = product.catalogMetadata;
  if (!m || !metadataIsCurrent(product, variants)) return null;
  const facts = catalogMetadataInputSchema.safeParse({ discovery: m.discovery, defaultPreparation: m.defaultPreparation, scope: m.scope });
  if (!facts.success) return null;
  return { schemaVersion: 1, revision: m.revision, reviewedRevision: m.review.reviewedRevision,
    reviewStatus: 'verified', productId: product.id, discovery: facts.data.discovery,
    defaultPreparation: facts.data.defaultPreparation, scope: facts.data.scope };
}

export function invalidateVariantRecipe(product: any, variantId: string): CatalogMetadata | null {
  const m: CatalogMetadata | null = product.catalogMetadata ?? null;
  if (!validStoredMetadata(m) || !m.scope.variantIds.includes(variantId)) return m;
  return { ...m, revision: m.revision + 1, review: { status: 'draft' } };
}
