import { useState } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  ArrowDown01Icon,
  CreditCardIcon,
  GiftIcon,
  Tick02Icon,
  Wallet01Icon,
} from '@hugeicons/core-free-icons';
import {
  BillingAddress,
  CheckoutFormState,
  CountryName,
  CurrencyCode,
  DIAL_CODE_BY_COUNTRY,
  PRIMARY_CRYPTO_OPTIONS,
  PaymentMethodId,
  REGIONS_BY_COUNTRY,
  STABLECOIN_GROUPS,
  ShippingMethod,
  ValidationErrors,
  findCryptoOption,
  formatArrivalRange,
  formatCoinAmount,
  formatMoney,
} from '../data/checkoutData';
import {
  AmexMark,
  CryptoIcon,
  GooglePayIcon,
  MastercardMark,
  VisaMark,
} from './Icons';
import { CountryPicker, DialCodePicker } from './FlagPicker';

interface CheckoutFormProps {
  form: CheckoutFormState;
  errors: ValidationErrors;
  currency: CurrencyCode;
  shippingMethods: ShippingMethod[];
  shippingMethodId: ShippingMethod['id'];
  paymentMethod: PaymentMethodId;
  selectedCoinId: string;
  orderTotalNgn: number;
  onFieldChange: <K extends keyof CheckoutFormState>(
    field: K,
    value: CheckoutFormState[K]
  ) => void;
  onBillingFieldChange: <K extends keyof BillingAddress>(
    field: K,
    value: BillingAddress[K]
  ) => void;
  onShippingChange: (id: ShippingMethod['id']) => void;
  onPaymentMethodChange: (method: PaymentMethodId) => void;
  onCoinChange: (coinId: string) => void;
}

function RadioTick({ checked }: { checked: boolean }) {
  return (
    <span
      className={`ml-auto grid h-5 w-5 shrink-0 place-items-center rounded-full border transition-colors ${
        checked
          ? 'border-[#0a211f] bg-[#0a211f]'
          : 'border-[#c4cabd] bg-white'
      }`}
      aria-hidden="true"
    >
      <HugeiconsIcon
        icon={Tick02Icon}
        size={12}
        strokeWidth={2.75}
        className={`text-[#d8ff85] transition-opacity ${
          checked ? 'opacity-100' : 'opacity-0'
        }`}
        aria-hidden="true"
      />
    </span>
  );
}

