import { useCallback, useEffect, useRef, useState } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import { SecurityLockIcon, Tick02Icon } from '@hugeicons/core-free-icons';
import {
  BillingAddress,
  COUNTRY_LIST,
  CURRENCY_META,
  CartItem,
  CheckoutFormState,
  CheckoutView,
  CompletedOrder,
  CountryName,
  CurrencyCode,
  DEMO_MODE,
  DIAL_CODE_BY_COUNTRY,
  INITIAL_CART_ITEMS,
  PaymentMethodId,
  PolicyType,
  REGION_BY_COUNTRY,
  REGIONS_BY_COUNTRY,
  SHIPPING_BY_COUNTRY,
  ShippingMethod,
  UPSELL_ITEM,
  VAT_RATE,
  ValidationErrors,
  findCryptoOption,
  formatArrivalRange,
  formatCoinAmount,
  formatMoney,
  generateInvoiceId,
  generateOrderNumber,
  paymentHooks,
  resolveInitialCheckoutItems,
  resolveInitialRegionAndCurrency,
  validateCheckoutForm,
} from '../data/checkoutData';
import { PlexyBrandMark } from '../components/Icons';
import { CheckoutForm } from '../components/CheckoutForm';
import { OrderSummary } from '../components/OrderSummary';
import { CryptoInvoiceView } from '../components/CryptoInvoiceView';
import { FailedView, ProcessingView, SuccessView } from '../components/StatusViews';
import { PolicyModal } from '../components/PolicyModal';
import {
  checkSupabaseInvoiceStatus,
  checkSupabasePromoCode,
} from '../lib/supabaseCheckout';
import { useAeShippingRates } from '../hooks/use-ae-shipping-rates';

const INITIAL_FORM: CheckoutFormState = {
  email: '',
  phoneCountryCode: '+234',
  phone: '',
  newsletter: true,
  country: 'Nigeria',
  firstName: '',
  lastName: '',
  address: '',
  apartment: '',
  city: '',
  state: 'Federal Capital Territory',
  postalCode: '',
  deliveryInstructions: '',
  sendAsGift: false,
  giftRecipientName: '',
  giftMessage: '',
  useShippingAsBilling: true,
  billing: {
    country: 'Nigeria',
    firstName: '',
    lastName: '',
    address: '',
    apartment: '',
    city: '',
    state: 'Federal Capital Territory',
    postalCode: '',
  },
};

const FIELD_DOM_ID: Record<keyof ValidationErrors, string> = {
  email: 'em',
  phone: 'ph',
  firstName: 'fn',
  lastName: 'ln',
  address: 'addr',
  city: 'city',
  billingFirstName: 'b-fn',
  billingLastName: 'b-ln',
  billingAddress: 'b-addr',
  billingCity: 'b-city',
};

const INVOICE_SECONDS = 20 * 60;

export interface CheckoutAppProps {
  initialItems?: CartItem[];
  initialCountry?: CountryName;
  initialCurrency?: CurrencyCode;
}

