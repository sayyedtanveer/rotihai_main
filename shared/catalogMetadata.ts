import { z } from 'zod';

export const catalogVocabulary = {
  cuisine: ['Maharashtrian', 'Punjabi', 'North Indian', 'South Indian', 'Gujarati', 'Indo-Chinese', 'Other'],
  tasteTags: ['sweet', 'sour', 'spicy', 'savoury'],
  spiceLevel: ['none', 'mild', 'medium', 'hot'],
  dishType: ['breakfast', 'main', 'snack', 'dessert', 'beverage'],
  foodStyle: ['home-style', 'street-style'],
} as const;
export const preparationKeys = ['noAddedSugar', 'lowSugar', 'noAddedSalt', 'lowSalt', 'noAddedOil', 'lowOil', 'vegan'] as const;
const assertion = z.enum(['YES', 'NO', 'UNKNOWN']);
const unique = (items: string[]) => new Set(items).size === items.length;
export const discoverySchema = z.object({
  cuisine: z.enum(catalogVocabulary.cuisine).nullable().optional(),
  tasteTags: z.array(z.enum(catalogVocabulary.tasteTags)).max(4).refine(unique, 'Duplicate tastes').nullable().optional(),
  spiceLevel: z.enum(catalogVocabulary.spiceLevel).nullable().optional(),
  dishType: z.enum(catalogVocabulary.dishType).nullable().optional(),
  foodStyle: z.enum(catalogVocabulary.foodStyle).nullable().optional(),
}).strict();
export const preparationSchema = z.object({
  noAddedSugar: assertion.optional(), lowSugar: assertion.optional(),
  noAddedSalt: assertion.optional(), lowSalt: assertion.optional(),
  noAddedOil: assertion.optional(), lowOil: assertion.optional(), vegan: assertion.optional(),
}).strict();
export const scopeSchema = z.object({
  base: z.boolean(), variantIds: z.array(z.string().min(1).max(128)).max(100).refine(unique, 'Duplicate variant IDs'),
}).strict();
// Clients submit facts, never review records. Null intentionally clears all facts.
export const catalogMetadataInputSchema = z.object({
  schemaVersion: z.literal(1).optional(), discovery: discoverySchema.optional(),
  defaultPreparation: preparationSchema.optional(), scope: scopeSchema.optional(),
  evidenceBasis: z.string().trim().max(2000).optional(),
}).strict().refine(v => JSON.stringify(v).length <= 12000, 'Metadata too large');
export type CatalogMetadataInput = z.infer<typeof catalogMetadataInputSchema>;
export type CatalogMetadata = {
  schemaVersion: 1; revision: number;
  discovery: z.infer<typeof discoverySchema>;
  defaultPreparation: z.infer<typeof preparationSchema>;
  scope: z.infer<typeof scopeSchema>; evidenceBasis: string;
  review: { policyVersion?: 1; status: 'draft' | 'verified'; reviewedRevision?: number; reviewerId?: string; reviewedAt?: string; recipeFingerprint?: string };
};
