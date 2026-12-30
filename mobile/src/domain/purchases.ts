import { z } from 'zod'

export const purchaseInput = z.object({
  supplierId: z.string().uuid(),
  supplierReference: z.string().trim().max(100).optional().default(''),
  items: z.array(z.object({
    variantId: z.string().uuid(),
    quantity: z.number().int().safe().positive(),
    unitCostMinor: z.number().int().safe().nonnegative(),
  }))
    .min(1, 'Add at least one received product.')
    .max(500, 'A purchase cannot contain more than 500 lines.')
    .refine(
      (items) => new Set(items.map((item) => item.variantId)).size === items.length,
      'A product can only appear once in a purchase.',
    ),
})

export type PurchaseInput = z.infer<typeof purchaseInput>
