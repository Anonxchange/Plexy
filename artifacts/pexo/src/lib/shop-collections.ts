import {
  aliexpressService,
  MARKET_CHANGED_EVENT,
  type AeSubcategoryNode,
  type AliExpressProduct,
} from "./aliexpress-service";

export interface ShopCollectionSummary {
  id: string;
  title: string;
  handle: string;
  description?: string;
  image?: {
    url: string;
    altText?: string | null;
  } | null;
}

export interface CollectionTagTile {
  tag: string;
  label: string;
  image?: string;
  alt: string;
  count: number;
}

export interface CollectionProductTypeGroup {
  productType: string;
  image?: string;
  tags: CollectionTagTile[];
  productCount: number;
}

export interface CollectionCatalog {
  collection: ShopCollectionSummary | null;
  products: AliExpressProduct[];
  groups: CollectionProductTypeGroup[];
  allTags: CollectionTagTile[];
  productTypes: string[];
}

const COLLECTIONS_TTL_MS = 180_000;
let collectionsPromise: Promise<ShopCollectionSummary[]> | null = null;
let collectionsExpiresAt = 0;

const collectionCatalogCache = new Map<string, Promise<CollectionCatalog>>();

if (typeof window !== "undefined") {
  window.addEventListener(MARKET_CHANGED_EVENT, () => {
    collectionsPromise = null;
    collectionsExpiresAt = 0;
    collectionCatalogCache.clear();
  });
}

export function clearShopCollectionCache(): void {
  collectionsPromise = null;
  collectionsExpiresAt = 0;
  collectionCatalogCache.clear();
}

export async function fetchAllCollections(): Promise<ShopCollectionSummary[]> {
  if (collectionsPromise && Date.now() < collectionsExpiresAt) {
    return collectionsPromise;
  }

  collectionsExpiresAt = Date.now() + COLLECTIONS_TTL_MS;
  collectionsPromise = (async () => {
    const out: ShopCollectionSummary[] = [];
    const seen = new Set<string>();
    let cursor: string | undefined;

    for (let page = 0; page < 10; page += 1) {
      const res = await aliexpressService.getCollections(50, cursor);
      const edges: Array<{ node?: any }> = Array.isArray(res.collections) ? res.collections : [];
      for (const edge of edges) {
        const node = edge?.node;
        if (!node?.handle || seen.has(node.handle)) continue;
        seen.add(node.handle);
        out.push({
          id: String(node.id || node.handle),
          title: String(node.title || node.handle),
          handle: String(node.handle),
          description: typeof node.description === "string" ? node.description : undefined,
          image: node.image?.url
            ? { url: String(node.image.url), altText: node.image.altText ?? null }
            : null,
        });
      }
      if (!res.pageInfo?.hasNextPage || !res.pageInfo?.endCursor) break;
      cursor = res.pageInfo.endCursor;
    }

    return out;
  })();

  collectionsPromise.catch(() => {
    collectionsPromise = null;
    collectionsExpiresAt = 0;
  });

  return collectionsPromise;
}

function firstImageOf(product: AliExpressProduct): { url?: string; alt: string } {
  const img = product.node.images?.edges?.[0]?.node;
  return {
    url: img?.url,
    alt: img?.altText || product.node.title || "",
  };
}

const GENERIC_CATEGORY_WORDS = new Set([
  "and", "the", "for", "with", "other", "all", "new", "hot", "set", "sets",
  "tools", "parts", "items", "products", "supplies", "accessories", "equipment",
  "device", "devices", "goods", "home", "men", "women", "kids",
]);

function expandTokenStems(tok: string): string[] {
  const stems = new Set<string>([tok]);
  if (tok.endsWith("ies") && tok.length > 4) stems.add(`${tok.slice(0, -3)}y`);
  if (tok.endsWith("es") && tok.length > 4) stems.add(tok.slice(0, -2));
  if (tok.endsWith("s") && tok.length > 3) stems.add(tok.slice(0, -1));
  return Array.from(stems);
}

