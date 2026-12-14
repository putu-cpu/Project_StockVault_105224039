import { z } from "zod";

export const productCategories = [
  "SOAP",
  "FACE CARE",
  "BODY CARE",
  "HAIR CARE",
  "AROMA",
] as const;

const productNameSchema = z
  .string()
  .trim()
  .min(3, "Product name must be at least 3 characters.")
  .max(120, "Product name must be 120 characters or less.");

const productCategorySchema = z.enum(productCategories, {
  error: "Select a valid product category.",
});

const productSizeSchema = z
  .string()
  .trim()
  .min(1, "Package size is required.")
  .max(40, "Package size must be 40 characters or less.");

const productUnitPriceSchema = z
  .number({ error: "Unit price must be a whole number of rupiah." })
  .int("Price must be a whole number of rupiah.")
  .positive("Price must be greater than zero.")
  .max(2_147_483_647, "Price exceeds the supported maximum.");

export const productSchema = z.object({
  name: productNameSchema,
  category: productCategorySchema,
  packageSize: productSizeSchema,
  price: z
    .union([
      z.number(),
      z.string().regex(/^\d+$/, "Price must be a whole number of rupiah."),
    ])
    .transform(Number)
    .pipe(productUnitPriceSchema),
});

export type ProductInput = z.infer<typeof productSchema>;

export const cuidIdSchema = z.cuid("ID must be a valid CUID.");

export const productIdSchema = z.cuid("Product ID must be a valid CUID.");

export const supplierIdSchema = z.cuid("Supplier ID must be a valid CUID.");

const productSkuSchema = z
  .string()
  .trim()
  .min(1, "SKU must not be empty.")
  .max(64, "SKU must be 64 characters or less.");

export const productCreateSchema = z
  .object({
    supplierId: supplierIdSchema.optional(),
    sku: productSkuSchema.optional(),
    name: productNameSchema,
    category: productCategorySchema,
    size: productSizeSchema,
    unitPrice: productUnitPriceSchema,
    isActive: z.boolean().optional(),
  })
  .strict();

export type ProductCreateInput = z.infer<typeof productCreateSchema>;

export const productPatchSchema = z
  .object({
    sku: productSkuSchema.optional(),
    name: productNameSchema.optional(),
    category: productCategorySchema.optional(),
    size: productSizeSchema.optional(),
    unitPrice: productUnitPriceSchema.optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: "At least one field must be provided.",
  });

export type ProductPatchInput = z.infer<typeof productPatchSchema>;

function positiveIntQueryParam(fieldName: string, defaultValue: number, maxValue?: number) {
  let numericSchema = z
    .number()
    .int(`${fieldName} must be an integer.`)
    .min(1, `${fieldName} must be at least 1.`);

  if (maxValue !== undefined) {
    numericSchema = numericSchema.max(maxValue, `${fieldName} must be at most ${maxValue}.`);
  }

  return z
    .string()
    .regex(/^\d+$/, `${fieldName} must be a positive integer.`)
    .transform(Number)
    .pipe(numericSchema)
    .default(defaultValue);
}

export const productListQuerySchema = z
  .object({
    halaman: positiveIntQueryParam("halaman", 1),
    batas: positiveIntQueryParam("batas", 10, 50),
    category: productCategorySchema.optional(),
    isActive: z
      .enum(["true", "false"], { error: "isActive must be 'true' or 'false'." })
      .transform((value) => value === "true")
      .optional(),
    supplierId: supplierIdSchema.optional(),
    q: z
      .string()
      .trim()
      .min(1, "Search query must not be empty.")
      .max(100, "Search query must be 100 characters or less.")
      .optional(),
  })
  .strict();

export type ProductListQuery = z.infer<typeof productListQuerySchema>;
