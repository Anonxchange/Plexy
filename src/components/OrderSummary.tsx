import { useState } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  ArrowDown01Icon,
  Cancel01Icon,
  Delete02Icon,
  DeliveryTruck01Icon,
  MinusSignIcon,
  PlusSignIcon,
  RotateLeft01Icon,
  ShieldCheckIcon,
  ShoppingCart01Icon,
} from '@hugeicons/core-free-icons';
import {
  CartItem,
  CurrencyCode,
  PaymentMethodId,
  PolicyType,
  formatMoney,
} from '../data/checkoutData';
import { ProductDropperIcon, ProductJarIcon } from './Icons';

interface OrderSummaryProps {
  items: CartItem[];
  currency: CurrencyCode;
  upsellItem: CartItem | null;
  subtotalNgn: number;
  discountNgn: number;
  appliedPromo: string | null;
  taxNgn: number;
  shippingCostNgn: number;
  orderTotalNgn: number;
  paymentMethod: PaymentMethodId;
  statusMessage: string;
  isSubmitting: boolean;
  onItemQuantityChange: (id: string, nextQty: number) => void;
  onRemoveItem: (id: string) => void;
  onAddUpsellItem: (item: CartItem) => void;
  onRestoreCart: () => void;
  onApplyPromo: (code: string) => void;
  onRemovePromo: () => void;
  onOpenPolicy: (policy: PolicyType) => void;
  onSubmit: () => void;
}