export function CheckoutForm({
  form,
  errors,
  currency,
  shippingMethods,
  shippingMethodId,
  paymentMethod,
  selectedCoinId,
  orderTotalNgn,
  onFieldChange,
  onBillingFieldChange,
  onShippingChange,
  onPaymentMethodChange,
  onCoinChange,
}: CheckoutFormProps) {
  const [expandedStable, setExpandedStable] = useState<'USDT' | 'USDC' | null>('USDT');

  const regionConfig = REGIONS_BY_COUNTRY[form.country];
  const billingRegionConfig = REGIONS_BY_COUNTRY[form.billing.country];
  const selectedCrypto = findCryptoOption(selectedCoinId);

  const handleCountryChange = (nextCountry: CountryName) => {
    onFieldChange('country', nextCountry);
    const nextRegions = REGIONS_BY_COUNTRY[nextCountry]?.options ?? [];
    onFieldChange('state', nextRegions[0] ?? '');
    onFieldChange('phoneCountryCode', DIAL_CODE_BY_COUNTRY[nextCountry] ?? '+234');
  };

  const handleBillingCountryChange = (nextCountry: CountryName) => {
    onBillingFieldChange('country', nextCountry);
    const nextRegions = REGIONS_BY_COUNTRY[nextCountry]?.options ?? [];
    onBillingFieldChange('state', nextRegions[0] ?? '');
  };

  return (
    <main className="panel min-w-0 px-5 sm:px-7">
      {/* 1. Contact */}
      <section className="border-b border-[var(--color-hairline)] py-6">
        <h2 className="text-[16.5px] font-semibold tracking-[-0.015em] text-[var(--color-ink)]">
          Contact
        </h2>
        <p className="mb-4 mt-1 text-[13.5px] text-[var(--color-sub)]">
          We’ll send your receipt and delivery updates here.
        </p>

        <div className="grid gap-3">
          <div>
            <label
              htmlFor="em"
              className="mb-1.5 block text-[12.5px] font-medium text-[var(--color-sub)]"
            >
              Email
            </label>
            <input
              id="em"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={form.email}
              onChange={(e) => onFieldChange('email', e.target.value)}
              aria-invalid={!!errors.email}
              className={`field-control ${errors.email ? 'field-control-error' : ''}`}
            />
            {errors.email && (
              <p className="mt-1 text-[12.5px] text-[var(--color-error)]">{errors.email}</p>
            )}
          </div>

          <div>
            <label
              htmlFor="ph"
              className="mb-1.5 block text-[12.5px] font-medium text-[var(--color-sub)]"
            >
              Phone
            </label>
            <div className="flex gap-2">
              <DialCodePicker
                value={form.phoneCountryCode}
                preferredCountry={form.country}
                onChange={(code) => onFieldChange('phoneCountryCode', code)}
              />
              <input
                id="ph"
                type="tel"
                autoComplete="tel-national"
                placeholder="800 000 0000"
                value={form.phone}
                onChange={(e) => onFieldChange('phone', e.target.value)}
                aria-invalid={!!errors.phone}
                className={`field-control flex-1 tabular-nums ${
                  errors.phone ? 'field-control-error' : ''
                }`}
              />
            </div>
            {errors.phone && (
              <p className="mt-1 text-[12.5px] text-[var(--color-error)]">{errors.phone}</p>
            )}
          </div>
        </div>

        <label className="mt-4 inline-flex cursor-pointer items-center gap-2.5 text-[13.5px] text-[var(--color-sub)]">
          <input
            type="checkbox"
            checked={form.newsletter}
            onChange={(e) => onFieldChange('newsletter', e.target.checked)}
            className="h-4 w-4 accent-[#0a211f]"
          />
          Email me about news and offers
        </label>
      </section>

      {/* 2. Delivery */}
      <section className="border-b border-[var(--color-hairline)] py-6">
        <h2 className="text-[16.5px] font-semibold tracking-[-0.015em] text-[var(--color-ink)]">
          Delivery
        </h2>
        <p className="mb-4 mt-1 text-[13.5px] text-[var(--color-sub)]">
          Where should we send your order?
        </p>

        <div className="grid gap-3">
          <div>
            <label
              htmlFor="country"
              className="mb-1.5 block text-[12.5px] font-medium text-[var(--color-sub)]"
            >
              Country / Region
            </label>
            <CountryPicker
              id="country"
              value={form.country}
              onChange={handleCountryChange}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="min-w-0">
              <label
                htmlFor="fn"
                className="mb-1.5 block text-[12.5px] font-medium text-[var(--color-sub)]"
              >
                First name
              </label>
              <input
                id="fn"
                autoComplete="given-name"
                value={form.firstName}
                onChange={(e) => onFieldChange('firstName', e.target.value)}
                aria-invalid={!!errors.firstName}
                className={`field-control ${errors.firstName ? 'field-control-error' : ''}`}
              />
              {errors.firstName && (
                <p className="mt-1 text-[12.5px] text-[var(--color-error)]">
                  {errors.firstName}
                </p>
              )}
            </div>
            <div className="min-w-0">
              <label
                htmlFor="ln"
                className="mb-1.5 block text-[12.5px] font-medium text-[var(--color-sub)]"
              >
                Last name
              </label>
              <input
                id="ln"
                autoComplete="family-name"
                value={form.lastName}
                onChange={(e) => onFieldChange('lastName', e.target.value)}
                aria-invalid={!!errors.lastName}
                className={`field-control ${errors.lastName ? 'field-control-error' : ''}`}
              />
              {errors.lastName && (
                <p className="mt-1 text-[12.5px] text-[var(--color-error)]">
                  {errors.lastName}
                </p>
              )}
            </div>
          </div>

          <div>
            <label
              htmlFor="addr"
              className="mb-1.5 block text-[12.5px] font-medium text-[var(--color-sub)]"
            >
              Address
            </label>
            <input
              id="addr"
              autoComplete="street-address"
              value={form.address}
              onChange={(e) => onFieldChange('address', e.target.value)}
              aria-invalid={!!errors.address}
              className={`field-control ${errors.address ? 'field-control-error' : ''}`}
            />
            {errors.address && (
              <p className="mt-1 text-[12.5px] text-[var(--color-error)]">{errors.address}</p>
            )}
          </div>

          <div>
            <label
              htmlFor="apt"
              className="mb-1.5 block text-[12.5px] font-medium text-[var(--color-sub)]"
            >
              Apartment, suite, etc.{' '}
              <span className="font-normal text-[var(--color-faint)]">(optional)</span>
            </label>
            <input
              id="apt"
              value={form.apartment}
              onChange={(e) => onFieldChange('apartment', e.target.value)}
              className="field-control"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0">
              <label
                htmlFor="city"
                className="mb-1.5 block text-[12.5px] font-medium text-[var(--color-sub)]"
              >
                City
              </label>
              <input
                id="city"
                autoComplete="address-level2"
                value={form.city}
                onChange={(e) => onFieldChange('city', e.target.value)}
                aria-invalid={!!errors.city}
                className={`field-control ${errors.city ? 'field-control-error' : ''}`}
              />
              {errors.city && (
                <p className="mt-1 text-[12.5px] text-[var(--color-error)]">{errors.city}</p>
              )}
            </div>

            <div className="relative min-w-0">
              <label
                htmlFor="state"
                className="mb-1.5 block text-[12.5px] font-medium text-[var(--color-sub)]"
              >
                {regionConfig.label}
              </label>
              {regionConfig.options.length > 0 ? (
                <>
                  <select
                    id="state"
                    value={form.state}
                    onChange={(e) => onFieldChange('state', e.target.value)}
                    className="field-control pr-9"
                  >
                    {regionConfig.options.map((region) => (
                      <option key={region} value={region}>
                        {region}
                      </option>
                    ))}
                  </select>
                  <HugeiconsIcon
                    icon={ArrowDown01Icon}
                    size={16}
                    strokeWidth={1.85}
                    className="pointer-events-none absolute bottom-3.5 right-3 text-[var(--color-sub)]"
                    aria-hidden="true"
                  />
                </>
              ) : (
                <input
                  id="state"
                  value={form.state}
                  onChange={(e) => onFieldChange('state', e.target.value)}
                  placeholder={`Enter ${regionConfig.label.toLowerCase()}`}
                  className="field-control"
                />
              )}
            </div>
          </div>

          <div className="max-w-[200px]">
            <label
              htmlFor="zip"
              className="mb-1.5 block text-[12.5px] font-medium text-[var(--color-sub)]"
            >
              Postal code{' '}
              <span className="font-normal text-[var(--color-faint)]">(optional)</span>
            </label>
            <input
              id="zip"
              inputMode="numeric"
              value={form.postalCode}
              onChange={(e) => onFieldChange('postalCode', e.target.value)}
              className="field-control tabular-nums"
            />
          </div>

          <div>
            <label
              htmlFor="notes"
              className="mb-1.5 block text-[12.5px] font-medium text-[var(--color-sub)]"
            >
              Delivery instructions{' '}
              <span className="font-normal text-[var(--color-faint)]">(optional)</span>
            </label>
            <input
              id="notes"
              maxLength={160}
              placeholder="Gate code, leave with security, call on arrival…"
              value={form.deliveryInstructions}
              onChange={(e) => onFieldChange('deliveryInstructions', e.target.value)}
              className="field-control"
            />
          </div>
        </div>

        {/* Plexy-inspired Send as gift toggle */}
        <div className="mt-4 rounded-[10px] border border-[var(--color-line)] bg-[var(--color-surface-muted)]">
          <div className="flex items-center justify-between px-3.5 py-3">
            <div className="flex items-center gap-2.5 text-[13.5px] font-medium text-[var(--color-ink)]">
              <HugeiconsIcon
                icon={GiftIcon}
                size={16}
                strokeWidth={1.85}
                className="text-[var(--color-accent)]"
                aria-hidden="true"
              />
              <span>Send as a gift</span>
              <span className="hidden text-[12px] font-normal text-[var(--color-faint)] sm:inline">
                · Includes printed note
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={form.sendAsGift}
              aria-label="Send as a gift"
              onClick={() => onFieldChange('sendAsGift', !form.sendAsGift)}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors duration-150 ${
                form.sendAsGift ? 'bg-[#0a211f]' : 'bg-[#cdd4c5]'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full shadow-sm transition-transform duration-150 ${
                  form.sendAsGift
                    ? 'translate-x-6 bg-[#d8ff85]'
                    : 'translate-x-1 bg-white'
                }`}
              />
            </button>
          </div>

          <div
            className="accordion-panel"
            data-open={form.sendAsGift}
            aria-hidden={!form.sendAsGift}
            inert={!form.sendAsGift}
          >
            <div className="accordion-inner">
              <div className="space-y-3 border-t border-[var(--color-hairline)] px-3.5 pb-3.5 pt-3">
                <div>
                  <label
                    htmlFor="gift-name"
                    className="mb-1 block text-[12.5px] font-medium text-[var(--color-sub)]"
                  >
                    Recipient name{' '}
                    <span className="font-normal text-[var(--color-faint)]">(optional)</span>
                  </label>
                  <input
                    id="gift-name"
                    value={form.giftRecipientName}
                    onChange={(e) => onFieldChange('giftRecipientName', e.target.value)}
                    placeholder="Their name"
                    tabIndex={form.sendAsGift ? 0 : -1}
                    className="field-control !h-[40px]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="gift-msg"
                    className="mb-1 block text-[12.5px] font-medium text-[var(--color-sub)]"
                  >
                    Gift note{' '}
                    <span className="font-normal text-[var(--color-faint)]">(optional)</span>
                  </label>
                  <textarea
                    id="gift-msg"
                    rows={2}
                    maxLength={250}
                    value={form.giftMessage}
                    onChange={(e) => onFieldChange('giftMessage', e.target.value)}
                    placeholder="Write a short message for the packing slip…"
                    tabIndex={form.sendAsGift ? 0 : -1}
                    className="w-full resize-none rounded-[8px] border border-[#d4d9cd] bg-white px-3 py-2 text-[14px] text-[var(--color-ink)] outline-none transition-colors focus:border-[#0a211f] focus:shadow-[0_0_0_3px_rgba(216,255,133,0.55)]"
                  />
                  <div className="mt-0.5 text-right text-[11.5px] text-[var(--color-faint)] tabular-nums">
                    {form.giftMessage.length}/250
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 3. Shipping method */}
      <section className="border-b border-[var(--color-hairline)] py-6">
        <div className="mb-3.5 flex items-baseline justify-between gap-2">
          <h2 className="text-[16.5px] font-semibold tracking-[-0.015em] text-[var(--color-ink)]">
            Shipping method
          </h2>
          <span className="text-[12.5px] text-[var(--color-faint)]">
            Rates for {form.country}
          </span>
        </div>

        <div className="grid gap-2.5">
          {shippingMethods.map((method) => {
            const checked = shippingMethodId === method.id;
            return (
              <label
                key={method.id}
                className={`relative flex cursor-pointer items-center gap-3.5 rounded-[10px] border px-4 py-3.5 transition-all duration-150 ${
                  checked
                    ? 'border-[#0a211f] bg-[var(--color-accent-soft)] shadow-[0_0_0_2px_rgba(216,255,133,0.55)]'
                    : 'border-[var(--color-line)] bg-white hover:bg-[var(--color-surface-muted)]'
                }`}
              >
                <input
                  type="radio"
                  name="shipping"
                  value={method.id}
                  checked={checked}
                  onChange={() => onShippingChange(method.id)}
                  className="sr-only"
                />
                <div className="min-w-0">
                  <span className="block text-[14.5px] font-semibold text-[var(--color-ink)]">
                    {method.label}
                  </span>
                  <span className="block text-[12.5px] text-[var(--color-faint)]">
                    Arrives {formatArrivalRange(method.minBusinessDays, method.maxBusinessDays)} · {method.estimate}
                  </span>
                </div>
                <span className="ml-auto shrink-0 text-[14px] font-semibold text-[var(--color-ink)] tabular-nums">
                  {method.costNgn === 0 ? 'Free' : formatMoney(method.costNgn, currency)}
                </span>
                <span className="ml-2 shrink-0">
                  <RadioTick checked={checked} />
                </span>
              </label>
            );
          })}
        </div>
      </section>

      {/* 4. Payment */}
      <section className="py-6">
        <h2 className="text-[16.5px] font-semibold tracking-[-0.015em] text-[var(--color-ink)]">
          Payment
        </h2>
        <p className="mb-4 mt-1 text-[13.5px] text-[var(--color-sub)]">
          Pay with a card, bank, crypto or wallet. All transactions are encrypted.
        </p>

        <div className="grid gap-2.5">
          {/* Card or bank */}
          <div>
            <label
              className={`relative flex cursor-pointer items-center gap-3.5 rounded-[10px] border px-4 py-3.5 transition-all duration-150 ${
                paymentMethod === 'card'
                  ? 'border-[#0a211f] bg-[var(--color-accent-soft)] shadow-[0_0_0_2px_rgba(216,255,133,0.55)]'
                  : 'border-[var(--color-line)] bg-white hover:bg-[var(--color-surface-muted)]'
              }`}
            >
              <input
                type="radio"
                name="payment"
                value="card"
                checked={paymentMethod === 'card'}
                onChange={() => onPaymentMethodChange('card')}
                className="sr-only"
              />
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[8px] border border-[var(--color-hairline)] bg-white">
                <HugeiconsIcon
                  icon={CreditCardIcon}
                  size={19}
                  strokeWidth={1.75}
                  className="text-[var(--color-ink)]"
                  aria-hidden="true"
                />
              </span>
              <div className="min-w-0">
                <span className="block text-[14.5px] font-semibold text-[var(--color-ink)]">
                  Card or bank
                </span>
                <span className="block text-[12.5px] text-[var(--color-faint)]">
                  Cards, bank transfer, USSD
                </span>
              </div>
              <div className="ml-auto hidden items-center gap-1.5 sm:flex" aria-hidden="true">
                <VisaMark />
                <MastercardMark />
                <AmexMark />
              </div>
              <span className="ml-auto sm:ml-2.5">
                <RadioTick checked={paymentMethod === 'card'} />
              </span>
            </label>
            <div className="accordion-panel" data-open={paymentMethod === 'card'}>
              <div className="accordion-inner">
                <div className="mx-1 mt-1.5 rounded-[8px] border border-dashed border-[rgba(11,18,16,0.14)] bg-[var(--color-surface-muted)] px-4 py-3 text-[13.5px] text-[var(--color-sub)]">
                  <div className="mb-2 flex items-center gap-1.5 sm:hidden">
                    <VisaMark className="h-6 w-auto" />
                    <MastercardMark className="h-6 w-auto" />
                    <AmexMark className="h-6 w-auto" />
                  </div>
                  Flutterwave opens a secure window to finish the payment. Your card details stay
                  with Flutterwave and never touch this page.
                </div>
              </div>
            </div>
          </div>

          {/* Crypto — Plexy multi-network flow */}
          <div>
            <label
              className={`relative flex cursor-pointer items-center gap-3.5 rounded-[10px] border px-4 py-3.5 transition-all duration-150 ${
                paymentMethod === 'crypto'
                  ? 'border-[#0a211f] bg-[var(--color-accent-soft)] shadow-[0_0_0_2px_rgba(216,255,133,0.55)]'
                  : 'border-[var(--color-line)] bg-white hover:bg-[var(--color-surface-muted)]'
              }`}
            >
              <input
                type="radio"
                name="payment"
                value="crypto"
                checked={paymentMethod === 'crypto'}
                onChange={() => onPaymentMethodChange('crypto')}
                className="sr-only"
              />
              <span className="grid h-10 w-10 shrink-0 place-items-center">
                <CryptoIcon symbol="BTC" className="h-9 w-9" />
              </span>
              <div className="min-w-0">
                <span className="block text-[14.5px] font-semibold text-[var(--color-ink)]">
                  Crypto
                </span>
                <span className="block text-[12.5px] text-[var(--color-faint)]">
                  USDT, USDC, Bitcoin, Ethereum, Solana
                </span>
              </div>
              <div className="ml-auto hidden items-center gap-1 sm:flex" aria-hidden="true">
                <CryptoIcon symbol="USDT" className="h-5 w-5" />
                <CryptoIcon symbol="USDC" className="h-5 w-5" />
                <CryptoIcon symbol="ETH" className="h-5 w-5" />
                <CryptoIcon symbol="SOL" className="h-5 w-5" />
              </div>
              <span className="ml-auto sm:ml-2.5">
                <RadioTick checked={paymentMethod === 'crypto'} />
              </span>
            </label>

            <div
              className="accordion-panel"
              data-open={paymentMethod === 'crypto'}
              aria-hidden={paymentMethod !== 'crypto'}
              inert={paymentMethod !== 'crypto'}
            >
              <div className="accordion-inner">
                <div className="mx-1 mt-1.5 rounded-[8px] border border-dashed border-[rgba(11,18,16,0.14)] bg-[var(--color-surface-muted)] p-3.5 text-[13.5px] text-[var(--color-sub)]">
                <p className="mb-3">
                  Choose a coin and network. You’ll get a wallet address and exact amount to
                  send.
                </p>

                {/* Stablecoin network accordions (from Plexy) */}
                <div className="mb-2.5 grid gap-2">
                  {STABLECOIN_GROUPS.map((group) => {
                    const isGroupSelected = group.networks.some(
                      (n) => n.id === selectedCoinId
                    );
                    const isOpen = expandedStable === group.symbol;
                    const activeNetwork =
                      group.networks.find((n) => n.id === selectedCoinId) ??
                      group.networks[0];

                    return (
                      <div
                        key={group.symbol}
                        className={`overflow-hidden rounded-[8px] border bg-white transition-colors ${
                          isGroupSelected
                            ? 'border-[#0a211f] shadow-[0_0_0_2px_rgba(216,255,133,0.5)]'
                            : 'border-[var(--color-line)]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setExpandedStable(isOpen ? null : group.symbol);
                            if (!isGroupSelected) {
                              onCoinChange(activeNetwork.id);
                            }
                          }}
                          aria-expanded={isOpen}
                          className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left hover:bg-[var(--color-surface-muted)]"
                        >
                          <CryptoIcon symbol={group.symbol} className="h-6 w-6" />
                          <span className="text-[14px] font-semibold text-[var(--color-ink)]">
                            {group.name}
                          </span>
                          <span className="text-[12px] text-[var(--color-faint)]">
                            {isGroupSelected
                              ? activeNetwork.networkLabel
                              : `${group.networks.length} networks`}
                          </span>
                          <HugeiconsIcon
                            icon={ArrowDown01Icon}
                            size={16}
                            strokeWidth={1.85}
                            className={`ml-auto text-[var(--color-sub)] transition-transform duration-150 ${
                              isOpen ? 'rotate-180' : ''
                            }`}
                            aria-hidden="true"
                          />
                        </button>

                        {isOpen && (
                          <div className="grid grid-cols-2 gap-1.5 border-t border-[var(--color-hairline)] bg-[var(--color-surface-muted)] p-2 sm:grid-cols-3">
                            {group.networks.map((net) => {
                              const active = selectedCoinId === net.id;
                              return (
                                <button
                                  key={net.id}
                                  type="button"
                                  onClick={() => onCoinChange(net.id)}
                                  className={`flex items-center gap-2 rounded-[6px] border px-2.5 py-2 text-left text-[12.5px] transition-colors ${
                                    active
                                      ? 'border-[#0a211f] bg-white font-semibold text-[var(--color-ink)] shadow-[0_0_0_1px_rgba(10,33,31,0.15)]'
                                      : 'border-[var(--color-line)] bg-white/80 text-[var(--color-sub)] hover:bg-white hover:text-[var(--color-ink)]'
                                  }`}
                                >
                                  <span
                                    className={`h-2 w-2 shrink-0 rounded-full ${
                                      active ? 'bg-[#0a211f]' : 'bg-[#cbd3c1]'
                                    }`}
                                    aria-hidden="true"
                                  />
                                  <span className="truncate">{net.networkShort ?? net.networkLabel}</span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Primary coins grid */}
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {PRIMARY_CRYPTO_OPTIONS.map((coin) => {
                    const active = selectedCoinId === coin.id;
                    return (
                      <button
                        key={coin.id}
                        type="button"
                        onClick={() => onCoinChange(coin.id)}
                        className={`flex items-center gap-2.5 rounded-[8px] border px-2.5 py-2 text-left transition-all ${
                          active
                            ? 'border-[#0a211f] bg-white shadow-[0_0_0_2px_rgba(216,255,133,0.5)]'
                            : 'border-[var(--color-line)] bg-white/85 hover:bg-white'
                        }`}
                      >
                        <CryptoIcon symbol={coin.symbol} className="h-6 w-6" />
                        <span className="min-w-0 leading-tight">
                          <span className="block text-[13.5px] font-semibold text-[var(--color-ink)]">
                            {coin.symbol}
                          </span>
                          <span className="block truncate text-[11.5px] text-[var(--color-faint)]">
                            {coin.networkShort ?? coin.name}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="mt-3 flex items-baseline justify-between border-t border-dashed border-[rgba(11,18,16,0.16)] pt-3 text-[var(--color-ink)]">
                  <span className="text-[13.5px]">You’ll send about</span>
                  <span className="font-semibold tabular-nums">
                    {formatCoinAmount(orderTotalNgn, selectedCrypto)} {selectedCrypto.symbol}
                    <span className="ml-1.5 text-[12px] font-normal text-[var(--color-faint)]">
                      on {selectedCrypto.networkShort ?? selectedCrypto.networkLabel}
                    </span>
                  </span>
                </div>
                <p className="mt-1 text-[12px] text-[var(--color-faint)]">
                  Estimate. The exact amount is locked when you continue.
                </p>
                </div>
              </div>
            </div>
          </div>

          {/* Google Pay */}
          <div>
            <label
              className={`relative flex cursor-pointer items-center gap-3.5 rounded-[10px] border px-4 py-3.5 transition-all duration-150 ${
                paymentMethod === 'gpay'
                  ? 'border-[#0a211f] bg-[var(--color-accent-soft)] shadow-[0_0_0_2px_rgba(216,255,133,0.55)]'
                  : 'border-[var(--color-line)] bg-white hover:bg-[var(--color-surface-muted)]'
              }`}
            >
              <input
                type="radio"
                name="payment"
                value="gpay"
                checked={paymentMethod === 'gpay'}
                onChange={() => onPaymentMethodChange('gpay')}
                className="sr-only"
              />
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[8px] border border-[var(--color-hairline)] bg-white">
                <GooglePayIcon className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <span className="block text-[14.5px] font-semibold text-[var(--color-ink)]">
                  Google Pay
                </span>
                <span className="block text-[12.5px] text-[var(--color-faint)]">
                  Use cards saved to your Google account
                </span>
              </div>
              <RadioTick checked={paymentMethod === 'gpay'} />
            </label>
            <div className="accordion-panel" data-open={paymentMethod === 'gpay'}>
              <div className="accordion-inner">
                <div className="mx-1 mt-1.5 rounded-[8px] border border-dashed border-[rgba(11,18,16,0.14)] bg-[var(--color-surface-muted)] px-4 py-3 text-[13.5px] text-[var(--color-sub)]">
                  Confirm the payment on this device. Requires a supported browser.
                </div>
              </div>
            </div>
          </div>

          {/* DePay */}
          <div>
            <label
              className={`relative flex cursor-pointer items-center gap-3.5 rounded-[10px] border px-4 py-3.5 transition-all duration-150 ${
                paymentMethod === 'depay'
                  ? 'border-[#0a211f] bg-[var(--color-accent-soft)] shadow-[0_0_0_2px_rgba(216,255,133,0.55)]'
                  : 'border-[var(--color-line)] bg-white hover:bg-[var(--color-surface-muted)]'
              }`}
            >
              <input
                type="radio"
                name="payment"
                value="depay"
                checked={paymentMethod === 'depay'}
                onChange={() => onPaymentMethodChange('depay')}
                className="sr-only"
              />
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[8px] border border-[var(--color-hairline)] bg-white">
                <HugeiconsIcon
                  icon={Wallet01Icon}
                  size={19}
                  strokeWidth={1.75}
                  className="text-[var(--color-ink)]"
                  aria-hidden="true"
                />
              </span>
              <div className="min-w-0">
                <span className="block text-[14.5px] font-semibold text-[var(--color-ink)]">
                  Crypto wallet
                </span>
                <span className="block text-[12.5px] text-[var(--color-faint)]">
                  Connect a wallet with DePay
                </span>
              </div>
              <RadioTick checked={paymentMethod === 'depay'} />
            </label>
            <div className="accordion-panel" data-open={paymentMethod === 'depay'}>
              <div className="accordion-inner">
                <div className="mx-1 mt-1.5 rounded-[8px] border border-dashed border-[rgba(11,18,16,0.14)] bg-[var(--color-surface-muted)] px-4 py-3 text-[13.5px] text-[var(--color-sub)]">
                  Connect your wallet and pay with any supported token. DePay converts it for the
                  store automatically.
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 5. Billing address */}
      <section className="border-t border-[var(--color-hairline)] py-6">
        <h2 className="text-[16.5px] font-semibold tracking-[-0.015em] text-[var(--color-ink)]">
          Billing address
        </h2>

        <label className="mt-3 flex cursor-pointer items-center gap-2.5 rounded-[8px] border border-[var(--color-line)] bg-[var(--color-surface-muted)] px-3.5 py-3 text-[14px] font-medium text-[var(--color-ink)] transition-colors hover:bg-[var(--color-surface-subtle)]">
          <input
            type="checkbox"
            checked={form.useShippingAsBilling}
            onChange={(e) => onFieldChange('useShippingAsBilling', e.target.checked)}
            className="h-4 w-4 accent-[#0a211f]"
          />
          Use shipping address as billing address
        </label>

        <div
          className="accordion-panel"
          data-open={!form.useShippingAsBilling}
          aria-hidden={form.useShippingAsBilling}
          inert={form.useShippingAsBilling}
        >
          <div className="accordion-inner">
            <div className="mt-4 grid gap-3">
            <div>
              <label
                htmlFor="b-country"
                className="mb-1.5 block text-[12.5px] font-medium text-[var(--color-sub)]"
              >
                Country / Region
              </label>
              <CountryPicker
                id="b-country"
                value={form.billing.country}
                onChange={handleBillingCountryChange}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="min-w-0">
                <label
                  htmlFor="b-fn"
                  className="mb-1.5 block text-[12.5px] font-medium text-[var(--color-sub)]"
                >
                  First name
                </label>
                <input
                  id="b-fn"
                  autoComplete="billing given-name"
                  value={form.billing.firstName}
                  onChange={(e) => onBillingFieldChange('firstName', e.target.value)}
                  aria-invalid={!!errors.billingFirstName}
                  className={`field-control ${
                    errors.billingFirstName ? 'field-control-error' : ''
                  }`}
                />
                {errors.billingFirstName && (
                  <p className="mt-1 text-[12.5px] text-[var(--color-error)]">
                    {errors.billingFirstName}
                  </p>
                )}
              </div>

              <div className="min-w-0">
                <label
                  htmlFor="b-ln"
                  className="mb-1.5 block text-[12.5px] font-medium text-[var(--color-sub)]"
                >
                  Last name
                </label>
                <input
                  id="b-ln"
                  autoComplete="billing family-name"
                  value={form.billing.lastName}
                  onChange={(e) => onBillingFieldChange('lastName', e.target.value)}
                  aria-invalid={!!errors.billingLastName}
                  className={`field-control ${
                    errors.billingLastName ? 'field-control-error' : ''
                  }`}
                />
                {errors.billingLastName && (
                  <p className="mt-1 text-[12.5px] text-[var(--color-error)]">
                    {errors.billingLastName}
                  </p>
                )}
              </div>
            </div>

            <div>
              <label
                htmlFor="b-addr"
                className="mb-1.5 block text-[12.5px] font-medium text-[var(--color-sub)]"
              >
                Address
              </label>
              <input
                id="b-addr"
                autoComplete="billing street-address"
                value={form.billing.address}
                onChange={(e) => onBillingFieldChange('address', e.target.value)}
                aria-invalid={!!errors.billingAddress}
                className={`field-control ${
                  errors.billingAddress ? 'field-control-error' : ''
                }`}
              />
              {errors.billingAddress && (
                <p className="mt-1 text-[12.5px] text-[var(--color-error)]">
                  {errors.billingAddress}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="b-apt"
                className="mb-1.5 block text-[12.5px] font-medium text-[var(--color-sub)]"
              >
                Apartment, suite, etc.{' '}
                <span className="font-normal text-[var(--color-faint)]">(optional)</span>
              </label>
              <input
                id="b-apt"
                value={form.billing.apartment}
                onChange={(e) => onBillingFieldChange('apartment', e.target.value)}
                className="field-control"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="min-w-0">
                <label
                  htmlFor="b-city"
                  className="mb-1.5 block text-[12.5px] font-medium text-[var(--color-sub)]"
                >
                  City
                </label>
                <input
                  id="b-city"
                  autoComplete="billing address-level2"
                  value={form.billing.city}
                  onChange={(e) => onBillingFieldChange('city', e.target.value)}
                  aria-invalid={!!errors.billingCity}
                  className={`field-control ${
                    errors.billingCity ? 'field-control-error' : ''
                  }`}
                />
                {errors.billingCity && (
                  <p className="mt-1 text-[12.5px] text-[var(--color-error)]">
                    {errors.billingCity}
                  </p>
                )}
              </div>

              <div className="relative min-w-0">
                <label
                  htmlFor="b-state"
                  className="mb-1.5 block text-[12.5px] font-medium text-[var(--color-sub)]"
                >
                  {billingRegionConfig.label}
                </label>
                {billingRegionConfig.options.length > 0 ? (
                  <>
                    <select
                      id="b-state"
                      value={form.billing.state}
                      onChange={(e) => onBillingFieldChange('state', e.target.value)}
                      className="field-control pr-9"
                    >
                      {billingRegionConfig.options.map((region) => (
                        <option key={region} value={region}>
                          {region}
                        </option>
                      ))}
                    </select>
                    <HugeiconsIcon
                      icon={ArrowDown01Icon}
                      size={16}
                      strokeWidth={1.85}
                      className="pointer-events-none absolute bottom-3.5 right-3 text-[var(--color-sub)]"
                      aria-hidden="true"
                    />
                  </>
                ) : (
                  <input
                    id="b-state"
                    value={form.billing.state}
                    onChange={(e) => onBillingFieldChange('state', e.target.value)}
                    placeholder={`Enter ${billingRegionConfig.label.toLowerCase()}`}
                    className="field-control"
                  />
                )}
              </div>
            </div>

            <div className="max-w-[200px]">
              <label
                htmlFor="b-zip"
                className="mb-1.5 block text-[12.5px] font-medium text-[var(--color-sub)]"
              >
                Postal code{' '}
                <span className="font-normal text-[var(--color-faint)]">(optional)</span>
              </label>
              <input
                id="b-zip"
                inputMode="numeric"
                value={form.billing.postalCode}
                onChange={(e) => onBillingFieldChange('postalCode', e.target.value)}
                className="field-control tabular-nums"
              />
            </div>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