function categoryTokens(label: string): string[][] {
  return label
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 3 && !GENERIC_CATEGORY_WORDS.has(w))
    .map(expandTokenStems);
}

function assignMatchedProductImages(
  groups: CollectionProductTypeGroup[],
  allTags: CollectionTagTile[],
  products: AliExpressProduct[],
): void {
  if (!products.length) return;

  const usedImages = new Set<string>();
  for (const g of groups) {
    if (g.image) usedImages.add(g.image);
    for (const t of g.tags) {
      if (t.image) usedImages.add(t.image);
    }
  }
  for (const t of allTags) {
    if (t.image) usedImages.add(t.image);
  }

  const productIndex = products
    .map((p) => {
      const { url } = firstImageOf(p);
      if (!url) return null;
      const titleLower = `${p.node.title || ""} ${p.node.productType || ""} ${(p.node.tags || []).join(" ")}`.toLowerCase();
      return { url, titleLower };
    })
    .filter((x): x is { url: string; titleLower: string } => x !== null);

  const pickUnusedImage = (label: string): string | undefined => {
    const tokenGroups = categoryTokens(label);
    if (tokenGroups.length === 0) return undefined;
    let bestUrl: string | undefined;
    let bestScore = 0;
    for (const item of productIndex) {
      if (usedImages.has(item.url)) continue;
      let score = 0;
      for (const variants of tokenGroups) {
        if (variants.some((v) => item.titleLower.includes(v))) score += 1;
      }
      if (score > bestScore) {
        bestScore = score;
        bestUrl = item.url;
      }
    }
    if (bestUrl) usedImages.add(bestUrl);
    return bestUrl;
  };

  const matchedTagImages = new Map<string, string>();
  for (const g of groups) {
    for (const t of g.tags) {
      if (!t.image) {
        const key = t.label.toLocaleLowerCase();
        const img = matchedTagImages.get(key) ?? pickUnusedImage(t.label);
        if (img) {
          t.image = img;
          matchedTagImages.set(key, img);
        }
      }
    }
    if (!g.image) {
      const childImg = g.tags.find((t) => Boolean(t.image))?.image;
      g.image = childImg ?? pickUnusedImage(g.productType);
    }
  }

  for (const t of allTags) {
    if (!t.image) {
      const key = t.label.toLocaleLowerCase();
      t.image = matchedTagImages.get(key) ?? pickUnusedImage(t.label);
    }
  }
}

export function enrichCatalogImages(
  catalog: CollectionCatalog,
  extraProducts: AliExpressProduct[],
): CollectionCatalog {
  if (!extraProducts.length) return catalog;
  const groups = catalog.groups.map((g) => ({
    ...g,
    tags: g.tags.map((t) => ({ ...t })),
  }));
  const allTags = catalog.allTags.map((t) => ({ ...t }));
  assignMatchedProductImages(groups, allTags, extraProducts);
  return {
    ...catalog,
    groups,
    allTags,
  };
}

