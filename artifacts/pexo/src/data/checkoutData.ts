import {
  COUNTRY_BY_ISO,
  COUNTRY_LIST,
  CURRENCY_META,
  type CountryDefinition,
} from './countries';
import {
  createSupabaseCheckoutOrder,
  isSupabaseConfigured,
} from '../lib/supabaseCheckout';
import { getCountryPreferences } from '../lib/country-preferences';
import { countryToCurrency } from '../lib/currency';

export { COUNTRY_LIST, CURRENCY_META };
export type { CountryDefinition };

export type PaymentMethodId = 'card' | 'crypto' | 'gpay' | 'depay';

export type CheckoutView = 'checkout' | 'crypto' | 'proc' | 'success' | 'failed';

export type CountryName = string;

export type RegionIso = string;

export type CurrencyCode = string;

export interface CurrencyMeta {
  code: string;
  symbol: string;
  rateFromNgn: number;
}

export const REGION_BY_COUNTRY: Record<
  CountryName,
  { iso: RegionIso; defaultCurrency: CurrencyCode }
> = Object.fromEntries(
  COUNTRY_LIST.map((c) => [c.name, { iso: c.iso, defaultCurrency: c.currency }])
);

export function resolveInitialRegionAndCurrency(): {
  country: CountryName;
  currency: CurrencyCode;
} {
  if (typeof window === 'undefined') {
    return { country: 'Nigeria', currency: 'NGN' };
  }
  const params = new URLSearchParams(window.location.search);
  const rawCountry = (params.get('country') ?? params.get('region') ?? '').trim();
  const rawCurrency = (params.get('currency') ?? '').trim().toUpperCase();
  const preferredCountry = getCountryPreferences().delivery?.country?.trim();

  let country: CountryName = 'Nigeria';
  let countryIso = '';
  const countryInput = rawCountry || preferredCountry || '';
  if (countryInput) {
    const upper = countryInput.toUpperCase();
    if (COUNTRY_BY_ISO[upper]) {
      country = COUNTRY_BY_ISO[upper].name;
      countryIso = upper;
    } else {
      const matched = COUNTRY_LIST.find(
        (c) => c.name.toLowerCase() === countryInput.toLowerCase()
      );
      if (matched) {
        country = matched.name;
        countryIso = matched.iso;
      }
    }
  }

  const inferredCurrency = countryIso ? countryToCurrency(countryIso) : '';
  const currency: CurrencyCode = (
    rawCurrency in CURRENCY_META
      ? rawCurrency
      : inferredCurrency in CURRENCY_META
        ? inferredCurrency
        : REGION_BY_COUNTRY[country]?.defaultCurrency ?? 'NGN'
  );

  return { country, currency };
}

export type PolicyType = 'terms' | 'privacy' | 'returns';

export interface CartItem {
  id: string;
  name: string;
  variant: string;
  icon: 'jar' | 'dropper';
  imageUrl?: string;
  unitPriceNgn: number;
  quantity: number;
  maxQty: number;
  aliexpressProductId?: string;
  aliexpressSkuAttr?: string;
}

export const CHECKOUT_STORAGE_KEY = 'plexy_physical_checkout_items';

/**
 * Resolves initial checkout items from (in priority order):
 * 1. Explicit `propItems` passed by Plexy router/context
 * 2. Product Detail "Buy Now" query params (?id=...&name=...&price=...)
 * 3. Cart handoff JSON stored in sessionStorage under CHECKOUT_STORAGE_KEY
 * 4. Sample INITIAL_CART_ITEMS for standalone preview
 */