export function OrderSummary({
  items,
  currency,
  upsellItem,
  subtotalNgn,
  discountNgn,
  appliedPromo,
  taxNgn,
  shippingCostNgn,
  orderTotalNgn,
  paymentMethod,
  statusMessage,
  isSubmitting,
  onItemQuantityChange,
  onRemoveItem,
  onAddUpsellItem,
  onRestoreCart,
  onApplyPromo,
  onRemovePromo,
  onOpenPolicy,
  onSubmit,
}: OrderSummaryProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [discountInput, setDiscountInput] = useState('');

  const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);

  const ctaLabel =
    items.length === 0
      ? 'Cart is empty'
      : paymentMethod === 'card'
        ? `Pay ${formatMoney(orderTotalNgn, currency)}`
        : paymentMethod === 'crypto'
          ? 'Continue to crypto payment'
          : paymentMethod === 'gpay'
            ? 'Pay with Google Pay'
            : 'Connect wallet and pay';

  const handleApplyDiscount = () => {
    const cleaned = discountInput.trim();
    if (!cleaned) {
      onApplyPromo('');
      return;
    }
    onApplyPromo(cleaned);
    if (cleaned.toUpperCase() === 'SAVE10') {
      setDiscountInput('');
    }
  };

  return (
    <aside className="order-first min-w-0 lg:order-last lg:sticky lg:top-6">
      <div className="panel-summary overflow-hidden">
        {/* Mobile collapsible summary trigger */}
        <button
          type="button"
          onClick={() => setMobileOpen((prev) => !prev)}
          aria-expanded={mobileOpen}
          aria-controls="order-summary-body"
          className="flex w-full items-center gap-2.5 px-4 py-3.5 text-left text-[14.5px] font-semibold text-[var(--color-ink)] lg:hidden"
        >
          <HugeiconsIcon
            icon={ShoppingCart01Icon}
            size={18}
            strokeWidth={1.75}
            className="shrink-0 text-[var(--color-sub)]"
          />
          <span className="whitespace-nowrap">
            Order summary{itemCount > 0 ? ` (${itemCount})` : ''}
          </span>
          <HugeiconsIcon
            icon={ArrowDown01Icon}
            size={16}
            strokeWidth={1.85}
            className={`text-[var(--color-sub)] transition-transform duration-150 ${
              mobileOpen ? 'rotate-180' : ''
            }`}
            aria-hidden="true"
          />
          <span className="ml-auto text-[15.5px] font-semibold tabular-nums">
            {formatMoney(orderTotalNgn, currency)}
          </span>
        </button>

        {/* Summary content */}
        <div
          id="order-summary-body"
          className={`${
            mobileOpen ? 'block border-t border-[var(--color-hairline)]' : 'hidden'
          } p-5 lg:block lg:p-6`}
        >
          <h2 className="mb-4 hidden text-[15px] font-semibold tracking-[-0.015em] text-[var(--color-ink)] lg:block">
            Order summary
          </h2>

          {/* Multi-item cart list */}
          {items.length === 0 ? (
            <div className="rounded-[8px] border border-dashed border-[var(--color-line)] bg-white/70 px-4 py-6 text-center">
              <p className="text-[13.5px] text-[var(--color-sub)]">Your cart is empty.</p>
              <button
                type="button"
                onClick={onRestoreCart}
                className="mt-3 inline-flex items-center gap-1.5 rounded-[7px] border border-[var(--color-line)] bg-white px-3.5 py-2 text-[13px] font-semibold text-[var(--color-ink)] transition-colors hover:bg-[var(--color-surface-subtle)]"
              >
                <HugeiconsIcon icon={RotateLeft01Icon} size={14} strokeWidth={1.85} aria-hidden="true" />
                Restore sample cart
              </button>
            </div>
          ) : (
            <div className="divide-y divide-[var(--color-hairline)]">
              {items.map((item) => {
                const lineTotalNgn = item.unitPriceNgn * item.quantity;
                return (
                  <div key={item.id} className="flex items-start gap-3 py-3.5 first:pt-0 last:pb-1">
                    <div className="relative grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-[8px] border border-[var(--color-line)] bg-[var(--color-surface-muted)]">
                      {item.imageUrl ? (
                        <img
                          src={item.imageUrl}
                          alt={item.name}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                      ) : item.icon === 'jar' ? (
                        <ProductJarIcon className="h-9 w-8" />
                      ) : (
                        <ProductDropperIcon className="h-9 w-8" />
                      )}
                      <span
                        className="absolute -right-1.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-[5px] bg-[#0a211f] px-1 text-[11px] font-bold text-[#d8ff85] tabular-nums"
                        aria-label={`Quantity ${item.quantity}`}
                      >
                        {item.quantity}
                      </span>
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate text-[14px] font-semibold text-[var(--color-ink)]">
                            {item.name}
                          </div>
                          <div className="mt-0.5 text-[12px] text-[var(--color-sub)]">
                            {item.variant}
                          </div>
                        </div>
                        <div className="shrink-0 text-[13.5px] font-semibold text-[var(--color-ink)] tabular-nums">
                          {formatMoney(lineTotalNgn, currency)}
                        </div>
                      </div>

                      <div className="mt-2 flex items-center justify-between gap-2">
                        <div
                          className="inline-flex items-center overflow-hidden rounded-[7px] border border-[#d4d9cd] bg-white"
                          role="group"
                          aria-label={`${item.name} quantity`}
                        >
                          <button
                            type="button"
                            onClick={() =>
                              onItemQuantityChange(item.id, Math.max(1, item.quantity - 1))
                            }
                            disabled={item.quantity <= 1}
                            aria-label={`Decrease ${item.name} quantity`}
                            className="grid h-7 w-7 place-items-center text-[var(--color-ink)] transition-colors hover:bg-[var(--color-surface-subtle)] disabled:cursor-not-allowed disabled:text-[#b4bdb8]"
                          >
                            <HugeiconsIcon icon={MinusSignIcon} size={12} strokeWidth={2} aria-hidden="true" />
                          </button>
                          <output
                            className="min-w-7 text-center text-[12.5px] font-semibold text-[var(--color-ink)] tabular-nums"
                            aria-live="polite"
                          >
                            {item.quantity}
                          </output>
                          <button
                            type="button"
                            onClick={() =>
                              onItemQuantityChange(
                                item.id,
                                Math.min(item.maxQty, item.quantity + 1)
                              )
                            }
                            disabled={item.quantity >= item.maxQty}
                            aria-label={`Increase ${item.name} quantity`}
                            className="grid h-7 w-7 place-items-center text-[var(--color-ink)] transition-colors hover:bg-[var(--color-surface-subtle)] disabled:cursor-not-allowed disabled:text-[#b4bdb8]"
                          >
                            <HugeiconsIcon icon={PlusSignIcon} size={12} strokeWidth={2} aria-hidden="true" />
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={() => onRemoveItem(item.id)}
                          aria-label={`Remove ${item.name}`}
                          className="inline-flex items-center gap-1 rounded-[6px] px-1.5 py-1 text-[12px] text-[var(--color-faint)] transition-colors hover:bg-[var(--color-surface-subtle)] hover:text-[var(--color-error)]"
                        >
                          <HugeiconsIcon icon={Delete02Icon} size={14} strokeWidth={1.75} aria-hidden="true" />
                          <span>Remove</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Compact optional upsell row */}
          {items.length > 0 && upsellItem && (
            <div className="mt-4 flex items-center gap-3 rounded-[8px] border border-[var(--color-line)] bg-white px-3 py-2.5">
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[7px] border border-[var(--color-hairline)] bg-[var(--color-surface-muted)]">
                {upsellItem.icon === 'jar' ? (
                  <ProductJarIcon className="h-7 w-6" />
                ) : (
                  <ProductDropperIcon className="h-7 w-6" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-medium uppercase tracking-[0.04em] text-[var(--color-faint)]">
                  Add to order
                </p>
                <p className="truncate text-[13px] font-semibold text-[var(--color-ink)]">
                  {upsellItem.name}
                </p>
                <p className="text-[12px] text-[var(--color-sub)] tabular-nums">
                  {formatMoney(upsellItem.unitPriceNgn, currency)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onAddUpsellItem(upsellItem)}
                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-[6px] border border-[#0a211f] bg-[var(--color-surface-subtle)] px-2.5 text-[12px] font-semibold text-[#0a211f] transition-colors hover:bg-[#d8ff85]"
              >
                <HugeiconsIcon icon={PlusSignIcon} size={14} strokeWidth={2} aria-hidden="true" />
                Add
              </button>
            </div>
          )}

          {/* Discount code */}
          <div className="mt-4 border-t border-[var(--color-hairline)] pt-4">
            <div className="flex gap-2">
              <input
                type="text"
                value={discountInput}
                onChange={(e) => setDiscountInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleApplyDiscount();
                  }
                }}
                placeholder="Discount code (try SAVE10)"
                aria-label="Discount code"
                className="field-control !h-[40px] flex-1 !text-[13.5px]"
              />
              <button
                type="button"
                onClick={handleApplyDiscount}
                className="h-[40px] shrink-0 whitespace-nowrap rounded-[8px] border border-[#d4d9cd] bg-white px-4 text-[13.5px] font-semibold text-[var(--color-ink)] transition-colors hover:bg-[var(--color-surface-subtle)]"
              >
                Apply
              </button>
            </div>

            {appliedPromo && (
              <div className="mt-2.5 flex items-center justify-between rounded-[7px] border border-[var(--color-accent-border)] bg-[var(--color-surface-subtle)] px-3 py-1.5 text-[12.5px] text-[var(--color-ink)]">
                <span>
                  <strong className="font-mono">{appliedPromo}</strong> · 10% off (demo preview)
                </span>
                <button
                  type="button"
                  onClick={onRemovePromo}
                  aria-label="Remove discount code"
                  className="rounded-[4px] p-0.5 text-[var(--color-sub)] hover:bg-white hover:text-[var(--color-ink)]"
                >
                  <HugeiconsIcon icon={Cancel01Icon} size={14} strokeWidth={1.85} aria-hidden="true" />
                </button>
              </div>
            )}
          </div>

          {/* Totals */}
          <div className="mt-4 space-y-1.5 text-[13.5px] text-[var(--color-sub)] tabular-nums">
            <div className="flex justify-between py-0.5">
              <span>Subtotal</span>
              <span>{formatMoney(subtotalNgn, currency)}</span>
            </div>
            {discountNgn > 0 && (
              <div className="flex justify-between py-0.5 font-medium text-[#0a211f]">
                <span>Discount</span>
                <span>−{formatMoney(discountNgn, currency)}</span>
              </div>
            )}
            <div className="flex justify-between py-0.5">
              <span>Shipping</span>
              <span>
                {items.length === 0
                  ? '—'
                  : shippingCostNgn === 0
                    ? 'Free'
                    : formatMoney(shippingCostNgn, currency)}
              </span>
            </div>
            <div className="flex justify-between py-0.5">
              <span>Estimated VAT (7.5%)</span>
              <span>{formatMoney(taxNgn, currency)}</span>
            </div>
            <div className="mt-2.5 flex items-baseline justify-between border-t border-[var(--color-hairline)] pt-3.5 text-[var(--color-ink)]">
              <span className="text-[15px] font-semibold">Total</span>
              <span className="text-[20px] font-semibold tracking-[-0.02em]">
                <span className="mr-1.5 text-[11px] font-semibold tracking-[0.04em] text-[var(--color-faint)]">
                  {currency}
                </span>
                {formatMoney(orderTotalNgn, currency)}
              </span>
            </div>
          </div>

          {/* Desktop Pay CTA */}
          <button
            type="button"
            onClick={onSubmit}
            disabled={isSubmitting || items.length === 0}
            className={`mt-5 hidden h-[48px] w-full items-center justify-center whitespace-nowrap px-4 text-[14.5px] lg:flex ${
              paymentMethod === 'gpay' ? 'btn-gpay' : 'btn-primary'
            }`}
          >
            {isSubmitting ? 'Starting secure payment…' : ctaLabel}
          </button>

          {statusMessage && (
            <div
              role="status"
              aria-live="polite"
              className="mt-2.5 hidden text-center text-[13px] text-[var(--color-sub)] lg:block"
            >
              {statusMessage}
            </div>
          )}

          {/* Subtle monochrome trust strip */}
          <div className="mt-3.5 flex flex-wrap items-center justify-center gap-x-3.5 gap-y-1 text-[11.5px] font-medium text-[var(--color-sub)]">
            <span className="inline-flex items-center gap-1">
              <HugeiconsIcon icon={ShieldCheckIcon} size={14} strokeWidth={1.85} className="text-[#0a211f]" aria-hidden="true" />
              Encrypted
            </span>
            <span className="inline-flex items-center gap-1">
              <HugeiconsIcon icon={RotateLeft01Icon} size={14} strokeWidth={1.85} className="text-[#0a211f]" aria-hidden="true" />
              Easy returns
            </span>
            <span className="inline-flex items-center gap-1">
              <HugeiconsIcon icon={DeliveryTruck01Icon} size={14} strokeWidth={1.85} className="text-[#0a211f]" aria-hidden="true" />
              Tracked
            </span>
          </div>

          {/* Trust & policy line */}
          <div className="mt-3 space-y-1.5 text-center text-[12px] leading-relaxed text-[var(--color-faint)]">
            <p>
              <button
                type="button"
                onClick={() => onOpenPolicy('returns')}
                className="underline decoration-[#c4cabd] underline-offset-2 hover:text-[var(--color-ink)]"
              >
                Refund policy
              </button>
              <span aria-hidden="true"> · </span>
              <span>Help: support@pexly.app</span>
            </p>
            <p>
              By paying you agree to the{' '}
              <button
                type="button"
                onClick={() => onOpenPolicy('terms')}
                className="underline decoration-[#c4cabd] underline-offset-2 hover:text-[var(--color-ink)]"
              >
                Terms
              </button>{' '}
              and{' '}
              <button
                type="button"
                onClick={() => onOpenPolicy('privacy')}
                className="underline decoration-[#c4cabd] underline-offset-2 hover:text-[var(--color-ink)]"
              >
                Privacy Policy
              </button>
              .
            </p>
          </div>
        </div>
      </div>
    </aside>
  );
}