export function buildCollectionCatalog(
  collection: ShopCollectionSummary | null,
  products: AliExpressProduct[],
  subcategories: AeSubcategoryNode[] = [],
): CollectionCatalog {
  const typeBuckets = new Map<
    string,
    {
      displayType: string;
      firstImage?: string;
      productCount: number;
      tagMap: Map<string, CollectionTagTile>;
    }
  >();

  const globalTagMap = new Map<string, CollectionTagTile>();

  const ensureBucket = (displayType: string, fallbackImg?: string) => {
    const typeKey = displayType.toLocaleLowerCase();
    let bucket = typeBuckets.get(typeKey);
    if (!bucket) {
      bucket = {
        displayType,
        firstImage: fallbackImg,
        productCount: 0,
        tagMap: new Map(),
      };
      typeBuckets.set(typeKey, bucket);
    } else if (!bucket.firstImage && fallbackImg) {
      bucket.firstImage = fallbackImg;
    }
    return bucket;
  };

  for (const product of products) {
    const node = product.node;
    const rawType = (node.productType || "").trim();
    const displayType = rawType || collection?.title || "Products";
    const { url: prodImg, alt: prodAlt } = firstImageOf(product);

    const bucket = ensureBucket(displayType, prodImg);
    bucket.productCount += 1;

    const rawTags = Array.isArray(node.tags)
      ? node.tags.map((t) => String(t).trim()).filter(Boolean)
      : [];

    if (rawTags.length === 0) {
      const existing = bucket.tagMap.get("__all__");
      if (existing) {
        existing.count += 1;
        if (!existing.image && prodImg) {
          existing.image = prodImg;
          existing.alt = prodAlt;
        }
      } else {
        bucket.tagMap.set("__all__", {
          tag: "",
          label: displayType,
          image: prodImg,
          alt: prodAlt || displayType,
          count: 1,
        });
      }
    } else {
      for (const tag of rawTags) {
        const tagKey = tag.toLocaleLowerCase();

        const typeTag = bucket.tagMap.get(tagKey);
        if (typeTag) {
          typeTag.count += 1;
          if (!typeTag.image && prodImg) {
            typeTag.image = prodImg;
            typeTag.alt = prodAlt || tag;
          }
        } else {
          bucket.tagMap.set(tagKey, {
            tag,
            label: tag,
            image: prodImg,
            alt: prodAlt || tag,
            count: 1,
          });
        }

        const globalTag = globalTagMap.get(tagKey);
        if (globalTag) {
          globalTag.count += 1;
          if (!globalTag.image && prodImg) {
            globalTag.image = prodImg;
            globalTag.alt = prodAlt || tag;
          }
        } else {
          globalTagMap.set(tagKey, {
            tag,
            label: tag,
            image: prodImg,
            alt: prodAlt || tag,
            count: 1,
          });
        }
      }
    }
  }

  // Merge all visible subcategories from ae_categories so unsynced subcategories still appear
  if (subcategories.length > 0) {
    const subById = new Map(subcategories.map((s) => [s.id, s]));
    const collectionId = collection?.id;

    const usedGroupImages = new Set<string>();
    for (const b of typeBuckets.values()) {
      if (b.firstImage) usedGroupImages.add(b.firstImage);
    }

    const usedTagImages = new Set<string>();
    const tagAssignedImage = new Map<string, string>();
    for (const [tKey, tVal] of globalTagMap.entries()) {
      if (tVal.image) {
        usedTagImages.add(tVal.image);
        tagAssignedImage.set(tKey, tVal.image);
      }
    }

    const resolveLevel2Ancestor = (sub: AeSubcategoryNode): AeSubcategoryNode => {
      let cur = sub;
      for (let hop = 0; hop < 6; hop += 1) {
        if (!cur.parentId || cur.parentId === collectionId) return cur;
        const parent = subById.get(cur.parentId);
        if (!parent) return cur;
        cur = parent;
      }
      return cur;
    };

    // Process deeper leaf categories first so they keep their own image before parents borrow it
    const orderedSubs = [...subcategories].sort(
      (a, b) => (b.level ?? 0) - (a.level ?? 0),
    );

    for (const sub of orderedSubs) {
      const name = sub.name.trim();
      if (!name) continue;
      const topChild = resolveLevel2Ancestor(sub);
      const displayType = topChild.name.trim() || name;

      const groupCandidate = topChild.imageUrl || sub.imageUrl || undefined;
      const uniqueGroupImg =
        groupCandidate && !usedGroupImages.has(groupCandidate) ? groupCandidate : undefined;
      const bucket = ensureBucket(displayType, uniqueGroupImg);
      if (bucket.firstImage) usedGroupImages.add(bucket.firstImage);

      if (topChild.id !== sub.id) {
        const tagKey = name.toLocaleLowerCase();
        const alreadyAssigned = tagAssignedImage.get(tagKey);
        let tagImg = alreadyAssigned;
        if (!tagImg && sub.imageUrl && !usedTagImages.has(sub.imageUrl)) {
          tagImg = sub.imageUrl;
          usedTagImages.add(tagImg);
          tagAssignedImage.set(tagKey, tagImg);
        }

        const existingTypeTag = bucket.tagMap.get(tagKey);
        if (!existingTypeTag) {
          bucket.tagMap.set(tagKey, {
            tag: name,
            label: name,
            image: tagImg,
            alt: name,
            count: 0,
          });
        } else if (!existingTypeTag.image && tagImg) {
          existingTypeTag.image = tagImg;
        }

        const existingGlobal = globalTagMap.get(tagKey);
        if (!existingGlobal) {
          globalTagMap.set(tagKey, {
            tag: name,
            label: name,
            image: tagImg,
            alt: name,
            count: 0,
          });
        } else if (!existingGlobal.image && tagImg) {
          existingGlobal.image = tagImg;
        }
      }
    }

    for (const bucket of typeBuckets.values()) {
      if (bucket.tagMap.size === 0) {
        bucket.tagMap.set("__all__", {
          tag: "",
          label: bucket.displayType,
          image: bucket.firstImage,
          alt: bucket.displayType,
          count: bucket.productCount,
        });
      }
    }
  }

  const groups: CollectionProductTypeGroup[] = Array.from(typeBuckets.values())
    .sort((a, b) => b.productCount - a.productCount || a.displayType.localeCompare(b.displayType))
    .map((bucket) => ({
      productType: bucket.displayType,
      image: bucket.firstImage,
      productCount: bucket.productCount,
      tags: Array.from(bucket.tagMap.values()).sort(
        (a, b) => b.count - a.count || a.label.localeCompare(b.label),
      ),
    }));

  const allTags = Array.from(globalTagMap.values()).sort(
    (a, b) => b.count - a.count || a.label.localeCompare(b.label),
  );

  assignMatchedProductImages(groups, allTags, products);

  const productTypes = groups.map((g) => g.productType);

  return {
    collection,
    products,
    groups,
    allTags,
    productTypes,
  };
}