export function resolveInitialCheckoutItems(propItems?: CartItem[]): {
  items: CartItem[];
  isSampleCart: boolean;
} {
  if (propItems && propItems.length > 0) {
    return { items: propItems, isSampleCart: false };
  }

  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    const id = params.get('id')?.trim();
    const name = params.get('name')?.trim();
    const rawPrice = Number(params.get('price'));

    if (id && name && Number.isFinite(rawPrice) && rawPrice >= 0) {
      const qty = Math.max(1, Math.min(99, Math.floor(Number(params.get('qty') ?? 1) || 1)));
      const variant = params.get('variant')?.trim() || 'Standard option';
      const imageUrl = params.get('image')?.trim() || undefined;
      const aliexpressProductId = params.get('ae_id')?.trim() || undefined;
      const aliexpressSkuAttr = params.get('ae_sku')?.trim() || undefined;

      return {
        isSampleCart: false,
        items: [
          {
            id,
            name,
            variant,
            icon: 'jar',
            imageUrl,
            unitPriceNgn: rawPrice,
            quantity: qty,
            maxQty: 20,
            aliexpressProductId,
            aliexpressSkuAttr,
          },
        ],
      };
    }

    try {
      const rawStored = window.sessionStorage.getItem(CHECKOUT_STORAGE_KEY);
      if (rawStored) {
        const parsed = JSON.parse(rawStored);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const valid: CartItem[] = parsed
            .filter(
              (item) =>
                item &&
                typeof item.id === 'string' &&
                typeof item.name === 'string' &&
                Number.isFinite(Number(item.unitPriceNgn)) &&
                Number(item.unitPriceNgn) >= 0
            )
            .map((item) => ({
              id: String(item.id),
              name: String(item.name),
              variant: String(item.variant ?? 'Standard option'),
              icon: item.icon === 'dropper' ? 'dropper' : 'jar',
              imageUrl:
                typeof item.imageUrl === 'string' && item.imageUrl.trim()
                  ? item.imageUrl.trim()
                  : undefined,
              unitPriceNgn: Number(item.unitPriceNgn),
              quantity: Math.max(1, Math.min(99, Math.floor(Number(item.quantity ?? 1) || 1))),
              maxQty: Math.max(1, Math.floor(Number(item.maxQty ?? 20) || 20)),
              aliexpressProductId:
                typeof item.aliexpressProductId === 'string'
                  ? item.aliexpressProductId
                  : undefined,
              aliexpressSkuAttr:
                typeof item.aliexpressSkuAttr === 'string'
                  ? item.aliexpressSkuAttr
                  : undefined,
            }));

          if (valid.length > 0) {
            return { items: valid, isSampleCart: false };
          }
        }
      }
    } catch {
      /* ignore invalid sessionStorage data */
    }
  }

  return { items: INITIAL_CART_ITEMS, isSampleCart: true };
}

export interface ShippingMethod {
  id: 'standard' | 'priority';
  label: string;
  estimate: string;
  minBusinessDays: number;
  maxBusinessDays: number;
  costNgn: number;
}

export interface CryptoOption {
  id: string;
  symbol: string;
  name: string;
  networkLabel: string;
  networkShort?: string;
  rateFromNgn: number;
  decimals: number;
  demoAddress: string;
}

export interface StablecoinGroup {
  symbol: 'USDT' | 'USDC';
  name: string;
  networks: CryptoOption[];
}

export interface BillingAddress {
  country: CountryName;
  firstName: string;
  lastName: string;
  address: string;
  apartment: string;
  city: string;
  state: string;
  postalCode: string;
}

export interface CheckoutFormState {
  email: string;
  phoneCountryCode: string;
  phone: string;
  newsletter: boolean;
  country: CountryName;
  firstName: string;
  lastName: string;
  address: string;
  apartment: string;
  city: string;
  state: string;
  postalCode: string;
  deliveryInstructions: string;
  sendAsGift: boolean;
  giftRecipientName: string;
  giftMessage: string;
  useShippingAsBilling: boolean;
  billing: BillingAddress;
}

export interface CompletedOrder {
  orderNumber: string;
  invoiceId: string;
  items: CartItem[];
  subtotalNgn: number;
  discountNgn: number;
  discountCode?: string;
  taxNgn: number;
  shippingCostNgn: number;
  shippingLabel: string;
  shippingEstimate: string;
  shippingArrivalRange: string;
  region: RegionIso;
  currency: CurrencyCode;
  amountNgn: number;
  email: string;
  phoneFull: string;
  paidVia: string;
  addressLine: string;
  deliveryInstructions?: string;
  billingAddressLine?: string;
  giftRecipientName?: string;
  giftMessage?: string;
}

export const DEMO_MODE = !isSupabaseConfigured();
export const VAT_RATE = 0.075;

