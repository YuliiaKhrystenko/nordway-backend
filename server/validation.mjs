const productFields = [
  "name",
  "slug",
  "line",
  "dosage",
  "shortDescription",
  "fullDescription",
  "buyUrl",
  "isActive",
  "isFeatured",
  "sortOrder",
  "featuredOrder",
  "imageAlt",
  "seoTitle",
  "seoDescription",
  "composition",
  "benefits",
  "badges",
  "mainImage",
  "packagingOptions",
  "relatedProducts",
];
const articleFields = [
  "title",
  "slug",
  "excerpt",
  "body",
  "category",
  "author",
  "readingMinutes",
  "displayDate",
  "imageAlt",
  "seoTitle",
  "seoDescription",
  "coverImage",
];
export function cleanContent(kind, input) {
  const output = {};
  for (const key of kind === "product" ? productFields : articleFields)
    if (input[key] !== undefined) output[key] = input[key];
  for (const [key, value] of Object.entries(output))
    if (typeof value === "string") output[key] = value.trim();
  for (const key of ["mainImage", "coverImage"])
    if (output[key])
      output[key] = Number(
        typeof output[key] === "object" ? output[key].id : output[key],
      );
  if (Array.isArray(output.packagingOptions))
    output.packagingOptions = output.packagingOptions.map((p, i) => {
      if (!p || typeof p !== "object" || Array.isArray(p)) return p;
      return {
        ...p,
        image:
          Number(typeof p.image === "object" ? p.image?.id : p.image) || null,
        sortOrder: i,
      };
    });
  return output;
}
const validUrl = (value) => {
  try {
    return ["https:", "http:"].includes(new URL(value).protocol);
  } catch {
    return false;
  }
};
export function validateContent(kind, input, publish = false, store) {
  const errors = {};
  const stringFields = [
    "name",
    "title",
    "slug",
    "dosage",
    "shortDescription",
    "fullDescription",
    "excerpt",
    "body",
    "category",
    "author",
    "imageAlt",
    "buyUrl",
    "seoTitle",
    "seoDescription",
    "displayDate",
  ];
  for (const key of stringFields)
    if (
      input[key] !== undefined &&
      input[key] !== null &&
      typeof input[key] !== "string"
    )
      errors[key] = "Use text for this field.";
  for (const key of ["packagingOptions", "composition", "benefits", "badges"])
    if (
      input[key] !== undefined &&
      (!Array.isArray(input[key]) ||
        input[key].some((v) => !v || typeof v !== "object" || Array.isArray(v)))
    )
      errors[key] = "Use a valid list of entries.";
  for (const key of ["isActive", "isFeatured"])
    if (input[key] !== undefined && typeof input[key] !== "boolean")
      errors[key] = "Use a valid visibility setting.";
  for (const key of ["sortOrder", "featuredOrder"])
    if (
      input[key] !== undefined &&
      (!Number.isInteger(input[key]) || input[key] < 0)
    )
      errors[key] = "Use a positive whole number or zero.";
  if (Object.keys(errors).length)
    throw Object.assign(new Error(Object.values(errors).join(" ")), {
      status: 422,
      fields: errors,
    });
  const title = kind === "product" ? input.name : input.title;
  if (typeof title !== "string" || !title.trim()) errors.title = "Add a title.";
  if (
    typeof input.slug !== "string" ||
    !/^[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*$/u.test(input.slug)
  )
    errors.slug =
      "Use letters, numbers, and single hyphens in the page address.";
  for (const key of [
    "title",
    "name",
    "slug",
    "category",
    "author",
    "dosage",
    "imageAlt",
    "seoTitle",
  ])
    if (input[key] && String(input[key]).length > 300)
      errors[key] = "Use no more than 300 characters.";
  if (input.buyUrl && !validUrl(input.buyUrl))
    errors.buyUrl = "Enter a complete http or https purchase link.";
  if (
    input.relatedProducts &&
    (!Array.isArray(input.relatedProducts) ||
      input.relatedProducts.some((id) => typeof id !== "string"))
  )
    errors.relatedProducts = "Choose valid related products.";
  if (
    input.readingMinutes !== undefined &&
    (!Number.isInteger(input.readingMinutes) ||
      input.readingMinutes < 1 ||
      input.readingMinutes > 120)
  )
    errors.readingMinutes = "Reading time must be between 1 and 120 minutes.";
  if (input.displayDate && !/^\d{4}-\d{2}-\d{2}$/.test(input.displayDate))
    errors.displayDate = "Choose a valid article date.";
  if (publish) {
    const required =
      kind === "product"
        ? ["dosage", "shortDescription", "fullDescription", "buyUrl"]
        : ["excerpt", "body", "category"];
    for (const key of required)
      if (typeof input[key] !== "string" || !input[key].trim())
        errors[key] =
          `Complete ${key.replace(/([A-Z])/g, " $1").toLowerCase()} before publishing.`;
    const image = input[kind === "product" ? "mainImage" : "coverImage"];
    if (!image || !store?.media(image))
      errors.image = "Add an uploaded image before publishing.";
    if (kind === "product") {
      if (!["daily", "cardio"].includes(input.line))
        errors.line = "Choose a product category.";
      if (
        !Array.isArray(input.packagingOptions) ||
        !input.packagingOptions.some((p) => p.isActive !== false) ||
        input.packagingOptions.some(
          (p) =>
            !Number.isInteger(p.capsules) ||
            p.capsules < 1 ||
            !store?.media(p.image) ||
            (p.externalPurchaseUrl && !validUrl(p.externalPurchaseUrl)),
        )
      )
        errors.packagingOptions =
          "Add an active pack with a capsule count and uploaded image. Check optional purchase links.";
      if (
        !Array.isArray(input.composition) ||
        !input.composition.length ||
        input.composition.some(
          (c) =>
            typeof c.label !== "string" ||
            !c.label.trim() ||
            typeof c.amount !== "string" ||
            !c.amount.trim(),
        )
      )
        errors.composition = "Add ingredients and their amounts.";
    }
  }
  if (Object.keys(errors).length)
    throw Object.assign(new Error(Object.values(errors).join(" ")), {
      status: 422,
      fields: errors,
    });
  return input;
}