export default function PhysicalCheckout({
  initialItems,
  initialCountry,
  initialCurrency,
}: CheckoutAppProps = {}) {
  const initialLocaleRef = useRef<{ country: CountryName; currency: CurrencyCode } | null>(
    null
  );
  if (initialLocaleRef.current === null) {
    const resolved = resolveInitialRegionAndCurrency();
    const country = initialCountry ?? resolved.country;
    const currency =
      initialCurrency ??
      (initialCountry ? REGION_BY_COUNTRY[initialCountry].defaultCurrency : resolved.currency);
    initialLocaleRef.current = { country, currency };
  }
  const initialCartRef = useRef<{ items: CartItem[]; isSampleCart: boolean } | null>(null);
  if (initialCartRef.current === null) {
    initialCartRef.current = resolveInitialCheckoutItems(initialItems);
  }
  const [view, setView] = useState<CheckoutView>('checkout');
  const [currency, setCurrency] = useState<CurrencyCode>(
    initialLocaleRef.current.currency
  );
  const [form, setForm] = useState<CheckoutFormState>(() => {
    const startCountry = initialLocaleRef.current!.country;
    const startRegion = REGIONS_BY_COUNTRY[startCountry].options[0];
    return {
      ...INITIAL_FORM,
      country: startCountry,
      state: startRegion,
      phoneCountryCode: DIAL_CODE_BY_COUNTRY[startCountry],
      billing: {
        ...INITIAL_FORM.billing,
        country: startCountry,
        state: startRegion,
      },
    };
  });
  const [errors, setErrors] = useState<ValidationErrors>({});
  const [cartItems, setCartItems] = useState<CartItem[]>(initialCartRef.current.items);
  const isSampleCart = initialCartRef.current.isSampleCart;
  const [appliedPromo, setAppliedPromo] = useState<string | null>(null);
  const [shippingMethodId, setShippingMethodId] =
    useState<ShippingMethod['id']>('standard');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodId>('card');
  const [selectedCoinId, setSelectedCoinId] = useState<string>('usdttrc20');
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [activePolicy, setActivePolicy] = useState<PolicyType | null>(null);

  // Crypto invoice session state
  const [invoiceId, setInvoiceId] = useState<string>('');
  const [invoiceAddress, setInvoiceAddress] = useState<string>('');
  const [invoiceCryptoAmt, setInvoiceCryptoAmt] = useState<string>('');
  const [remainingSeconds, setRemainingSeconds] = useState<number>(INVOICE_SECONDS);
  const [confirmStep, setConfirmStep] = useState<number>(0);
  const [confirmCount, setConfirmCount] = useState<number>(0);
  const [partialInfo, setPartialInfo] = useState<{
    received: string;
    remaining: string;
  } | null>(null);

  // Completed / failed state
  const [completedOrder, setCompletedOrder] = useState<CompletedOrder | null>(null);
  const [failureInfo, setFailureInfo] = useState<{ title: string; message: string }>({
    title: 'Payment failed',
    message: 'We could not confirm your payment. Please try again.',
  });

  const timersRef = useRef<number[]>([]);
  const countdownRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const aeShipping = useAeShippingRates();
  useEffect(() => {
    const countryIso = COUNTRY_LIST.find((country) => country.name === form.country)?.iso;
    const shippingItems = cartItems
      .filter((item) => item.aliexpressProductId)
      .map((item) => ({
        productId: item.aliexpressProductId!,
        skuId: item.aliexpressSkuAttr,
        quantity: item.quantity,
      }));
    if (!countryIso || shippingItems.length === 0) {
      aeShipping.reset();
      return;
    }
    void aeShipping.fetchRatesForItems({ items: shippingItems, country: countryIso });
    return aeShipping.reset;
  }, [cartItems, form.country, aeShipping.fetchRatesForItems, aeShipping.reset]);

  useEffect(() => {
    if (aeShipping.rates.length > 0) {
      setShippingMethodId('live-0');
    }
  }, [aeShipping.rates]);

  const subtotalNgn = cartItems.reduce(
    (sum, item) => sum + item.unitPriceNgn * item.quantity,
    0
  );
  const liveShippingMethods: ShippingMethod[] = aeShipping.rates
    .filter((rate) => rate.logisticPrice !== null)
    .map((rate, index) => ({
      id: `live-${index}`,
      label: rate.logisticAftName || rate.logisticName,
      estimate: formatArrivalRange(
        rate.minDeliveryTime ?? 7,
        rate.maxDeliveryTime ?? rate.minDeliveryTime ?? 20,
      ),
      minBusinessDays: rate.minDeliveryTime ?? 7,
      maxBusinessDays: rate.maxDeliveryTime ?? rate.minDeliveryTime ?? 20,
      costNgn: (rate.logisticPrice ?? 0) / CURRENCY_META.USD.rateFromNgn,
    }));
  const availableShipping =
    liveShippingMethods.length > 0
      ? liveShippingMethods
      : SHIPPING_BY_COUNTRY[form.country];
  const selectedShipping =
    availableShipping.find((m) => m.id === shippingMethodId) ?? availableShipping[0];
  const selectedCoin = findCryptoOption(selectedCoinId);

  const discountNgn = appliedPromo ? subtotalNgn * 0.1 : 0;
  const discountedSubtotal = Math.max(0, subtotalNgn - discountNgn);
  const taxNgn = cartItems.length > 0 ? discountedSubtotal * VAT_RATE : 0;
  const shippingCostNgn = cartItems.length > 0 ? selectedShipping.costNgn : 0;
  const orderTotalNgn = discountedSubtotal + taxNgn + shippingCostNgn;

  const addressLine = [
    form.address.trim(),
    form.apartment.trim(),
    form.city.trim(),
    form.state,
    form.country,
  ]
    .filter(Boolean)
    .join(', ');

  const billingAddressLine = form.useShippingAsBilling
    ? undefined
    : [
        form.billing.address.trim(),
        form.billing.apartment.trim(),
        form.billing.city.trim(),
        form.billing.state,
        form.billing.country,
      ]
        .filter(Boolean)
        .join(', ');

  const clearTimers = useCallback(() => {
    if (countdownRef.current !== null) {
      window.clearInterval(countdownRef.current);
      countdownRef.current = null;
    }
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  }, []);

  useEffect(() => {
    return () => {
      clearTimers();
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, [clearTimers]);

  const showNotice = useCallback((msg: string) => {
    setStatusMessage(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    if (msg) {
      toastTimerRef.current = window.setTimeout(() => setStatusMessage(''), 5000);
    }
  }, []);

  const handleFieldChange = useCallback(
    <K extends keyof CheckoutFormState>(field: K, value: CheckoutFormState[K]) => {
      setForm((prev) => ({ ...prev, [field]: value }));
      if (field === 'country') {
        const nextCountry = value as CountryName;
        setCurrency(REGION_BY_COUNTRY[nextCountry].defaultCurrency);
      }
      if (field === 'useShippingAsBilling' && value === true) {
        setErrors((prev) => {
          const next = { ...prev };
          delete next.billingFirstName;
          delete next.billingLastName;
          delete next.billingAddress;
          delete next.billingCity;
          return next;
        });
      }
      if (field in errors) {
        setErrors((prev) => {
          const next = { ...prev };
          delete next[field as keyof ValidationErrors];
          return next;
        });
      }
    },
    [errors]
  );

  const handleBillingFieldChange = useCallback(
    <K extends keyof BillingAddress>(field: K, value: BillingAddress[K]) => {
      setForm((prev) => ({
        ...prev,
        billing: { ...prev.billing, [field]: value },
      }));
      const errorKeyMap: Partial<Record<keyof BillingAddress, keyof ValidationErrors>> = {
        firstName: 'billingFirstName',
        lastName: 'billingLastName',
        address: 'billingAddress',
        city: 'billingCity',
      };
      const errorKey = errorKeyMap[field];
      if (errorKey && errorKey in errors) {
        setErrors((prev) => {
          const next = { ...prev };
          delete next[errorKey];
          return next;
        });
      }
    },
    [errors]
  );

  const handleApplyPromo = async (code: string) => {
    if (!code) {
      showNotice('');
      return;
    }
    if (DEMO_MODE) {
      if (code.toUpperCase() === 'SAVE10') {
        setAppliedPromo('SAVE10');
        showNotice('Demo promo SAVE10 applied (10% off subtotal).');
      } else {
        showNotice('Discount codes are checked by Supabase in live mode. Try SAVE10.');
      }
      return;
    }

    try {
      const result = await checkSupabasePromoCode(code, subtotalNgn);
      if (result.valid && result.code) {
        setAppliedPromo(result.code);
        showNotice(`Promo ${result.code} applied.`);
      } else {
        showNotice(result.message ?? 'Discount code is invalid or expired.');
      }
    } catch {
      showNotice('Could not verify discount code right now.');
    }
  };

  const completeOrder = useCallback(
    (paidVia: string, activeInvoiceId: string) => {
      clearTimers();
      setCompletedOrder({
        orderNumber: generateOrderNumber(),
        invoiceId: activeInvoiceId,
        items: cartItems.map((i) => ({ ...i })),
        subtotalNgn,
        discountNgn,
        discountCode: appliedPromo ?? undefined,
        taxNgn,
        shippingCostNgn,
        shippingLabel: selectedShipping.label,
        shippingEstimate: selectedShipping.estimate,
        shippingArrivalRange: formatArrivalRange(
          selectedShipping.minBusinessDays,
          selectedShipping.maxBusinessDays
        ),
        region: REGION_BY_COUNTRY[form.country].iso,
        currency,
        amountNgn: orderTotalNgn,
        email: form.email.trim(),
        phoneFull: `${form.phoneCountryCode} ${form.phone.trim()}`,
        paidVia,
        addressLine,
        deliveryInstructions: form.deliveryInstructions.trim() || undefined,
        billingAddressLine,
        giftRecipientName: form.sendAsGift
          ? form.giftRecipientName.trim() || undefined
          : undefined,
        giftMessage: form.sendAsGift
          ? form.giftMessage.trim() || undefined
          : undefined,
      });
      setView('success');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [
      addressLine,
      appliedPromo,
      billingAddressLine,
      cartItems,
      clearTimers,
      currency,
      discountNgn,
      form.country,
      form.deliveryInstructions,
      form.email,
      form.giftMessage,
      form.giftRecipientName,
      form.phone,
      form.phoneCountryCode,
      form.sendAsGift,
      orderTotalNgn,
      selectedShipping.estimate,
      selectedShipping.label,
      selectedShipping.maxBusinessDays,
      selectedShipping.minBusinessDays,
      shippingCostNgn,
      subtotalNgn,
      taxNgn,
    ]
  );

  const triggerFailure = useCallback(
    (title: string, message: string) => {
      clearTimers();
      setFailureInfo({ title, message });
      setView('failed');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [clearTimers]
  );

  const handleSubmit = async () => {
    if (cartItems.length === 0) {
      showNotice('Add at least one item to your cart before checking out.');
      return;
    }

    const nextErrors = validateCheckoutForm(form);
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      const firstKey = Object.keys(nextErrors)[0] as keyof ValidationErrors;
      const el = document.getElementById(FIELD_DOM_ID[firstKey]);
      el?.focus();
      showNotice('Fix the highlighted fields to continue.');
      return;
    }

    const payload = {
      region: REGION_BY_COUNTRY[form.country].iso,
      currency,
      amountNgn: orderTotalNgn,
      amountLocal: Number((orderTotalNgn * CURRENCY_META[currency].rateFromNgn).toFixed(2)),
      items: cartItems.map((i) => ({
        id: i.id,
        quantity: i.quantity,
        unitPriceNgn: i.unitPriceNgn,
        aliexpressProductId: i.aliexpressProductId,
        aliexpressSkuAttr: i.aliexpressSkuAttr,
      })),
      discountCode: appliedPromo ?? undefined,
      taxNgn,
      email: form.email.trim(),
      phone: `${form.phoneCountryCode} ${form.phone.trim()}`,
      shipping: {
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        country: form.country,
        state: form.state,
        city: form.city.trim(),
        address: form.address.trim(),
        apartment: form.apartment.trim(),
        postalCode: form.postalCode.trim(),
        deliveryInstructions: form.deliveryInstructions.trim(),
        method: selectedShipping.id,
      },
      billing: form.useShippingAsBilling
        ? {
            sameAsShipping: true,
            country: form.country,
            firstName: form.firstName.trim(),
            lastName: form.lastName.trim(),
            address: form.address.trim(),
            apartment: form.apartment.trim(),
            city: form.city.trim(),
            state: form.state,
            postalCode: form.postalCode.trim(),
          }
        : {
            sameAsShipping: false,
            country: form.billing.country,
            firstName: form.billing.firstName.trim(),
            lastName: form.billing.lastName.trim(),
            address: form.billing.address.trim(),
            apartment: form.billing.apartment.trim(),
            city: form.billing.city.trim(),
            state: form.billing.state,
            postalCode: form.billing.postalCode.trim(),
          },
      gift: form.sendAsGift
        ? {
            recipientName: form.giftRecipientName.trim(),
            message: form.giftMessage.trim(),
          }
        : undefined,
    };

    const newInvoiceId = generateInvoiceId();
    setInvoiceId(newInvoiceId);
    setIsSubmitting(true);
    setStatusMessage('Starting secure payment…');

    try {
      if (paymentMethod === 'crypto') {
        const res = await paymentHooks.crypto(payload, selectedCoin.id);
        const activeInvoiceId = res?.invoiceId ?? newInvoiceId;
        const amt =
          res?.crypto?.payAmount ?? formatCoinAmount(orderTotalNgn, selectedCoin);
        setInvoiceId(activeInvoiceId);
        setInvoiceAddress(res?.crypto?.payAddress ?? selectedCoin.demoAddress);
        setInvoiceCryptoAmt(amt);
        setPartialInfo(null);
        setConfirmStep(0);
        setConfirmCount(0);
        setRemainingSeconds(INVOICE_SECONDS);
        setView('crypto');
        setStatusMessage('');
        window.scrollTo({ top: 0, behavior: 'smooth' });

        clearTimers();
        countdownRef.current = window.setInterval(() => {
          setRemainingSeconds((prev) => {
            if (prev <= 1) {
              triggerFailure(
                'Payment expired',
                'The time to send payment ran out. If you’ve already sent funds, contact support with your wallet address and transaction ID.'
              );
              return 0;
            }
            return prev - 1;
          });
        }, 1000);
      } else {
        const res = await paymentHooks[paymentMethod](payload);
        const activeInvoiceId = res?.invoiceId ?? newInvoiceId;
        setInvoiceId(activeInvoiceId);
        setStatusMessage('');
        if (res?.redirectUrl) {
          window.location.assign(res.redirectUrl);
          return;
        }
        setView('proc');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        if (DEMO_MODE) {
          const viaLabel: Record<Exclude<PaymentMethodId, 'crypto'>, string> = {
            card: 'Card or bank (Flutterwave)',
            gpay: 'Google Pay',
            depay: 'Crypto wallet (DePay)',
          };
          const t = window.setTimeout(() => {
            completeOrder(viaLabel[paymentMethod], activeInvoiceId);
          }, 2000);
          timersRef.current.push(t);
        }
      }
    } catch {
      showNotice('Payment couldn’t start. Try again or choose another method.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCheckCryptoStatus = async () => {
    if (DEMO_MODE || !invoiceId) return;
    try {
      const status = await checkSupabaseInvoiceStatus(invoiceId);
      if (status.status === 'confirming') {
        setConfirmStep(1);
        setConfirmCount(status.confirmations ?? 1);
      } else if (status.status === 'partially_paid' && status.receivedAmount && status.remainingAmount) {
        setPartialInfo({
          received: status.receivedAmount,
          remaining: status.remainingAmount,
        });
      } else if (status.status === 'paid') {
        setConfirmStep(3);
        const amtDue = partialInfo ? partialInfo.remaining : invoiceCryptoAmt;
        completeOrder(
          `${amtDue} ${selectedCoin.symbol} (${selectedCoin.networkLabel})`,
          invoiceId
        );
      } else if (status.status === 'expired' || status.status === 'failed') {
        triggerFailure(
          'Payment expired',
          'The time to send payment ran out. If you’ve already sent funds, contact support with your wallet address and transaction ID.'
        );
      }
    } catch {
      showNotice('Could not refresh invoice status. Please try again.');
    }
  };

  const handleSimulatePaid = () => {
    clearTimers();
    setConfirmStep(1);
    setConfirmCount(1);

    const t1 = window.setTimeout(() => setConfirmCount(2), 850);
    const t2 = window.setTimeout(() => setConfirmCount(3), 1700);
    const t3 = window.setTimeout(() => setConfirmStep(2), 2400);
    const t4 = window.setTimeout(() => {
      setConfirmStep(3);
      const amtDue = partialInfo ? partialInfo.remaining : invoiceCryptoAmt;
      completeOrder(
        `${amtDue} ${selectedCoin.symbol} (${selectedCoin.networkLabel})`,
        invoiceId
      );
    }, 3000);

    timersRef.current.push(t1, t2, t3, t4);
  };

  const handleSimulateUnderpaid = () => {
    const num = Number(invoiceCryptoAmt);
    const received = (num * 0.6).toFixed(selectedCoin.decimals);
    const remaining = (num - Number(received)).toFixed(selectedCoin.decimals);
    setPartialInfo({ received, remaining });
  };

  const handleReset = () => {
    clearTimers();
    setView('checkout');
    setCompletedOrder(null);
    setPartialInfo(null);
    setConfirmStep(0);
    setConfirmCount(0);
    setCartItems(INITIAL_CART_ITEMS);
    setAppliedPromo(null);
    setStatusMessage('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const mobileCtaLabel =
    cartItems.length === 0
      ? 'Cart empty'
      : paymentMethod === 'card'
        ? `Pay ${formatMoney(orderTotalNgn, currency)}`
        : paymentMethod === 'crypto'
          ? 'Continue'
          : paymentMethod === 'gpay'
            ? 'Google Pay'
            : 'Connect wallet';

  return (
    <div className="min-h-screen bg-[#fafbf8] text-[var(--color-ink)]">
      <div
        className={`mx-auto max-w-[1120px] px-4 pt-5 sm:px-5 ${
          view === 'checkout' ? 'pb-28 lg:pb-12' : 'pb-12'
        }`}
      >
        {/* Clean single-row checkout header with visual stepper */}
        <header className="no-print mb-5 flex items-center justify-between gap-4 border-b border-[var(--color-hairline)] pb-4">
          <div className="flex shrink-0 items-center">
            <PlexyBrandMark className="h-auto w-[108px]" />
          </div>

          <nav
            className="hidden items-center gap-2 md:flex"
            aria-label="Checkout progress"
          >
            {(['Shipping', 'Payment', 'Confirmation'] as const).map((label, idx) => {
              const stepIndex =
                view === 'checkout'
                  ? 0
                  : view === 'crypto' || view === 'proc' || view === 'failed'
                    ? 1
                    : 2;
              const isDone = idx < stepIndex;
              const isActive = idx === stepIndex;
              return (
                <div key={label} className="flex items-center gap-2">
                  {idx > 0 && (
                    <span
                      className={`h-[1.5px] w-6 rounded-full transition-colors ${
                        idx <= stepIndex ? 'bg-[#0a211f]' : 'bg-[var(--color-line)]'
                      }`}
                      aria-hidden="true"
                    />
                  )}
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`grid h-5 w-5 place-items-center rounded-full border text-[11px] font-bold transition-colors ${
                        isDone
                          ? 'border-[#0a211f] bg-[#0a211f] text-[#d8ff85]'
                          : isActive
                            ? 'border-[#0a211f] bg-[#d8ff85] text-[#0a211f]'
                            : 'border-[#c4cabd] bg-white text-[var(--color-faint)]'
                      }`}
                    >
                      {isDone ? (
                        <HugeiconsIcon
                          icon={Tick02Icon}
                          size={12}
                          strokeWidth={3}
                          aria-hidden="true"
                        />
                      ) : (
                        idx + 1
                      )}
                    </span>
                    <span
                      className={`text-[12.5px] whitespace-nowrap ${
                        isActive
                          ? 'font-semibold text-[var(--color-ink)]'
                          : isDone
                            ? 'font-medium text-[var(--color-sub)]'
                            : 'text-[var(--color-faint)]'
                      }`}
                    >
                      {label}
                    </span>
                  </div>
                </div>
              );
            })}
          </nav>

          <div className="flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[13px] font-medium text-[var(--color-sub)]">
            <HugeiconsIcon
              icon={SecurityLockIcon}
              size={14}
              strokeWidth={1.85}
              className="text-[var(--color-accent)]"
              aria-hidden="true"
            />
            <span>Secure checkout</span>
          </div>
        </header>

        {/* Main checkout 2-column layout */}
        {view === 'checkout' && (
          <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-7">
            <CheckoutForm
              form={form}
              errors={errors}
              currency={currency}
              shippingMethods={availableShipping}
              shippingMethodId={shippingMethodId}
              paymentMethod={paymentMethod}
              selectedCoinId={selectedCoinId}
              orderTotalNgn={orderTotalNgn}
              onFieldChange={handleFieldChange}
              onBillingFieldChange={handleBillingFieldChange}
              onShippingChange={(id) => {
                setShippingMethodId(id);
                setStatusMessage('');
              }}
              onPaymentMethodChange={(m) => {
                setPaymentMethod(m);
                setStatusMessage('');
              }}
              onCoinChange={(coinId) => {
                setSelectedCoinId(coinId);
                setStatusMessage('');
              }}
            />

            <OrderSummary
              items={cartItems}
              currency={currency}
              upsellItem={
                isSampleCart && !cartItems.some((item) => item.id === UPSELL_ITEM.id)
                  ? UPSELL_ITEM
                  : null
              }
              subtotalNgn={subtotalNgn}
              discountNgn={discountNgn}
              appliedPromo={appliedPromo}
              taxNgn={taxNgn}
              shippingCostNgn={shippingCostNgn}
              orderTotalNgn={orderTotalNgn}
              paymentMethod={paymentMethod}
              statusMessage={statusMessage}
              isSubmitting={isSubmitting}
              onItemQuantityChange={(id, nextQty) => {
                setCartItems((prev) =>
                  prev.map((item) =>
                    item.id === id ? { ...item, quantity: nextQty } : item
                  )
                );
                setStatusMessage('');
              }}
              onRemoveItem={(id) => {
                setCartItems((prev) => prev.filter((item) => item.id !== id));
                setStatusMessage('');
              }}
              onAddUpsellItem={(item) => {
                setCartItems((prev) =>
                  prev.some((existing) => existing.id === item.id)
                    ? prev
                    : [...prev, { ...item }]
                );
                showNotice(`${item.name} added to your order.`);
              }}
              onRestoreCart={() => {
                setCartItems(INITIAL_CART_ITEMS);
                setStatusMessage('');
              }}
              onApplyPromo={handleApplyPromo}
              onRemovePromo={() => {
                setAppliedPromo(null);
                showNotice('Discount code removed.');
              }}
              onOpenPolicy={setActivePolicy}
              onSubmit={handleSubmit}
            />
          </div>
        )}

        {/* Crypto invoice view */}
        {view === 'crypto' && (
          <CryptoInvoiceView
            coin={selectedCoin}
            currency={currency}
            invoiceId={invoiceId}
            payAddress={invoiceAddress || selectedCoin.demoAddress}
            items={cartItems}
            orderAmountNgn={orderTotalNgn}
            initialCryptoAmount={invoiceCryptoAmt}
            email={form.email.trim()}
            shippingLabel={selectedShipping.label}
            shippingAddressLine={addressLine}
            confirmStep={confirmStep}
            confirmCount={confirmCount}
            remainingSeconds={remainingSeconds}
            totalSeconds={INVOICE_SECONDS}
            partialInfo={partialInfo}
            onCheckStatus={handleCheckCryptoStatus}
            onBack={() => {
              clearTimers();
              setView('checkout');
            }}
            onSimulatePaid={handleSimulatePaid}
            onSimulateUnderpaid={handleSimulateUnderpaid}
            onSimulateExpire={() =>
              triggerFailure(
                'Payment expired',
                'The time to send payment ran out. If you’ve already sent funds, contact support with your wallet address and transaction ID.'
              )
            }
          />
        )}

        {/* Processing view */}
        {view === 'proc' && <ProcessingView />}

        {/* Order confirmation receipt */}
        {view === 'success' && completedOrder && (
          <SuccessView order={completedOrder} onReset={handleReset} />
        )}

        {/* Failed / expired view */}
        {view === 'failed' && (
          <FailedView
            title={failureInfo.title}
            message={failureInfo.message}
            onRetry={() => {
              setView('checkout');
              setTimeout(() => handleSubmit(), 0);
            }}
            onChooseOther={() => setView('checkout')}
          />
        )}
      </div>

      {/* Policy modal dialog */}
      <PolicyModal policy={activePolicy} onClose={() => setActivePolicy(null)} />

      {/* Mobile toast message */}
      {view === 'checkout' && statusMessage && (
        <div
          role="status"
          aria-live="polite"
          className="no-print fixed bottom-[82px] left-4 right-4 z-40 rounded-[8px] bg-[#0a211f] px-3.5 py-2.5 text-[13.5px] text-white shadow-lg lg:hidden"
        >
          {statusMessage}
        </div>
      )}

      {/* Mobile sticky bottom checkout bar */}
      {view === 'checkout' && (
        <div className="no-print fixed bottom-0 left-0 right-0 z-30 flex items-center gap-3.5 border-t border-[var(--color-hairline)] bg-white/95 px-4 py-3 backdrop-blur-md lg:hidden">
          <div className="shrink-0">
            <span className="block text-[11.5px] leading-tight text-[var(--color-faint)]">
              Total ({currency})
            </span>
            <span className="text-[16px] font-semibold text-[var(--color-ink)] tabular-nums">
              {formatMoney(orderTotalNgn, currency)}
            </span>
          </div>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={isSubmitting || cartItems.length === 0}
            className={`flex h-[44px] flex-1 items-center justify-center whitespace-nowrap px-4 text-[14.5px] ${
              paymentMethod === 'gpay' ? 'btn-gpay' : 'btn-primary'
            }`}
          >
            {isSubmitting ? 'Starting…' : mobileCtaLabel}
          </button>
        </div>
      )}
    </div>
  );
}