export const INITIAL_CART_ITEMS: CartItem[] = [
  {
    id: 'mushroom-gummies-60',
    name: 'Mushroom Gummies',
    variant: '60 count · Sealed amber jar',
    icon: 'jar',
    unitPriceNgn: 72249.3,
    quantity: 1,
    maxQty: 10,
  },
  {
    id: 'lions-mane-drops-30',
    name: 'Lion’s Mane Drops',
    variant: '30 ml · Amber dropper bottle',
    icon: 'dropper',
    unitPriceNgn: 38500,
    quantity: 1,
    maxQty: 10,
  },
];

export const UPSELL_ITEM: CartItem = {
  id: 'reishi-sleep-drops-15',
  name: 'Reishi Sleep Drops',
  variant: '15 ml · Mini travel dropper',
  icon: 'dropper',
  unitPriceNgn: 21500,
  quantity: 1,
  maxQty: 5,
};

export const DIAL_CODES: { code: string; iso: string; country: CountryName }[] =
  COUNTRY_LIST.map((c) => ({ code: c.dialCode, iso: c.iso, country: c.name }));

export const DIAL_CODE_BY_COUNTRY: Record<CountryName, string> = Object.fromEntries(
  COUNTRY_LIST.map((c) => [c.name, c.dialCode])
);

const SHIPPING_BY_ZONE: Record<CountryDefinition['shippingZone'], ShippingMethod[]> = {
  ng: [
    {
      id: 'standard',
      label: 'Standard shipping',
      estimate: 'Tracked courier',
      minBusinessDays: 3,
      maxBusinessDays: 5,
      costNgn: 0,
    },
    {
      id: 'priority',
      label: 'Priority shipping',
      estimate: 'Express dispatch',
      minBusinessDays: 1,
      maxBusinessDays: 2,
      costNgn: 6200,
    },
  ],
  africa: [
    {
      id: 'standard',
      label: 'Regional standard',
      estimate: 'Tracked courier',
      minBusinessDays: 5,
      maxBusinessDays: 8,
      costNgn: 14500,
    },
    {
      id: 'priority',
      label: 'Regional express',
      estimate: 'DHL Express',
      minBusinessDays: 2,
      maxBusinessDays: 4,
      costNgn: 28000,
    },
  ],
  eu_uk: [
    {
      id: 'standard',
      label: 'International tracked',
      estimate: 'Customs cleared',
      minBusinessDays: 7,
      maxBusinessDays: 12,
      costNgn: 32000,
    },
    {
      id: 'priority',
      label: 'Express air',
      estimate: 'Priority courier',
      minBusinessDays: 3,
      maxBusinessDays: 5,
      costNgn: 54000,
    },
  ],
  na: [
    {
      id: 'standard',
      label: 'International tracked',
      estimate: 'Customs cleared',
      minBusinessDays: 7,
      maxBusinessDays: 12,
      costNgn: 32000,
    },
    {
      id: 'priority',
      label: 'Express air',
      estimate: 'Priority courier',
      minBusinessDays: 3,
      maxBusinessDays: 5,
      costNgn: 54000,
    },
  ],
  global: [
    {
      id: 'standard',
      label: 'Global tracked',
      estimate: 'Tracked air mail',
      minBusinessDays: 8,
      maxBusinessDays: 15,
      costNgn: 36000,
    },
    {
      id: 'priority',
      label: 'Global express',
      estimate: 'DHL / FedEx Express',
      minBusinessDays: 4,
      maxBusinessDays: 6,
      costNgn: 62000,
    },
  ],
};

export const SHIPPING_BY_COUNTRY: Record<CountryName, ShippingMethod[]> =
  Object.fromEntries(COUNTRY_LIST.map((c) => [c.name, SHIPPING_BY_ZONE[c.shippingZone]]));

function addBusinessDays(start: Date, businessDays: number): Date {
  const result = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  let remaining = businessDays;
  while (remaining > 0) {
    result.setDate(result.getDate() + 1);
    const day = result.getDay();
    if (day !== 0 && day !== 6) remaining -= 1;
  }
  return result;
}

export function formatArrivalRange(minDays: number, maxDays: number): string {
  const now = new Date();
  const minDate = addBusinessDays(now, minDays);
  const maxDate = addBusinessDays(now, maxDays);
  const fmt = new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
  return `${fmt.format(minDate)} – ${fmt.format(maxDate)}`;
}

