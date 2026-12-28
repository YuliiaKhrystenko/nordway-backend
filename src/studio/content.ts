export type Kind = "product" | "article";
export type Media = { id: number; url: string; alternativeText?: string };
export type Package = {
  id?: number;
  capsules: number;
  image?: Media | number;
  imageAlt?: string;
  sortOrder: number;
  isActive: boolean;
  externalPurchaseUrl?: string;
  label?: string;
};
export type Content = {
  documentId?: string;
  name?: string;
  title?: string;
  slug: string;
  locale?: string;
  status?: string;
  publishedAt?: string | null;
  updatedAt?: string;
  relatedProducts?: string[];
  category?: string;
  line?: string;
  dosage?: string;
  shortDescription?: string;
  fullDescription?: string;
  excerpt?: string;
  body?: string;
  author?: string;
  readingMinutes?: number;
  displayDate?: string | null;
  mainImage?: Media;
  coverImage?: Media;
  imageAlt?: string;
  buyUrl?: string;
  seoTitle?: string;
  seoDescription?: string;
  isActive?: boolean;
  isFeatured?: boolean;
  sortOrder?: number;
  featuredOrder?: number;
  packagingOptions?: Package[];
  composition?: {
    id?: number;
    label: string;
    amount: string;
    rdi?: string;
    sortOrder: number;
  }[];
  benefits?: { id?: number; text: string; sortOrder: number }[];
  badges?: { id?: number; label: string; style?: string; sortOrder: number }[];
};
export const endpoint = (kind: Kind) =>
  `/api/studio/${kind === "product" ? "products" : "articles"}`;
export const titleOf = (item: Content) => item.name || item.title || "Untitled";
export const imageOf = (item: Content) => item.mainImage || item.coverImage;
export const isPublished = (item: Content) =>
  item.status === "published" ||
  item.status === "modified" ||
  Boolean(item.publishedAt);
export const slugify = (value: string) =>
  value
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-|-$/g, "");
export const newContent = (kind: Kind): Content =>
  kind === "product"
    ? {
        name: "",
        slug: "",
        line: "daily",
        dosage: "",
        shortDescription: "",
        fullDescription: "",
        buyUrl: "",
        isActive: true,
        isFeatured: false,
        sortOrder: 0,
        packagingOptions: [],
        composition: [],
        benefits: [],
        badges: [],
      }
    : {
        title: "",
        slug: "",
        excerpt: "",
        body: "",
        category: "Wellness",
        author: "Nordway",
        readingMinutes: 5,
      };
export function payload(item: Content, kind: Kind) {
  const keys =
    kind === "product"
      ? [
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
          "relatedProducts",
          "composition",
          "benefits",
          "badges",
        ]
      : [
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
        ];
  const result: Record<string, unknown> = {};
  keys.forEach((key) => {
    if (key in item) result[key] = item[key as keyof Content];
  });
  if (kind === "product") {
    result.benefits = item.benefits?.filter((b) => b.text.trim());
    result.badges = item.badges?.filter((b) => b.label.trim());
  }
  const media = imageOf(item);
  result[kind === "product" ? "mainImage" : "coverImage"] = media?.id ?? null;
  if (kind === "product")
    result.packagingOptions = item.packagingOptions?.map((pack) => ({
      ...pack,
      image: typeof pack.image === "object" ? pack.image.id : pack.image,
    }));
  return result;
}
export function validate(
  item: Content,
  kind: Kind,
  publish: boolean,
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!titleOf(item).trim() || titleOf(item) === "Untitled")
    errors.title = "Give this content a name so you can find it later.";
  if (!item.slug || !/^[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*$/u.test(item.slug))
    errors.slug = "Use letters, numbers, and single hyphens.";
  if (kind === "product" && publish) {
    if (!item.dosage?.trim())
      errors.dosage = "Add the dosage shown on the packaging.";
    if (!item.shortDescription?.trim())
      errors.shortDescription = "Add a short introduction.";
    if (!item.fullDescription?.trim())
      errors.fullDescription = "Tell customers about this product.";
    try {
      if (!/^https?:$/.test(new URL(item.buyUrl || "").protocol)) throw Error();
    } catch {
      errors.buyUrl = "Enter a complete purchase link, starting with https://.";
    }
    if (!item.mainImage) errors.image = "Add a product image.";
    if (
      !item.packagingOptions?.length ||
      item.packagingOptions.some((p) => p.capsules < 1 || !p.image)
    )
      errors.packagingOptions =
        "Add at least one pack with a capsule count and image.";
    if (
      !item.composition?.length ||
      item.composition.some((c) => !c.label.trim() || !c.amount.trim())
    )
      errors.composition = "Add the ingredients and their amounts.";
  }
  if (publish && kind === "article") {
    if (!item.excerpt?.trim())
      errors.excerpt = "Add an introduction for your article card.";
    if (!item.body?.trim())
      errors.body = "Write your article before publishing.";
    if (!item.coverImage)
      errors.image = "Choose a cover image before publishing.";
    if (!item.category?.trim()) errors.category = "Choose or enter a category.";
  }
  return errors;
}
export function errorMessage(error: unknown) {
  const e = error as {
    response?: { status?: number; data?: { error?: { message?: string } } };
    message?: string;
  };
  if (e.response?.status === 403)
    return "Your account does not have permission for this action. Ask your administrator for access.";
  if (e.response?.status === 401)
    return "Your session has expired. Sign in again to continue.";
  return (
    e.response?.data?.error?.message ||
    e.message ||
    "Something went wrong. Please try again. Your changes are still here."
  );
}
