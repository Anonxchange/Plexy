# Wiring Physical Checkout into `Anonxchange/Plexy`

Mount `src/App.tsx` in Plexy as a route such as `/checkout/physical` (keep digital items/gift cards on Plexy's existing checkout).

## 1. Product Detail Page — **Buy Now**
Navigate with query parameters (region, currency, product, AliExpress IDs, and photo):

```ts
const params = new URLSearchParams({
  region: userRegionIso,          // e.g. "NG", "GB", "US", "GH", "KE"
  currency: userCurrency,         // e.g. "NGN", "GBP", "USD", "GHS", "KES"
  id: product.id,
  name: product.title,
  variant: selectedVariantLabel,
  price: String(unitPriceNgn),
  qty: String(quantity),
  image: selectedImageUrl,
  ae_id: product.aliexpressId ?? "",
  ae_sku: selectedSkuAttr ?? "",
});
navigate(`/checkout/physical?${params.toString()}`);
```

## 2. Cart Page — **Checkout** (physical items)
Save the physical cart items to `sessionStorage` and navigate:

```ts
import { CHECKOUT_STORAGE_KEY, type CartItem } from "@/data/checkoutData";

const physicalItems: CartItem[] = cartItems
  .filter((item) => item.isPhysical)
  .map((item) => ({
    id: item.id,
    name: item.title,
    variant: item.variantLabel,
    icon: "jar",
    imageUrl: item.imageUrl,
    unitPriceNgn: item.unitPriceNgn,
    quantity: item.quantity,
    maxQty: item.maxQty ?? 20,
    aliexpressProductId: item.aliexpressId,
    aliexpressSkuAttr: item.skuAttr,
  }));

sessionStorage.setItem(CHECKOUT_STORAGE_KEY, JSON.stringify(physicalItems));
navigate(`/checkout/physical?region=${userRegionIso}&currency=${userCurrency}`);
```

*(Alternatively, mount `<PhysicalCheckout initialItems={physicalItems} initialCountry={country} initialCurrency={currency} />` directly from Plexy's router/cart context.)*

## 3. Supabase backend
See `supabase/README.md` for applying the migration, deploying the 4 Edge Functions (`checkout-create`, `checkout-promo`, `checkout-status`, `checkout-webhook`), and setting secrets.