export const REGIONS_BY_COUNTRY: Record<
  CountryName,
  { label: string; options: string[] }
> = Object.fromEntries(
  COUNTRY_LIST.map((c) => [
    c.name,
    { label: c.regionLabel, options: c.regions ?? [] },
  ])
);

export const COUNTRIES = Object.keys(REGIONS_BY_COUNTRY) as CountryName[];

export const PRIMARY_CRYPTO_OPTIONS: CryptoOption[] = [
  {
    id: 'btc',
    symbol: 'BTC',
    name: 'Bitcoin',
    networkLabel: 'Bitcoin',
    rateFromNgn: 1 / 150_000_000,
    decimals: 8,
    demoAddress: 'DEMO-BTC-ADDRESS-DO-NOT-SEND-0004',
  },
  {
    id: 'eth',
    symbol: 'ETH',
    name: 'Ethereum',
    networkLabel: 'Ethereum (ERC20)',
    networkShort: 'ERC20',
    rateFromNgn: 1 / 4_800_000,
    decimals: 6,
    demoAddress: 'DEMO-ETH-ADDRESS-DO-NOT-SEND-0005',
  },
  {
    id: 'sol',
    symbol: 'SOL',
    name: 'Solana',
    networkLabel: 'Solana',
    rateFromNgn: 1 / 285_000,
    decimals: 4,
    demoAddress: 'DEMO-SOL-ADDRESS-DO-NOT-SEND-0007',
  },
  {
    id: 'trx',
    symbol: 'TRX',
    name: 'Tron',
    networkLabel: 'Tron (TRC20)',
    networkShort: 'TRC20',
    rateFromNgn: 1 / 360,
    decimals: 2,
    demoAddress: 'DEMO-TRX-ADDRESS-DO-NOT-SEND-0008',
  },
  {
    id: 'bnbbsc',
    symbol: 'BNB',
    name: 'BNB',
    networkLabel: 'BNB Smart Chain (BEP20)',
    networkShort: 'BSC',
    rateFromNgn: 1 / 980_000,
    decimals: 5,
    demoAddress: 'DEMO-BSC-ADDRESS-DO-NOT-SEND-0009',
  },
  {
    id: 'ltc',
    symbol: 'LTC',
    name: 'Litecoin',
    networkLabel: 'Litecoin',
    rateFromNgn: 1 / 130_000,
    decimals: 6,
    demoAddress: 'DEMO-LTC-ADDRESS-DO-NOT-SEND-0006',
  },
];