export async function fetchCollectionCatalog(handle: string): Promise<CollectionCatalog> {
  const key = handle.trim();
  const cached = collectionCatalogCache.get(key);
  if (cached) return cached;

  const job = (async (): Promise<CollectionCatalog> => {
    const allProducts: AliExpressProduct[] = [];
    const seenIds = new Set<string>();
    let collectionMeta: ShopCollectionSummary | null = null;
    let subcategories: AeSubcategoryNode[] = [];
    let cursor: string | undefined;

    for (let page = 0; page < 4; page += 1) {
      const res = await aliexpressService.getCollectionProducts(key, 250, cursor);
      if (res.collection && !collectionMeta) {
        collectionMeta = {
          id: String(res.collection.id || key),
          title: String(res.collection.title || key),
          handle: String(res.collection.handle || key),
          description: res.collection.description,
          image: res.collection.image?.url
            ? { url: String(res.collection.image.url), altText: res.collection.image.altText ?? null }
            : null,
        };
      }
      if (page === 0 && Array.isArray(res.subcategories)) {
        subcategories = res.subcategories;
      }
      const edges: AliExpressProduct[] = Array.isArray(res.products) ? res.products : [];
      for (const edge of edges) {
        const id = edge?.node?.id;
        if (!id || seenIds.has(id)) continue;
        seenIds.add(id);
        allProducts.push(edge);
      }
      if (!res.pageInfo?.hasNextPage || !res.pageInfo?.endCursor) break;
      cursor = res.pageInfo.endCursor;
    }

    return buildCollectionCatalog(collectionMeta, allProducts, subcategories);
  })();

  collectionCatalogCache.set(key, job);
  job.catch(() => {
    if (collectionCatalogCache.get(key) === job) {
      collectionCatalogCache.delete(key);
    }
  });

  return job;
}