export const STABLECOIN_GROUPS: StablecoinGroup[] = [
  {
    symbol: 'USDT',
    name: 'USDT',
    networks: [
      {
        id: 'usdttrc20',
        symbol: 'USDT',
        name: 'USDT',
        networkLabel: 'Tron (TRC20)',
        networkShort: 'TRC20',
        rateFromNgn: 1 / 1550,
        decimals: 2,
        demoAddress: 'DEMO-TRX-ADDRESS-DO-NOT-SEND-0001',
      },
      {
        id: 'usdterc20',
        symbol: 'USDT',
        name: 'USDT',
        networkLabel: 'Ethereum (ERC20)',
        networkShort: 'ERC20',
        rateFromNgn: 1 / 1550,
        decimals: 2,
        demoAddress: 'DEMO-ETH-ADDRESS-DO-NOT-SEND-0002',
      },
      {
        id: 'usdtbsc',
        symbol: 'USDT',
        name: 'USDT',
        networkLabel: 'BNB Smart Chain (BEP20)',
        networkShort: 'BEP20',
        rateFromNgn: 1 / 1550,
        decimals: 2,
        demoAddress: 'DEMO-BSC-ADDRESS-DO-NOT-SEND-0010',
      },
      {
        id: 'usdtarb',
        symbol: 'USDT',
        name: 'USDT',
        networkLabel: 'Arbitrum One',
        networkShort: 'ARB',
        rateFromNgn: 1 / 1550,
        decimals: 2,
        demoAddress: 'DEMO-ARB-ADDRESS-DO-NOT-SEND-0011',
      },
      {
        id: 'usdtop',
        symbol: 'USDT',
        name: 'USDT',
        networkLabel: 'Optimism',
        networkShort: 'OP',
        rateFromNgn: 1 / 1550,
        decimals: 2,
        demoAddress: 'DEMO-OP-ADDRESS-DO-NOT-SEND-0012',
      },
      {
        id: 'usdtmatic',
        symbol: 'USDT',
        name: 'USDT',
        networkLabel: 'Polygon',
        networkShort: 'POL',
        rateFromNgn: 1 / 1550,
        decimals: 2,
        demoAddress: 'DEMO-POL-ADDRESS-DO-NOT-SEND-0013',
      },
    ],
  },
  {
    symbol: 'USDC',
    name: 'USDC',
    networks: [
      {
        id: 'usdcsol',
        symbol: 'USDC',
        name: 'USDC',
        networkLabel: 'Solana',
        networkShort: 'Solana',
        rateFromNgn: 1 / 1550,
        decimals: 2,
        demoAddress: 'DEMO-SOL-ADDRESS-DO-NOT-SEND-0003',
      },
      {
        id: 'usdcerc20',
        symbol: 'USDC',
        name: 'USDC',
        networkLabel: 'Ethereum (ERC20)',
        networkShort: 'ERC20',
        rateFromNgn: 1 / 1550,
        decimals: 2,
        demoAddress: 'DEMO-ETH-ADDRESS-DO-NOT-SEND-0014',
      },
      {
        id: 'usdctrc20',
        symbol: 'USDC',
        name: 'USDC',
        networkLabel: 'Tron (TRC20)',
        networkShort: 'TRC20',
        rateFromNgn: 1 / 1550,
        decimals: 2,
        demoAddress: 'DEMO-TRX-ADDRESS-DO-NOT-SEND-0015',
      },
      {
        id: 'usdcbsc',
        symbol: 'USDC',
        name: 'USDC',
        networkLabel: 'BNB Smart Chain (BEP20)',
        networkShort: 'BEP20',
        rateFromNgn: 1 / 1550,
        decimals: 2,
        demoAddress: 'DEMO-BSC-ADDRESS-DO-NOT-SEND-0016',
      },
      {
        id: 'usdcarb',
        symbol: 'USDC',
        name: 'USDC',
        networkLabel: 'Arbitrum One',
        networkShort: 'ARB',
        rateFromNgn: 1 / 1550,
        decimals: 2,
        demoAddress: 'DEMO-ARB-ADDRESS-DO-NOT-SEND-0017',
      },
      {
        id: 'usdcmatic',
        symbol: 'USDC',
        name: 'USDC',
        networkLabel: 'Polygon',
        networkShort: 'POL',
        rateFromNgn: 1 / 1550,
        decimals: 2,
        demoAddress: 'DEMO-POL-ADDRESS-DO-NOT-SEND-0018',
      },
    ],
  },
];

export const ALL_CRYPTO_OPTIONS: CryptoOption[] = [
  ...PRIMARY_CRYPTO_OPTIONS,
  ...STABLECOIN_GROUPS.flatMap((g) => g.networks),
];

export function findCryptoOption(id: string): CryptoOption {
  return ALL_CRYPTO_OPTIONS.find((c) => c.id === id) ?? STABLECOIN_GROUPS[0].networks[0];
}

export function formatMoney(
  amountNgn: number,
  currency: CurrencyCode = 'NGN'
): string {
  const meta = CURRENCY_META[currency];
  const converted = amountNgn * meta.rateFromNgn;
  return (
    meta.symbol +
    converted.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  );
}

export function formatCoinAmount(ngnTotal: number, option: CryptoOption): string {
  return (ngnTotal * option.rateFromNgn).toFixed(option.decimals);
}

export function formatUnitRate(
  option: CryptoOption,
  currency: CurrencyCode = 'NGN'
): string {
  const ngnPerCoin = 1 / option.rateFromNgn;
  return formatMoney(ngnPerCoin, currency);
}

export function buildWalletUri(option: CryptoOption, address: string, amount: string): string | null {
  if (!address || address.startsWith('DEMO-')) return null;
  const c = option.id.toLowerCase();
  if (c.startsWith('btc')) return `bitcoin:${address}?amount=${amount}`;
  if (c.startsWith('ltc')) return `litecoin:${address}?amount=${amount}`;
  if (c.startsWith('sol') || c.includes('sol')) return `solana:${address}?amount=${amount}`;
  if (c.includes('trc') || c.startsWith('trx')) return `tron:${address}?amount=${amount}`;
  if (c.startsWith('eth') || c.includes('erc20') || c.includes('arb') || c.includes('matic')) {
    return `ethereum:${address}?value=${amount}`;
  }
  return null;
}

export type ValidationErrors = Partial<
  Record<
    | 'email'
    | 'phone'
    | 'firstName'
    | 'lastName'
    | 'address'
    | 'city'
    | 'billingFirstName'
    | 'billingLastName'
    | 'billingAddress'
    | 'billingCity',
    string
  >
>;

export function validateCheckoutForm(form: CheckoutFormState): ValidationErrors {
  const errors: ValidationErrors = {};
  if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) {
    errors.email = 'Enter a valid email address';
  }
  const phoneDigits = form.phone.replace(/\D/g, '');
  if (phoneDigits.length < 7 || phoneDigits.length > 15) {
    errors.phone = 'Enter a valid phone number';
  }
  if (!form.firstName.trim()) {
    errors.firstName = 'Enter a first name';
  }
  if (!form.lastName.trim()) {
    errors.lastName = 'Enter a last name';
  }
  if (!form.address.trim()) {
    errors.address = 'Enter a delivery address';
  }
  if (!form.city.trim()) {
    errors.city = 'Enter a city';
  }
  if (!form.useShippingAsBilling) {
    if (!form.billing.firstName.trim()) {
      errors.billingFirstName = 'Enter a first name';
    }
    if (!form.billing.lastName.trim()) {
      errors.billingLastName = 'Enter a last name';
    }
    if (!form.billing.address.trim()) {
      errors.billingAddress = 'Enter a billing address';
    }
    if (!form.billing.city.trim()) {
      errors.billingCity = 'Enter a city';
    }
  }
  return errors;
}

export interface OrderPayload {
  region: RegionIso;
  currency: CurrencyCode;
  amountNgn: number;
  amountLocal: number;
  items: {
    id: string;
    quantity: number;
    unitPriceNgn: number;
    aliexpressProductId?: string;
    aliexpressSkuAttr?: string;
  }[];
  discountCode?: string;
  taxNgn: number;
  email: string;
  phone: string;
  shipping: {
    firstName: string;
    lastName: string;
    country: CountryName;
    state: string;
    city: string;
    address: string;
    apartment: string;
    postalCode: string;
    deliveryInstructions: string;
    method: ShippingMethod['id'];
  };
  billing: {
    sameAsShipping: boolean;
    country: CountryName;
    firstName: string;
    lastName: string;
    address: string;
    apartment: string;
    city: string;
    state: string;
    postalCode: string;
  };
  gift?: {
    recipientName: string;
    message: string;
  };
}

/**
 * Supabase-only checkout payment hooks (matches Anonxchange/Plexy).
 * When VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are configured, each hook
 * invokes the `checkout-create` Supabase Edge Function. Otherwise DEMO_MODE stays active.
 */
export const paymentHooks = {
  card: async (order: OrderPayload) => {
    if (DEMO_MODE) return null;
    return createSupabaseCheckoutOrder(order, 'card');
  },
  crypto: async (order: OrderPayload, payCurrency: string) => {
    if (DEMO_MODE) return null;
    return createSupabaseCheckoutOrder(order, 'crypto', payCurrency);
  },
  gpay: async (order: OrderPayload) => {
    if (DEMO_MODE) return null;
    return createSupabaseCheckoutOrder(order, 'gpay');
  },
  depay: async (order: OrderPayload) => {
    if (DEMO_MODE) return null;
    return createSupabaseCheckoutOrder(order, 'depay');
  },
};

export function generateInvoiceId(): string {
  return `PLX-${Math.floor(100000 + Math.random() * 900000)}`;
}

export function generateOrderNumber(): string {
  return `ORD-${Math.floor(100000 + Math.random() * 900000)}`;
}
