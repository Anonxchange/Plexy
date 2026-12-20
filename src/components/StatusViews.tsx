import { useState } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  Copy01Icon,
  PackageIcon,
  PrinterIcon,
  Tick02Icon,
} from '@hugeicons/core-free-icons';
import { CompletedOrder, formatMoney } from '../data/checkoutData';

export function ProcessingView() {
  return (
    <section
      className="panel mx-auto w-full max-w-[500px] px-6 py-10 text-center"
      aria-live="polite"
    >
      <svg
        viewBox="0 0 72 72"
        className="mx-auto mb-5 h-16 w-16"
        fill="none"
        aria-hidden="true"
      >
        <circle cx="36" cy="36" r="28" stroke="#e4e8de" strokeWidth="6" />
        <path
          className="anim-spin"
          d="M36 8a28 28 0 0 1 28 28"
          stroke="#0a211f"
          strokeWidth="6"
          strokeLinecap="round"
        />
      </svg>
      <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--color-ink)]">
        Confirming your payment
      </h1>
      <p className="mx-auto mt-1.5 max-w-[340px] text-[14px] text-[var(--color-sub)]">
        This usually takes a few seconds. Please keep this page open.
      </p>
    </section>
  );
}

export function SuccessView({
  order,
  onReset,
}: {
  order: CompletedOrder;
  onReset: () => void;
}) {
  const [copiedOrder, setCopiedOrder] = useState(false);

  const handleCopyOrder = () => {
    const fallback = () => {
      const ta = document.createElement('textarea');
      ta.value = order.orderNumber;
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
      } catch {
        /* ignore */
      }
      ta.remove();
    };
    if (navigator.clipboard) {
      navigator.clipboard.writeText(order.orderNumber).catch(fallback);
    } else {
      fallback();
    }
    setCopiedOrder(true);
    window.setTimeout(() => setCopiedOrder(false), 1600);
  };

  const itemsLabel = order.items
    .map((item) => `${item.name} × ${item.quantity}`)
    .join(', ');

  const rows: { label: string; value: string; mono?: boolean; copyable?: boolean }[] = [
    { label: 'Order', value: order.orderNumber, mono: true, copyable: true },
    { label: 'Items', value: itemsLabel },
    { label: 'Subtotal', value: formatMoney(order.subtotalNgn, order.currency) },
  ];

  if (order.discountNgn > 0) {
    rows.push({
      label: order.discountCode ? `Discount (${order.discountCode})` : 'Discount',
      value: `−${formatMoney(order.discountNgn, order.currency)}`,
    });
  }

  rows.push(
    {
      label: 'Shipping',
      value: `${order.shippingLabel} · ${
        order.shippingCostNgn === 0
          ? 'Free'
          : formatMoney(order.shippingCostNgn, order.currency)
      }`,
    },
    {
      label: 'Estimated VAT (7.5%)',
      value: formatMoney(order.taxNgn, order.currency),
    },
    { label: 'Total paid', value: `${formatMoney(order.amountNgn, order.currency)} (${order.currency})` },
    { label: 'Paid with', value: order.paidVia },
    { label: 'Receipt sent to', value: order.email },
    { label: 'Phone', value: order.phoneFull, mono: true },
    { label: 'Delivering to', value: order.addressLine }
  );

  if (order.deliveryInstructions) {
    rows.push({ label: 'Courier note', value: order.deliveryInstructions });
  }
  if (order.billingAddressLine) {
    rows.push({ label: 'Billing address', value: order.billingAddressLine });
  }
  if (order.giftRecipientName) {
    rows.push({ label: 'Gift for', value: order.giftRecipientName });
  }
  if (order.giftMessage) {
    rows.push({ label: 'Gift note', value: order.giftMessage });
  }

  return (
    <section
      className="panel print-sheet mx-auto w-full max-w-[540px] px-5 py-7 text-center sm:px-7 sm:py-8"
      aria-live="polite"
    >
      <svg
        viewBox="0 0 72 72"
        className="mx-auto mb-5 h-16 w-16"
        aria-hidden="true"
      >
        <circle cx="36" cy="36" r="32" fill="#0a211f" />
        <path
          className="anim-draw"
          d="m22 37 9 9 19-20"
          stroke="#d8ff85"
          strokeWidth="5"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      </svg>

      <h1 className="text-[23px] font-semibold tracking-[-0.02em] text-[var(--color-ink)]">
        Payment received
      </h1>
      <p className="mx-auto mt-1.5 max-w-[400px] text-[14px] text-[var(--color-sub)]">
        Thanks for your order. Your receipt and tracking link will arrive by email shortly.
      </p>

      {/* Dispatch / tracking status callout */}
      <div className="my-5 flex items-center gap-3 rounded-[8px] border border-[var(--color-accent-border)] bg-[var(--color-surface-subtle)] px-4 py-3 text-left">
        <HugeiconsIcon
          icon={PackageIcon}
          size={16}
          strokeWidth={1.85}
          className="shrink-0 text-[#0a211f]"
          aria-hidden="true"
        />
        <div className="min-w-0 text-[13px]">
          <span className="font-semibold text-[var(--color-ink)]">Preparing shipment</span>
          <span className="block text-[var(--color-sub)]">
            Est. arrival {order.shippingArrivalRange} · {order.shippingEstimate}
          </span>
        </div>
      </div>

      <div className="mb-6 overflow-hidden rounded-[10px] border border-[var(--color-hairline)] bg-white text-left">
        {rows.map((row, idx) => (
          <div
            key={row.label}
            className={`flex items-center justify-between gap-4 px-4 py-2.5 text-[13.5px] ${
              idx > 0 ? 'border-t border-[var(--color-hairline)]' : ''
            }`}
          >
            <span className="shrink-0 text-[var(--color-sub)]">{row.label}</span>
            <div className="flex min-w-0 items-center justify-end gap-2">
              <span
                className={`break-words text-right font-semibold text-[var(--color-ink)] tabular-nums ${
                  row.mono ? 'font-mono text-[12.5px]' : ''
                }`}
              >
                {row.value}
              </span>
              {row.copyable && (
                <button
                  type="button"
                  onClick={handleCopyOrder}
                  aria-label="Copy order number"
                  className="no-print inline-flex h-6 shrink-0 items-center gap-1 rounded-[5px] border border-[var(--color-line)] bg-[var(--color-surface-muted)] px-1.5 text-[11px] font-medium text-[var(--color-sub)] transition-colors hover:bg-white hover:text-[var(--color-ink)]"
                >
                  {copiedOrder ? (
                    <>
                      <HugeiconsIcon icon={Tick02Icon} size={12} strokeWidth={2.25} className="text-[#0a211f]" aria-hidden="true" />
                      Copied
                    </>
                  ) : (
                    <>
                      <HugeiconsIcon icon={Copy01Icon} size={12} strokeWidth={1.85} aria-hidden="true" />
                      Copy
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      <div className="no-print grid gap-2.5 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => window.print()}
          className="flex h-[46px] w-full items-center justify-center gap-2 rounded-[8px] border border-[#d4d9cd] bg-white text-[14px] font-semibold text-[var(--color-ink)] transition-colors hover:bg-[var(--color-surface-muted)]"
        >
          <HugeiconsIcon icon={PrinterIcon} size={16} strokeWidth={1.85} aria-hidden="true" />
          Print receipt
        </button>
        <button
          type="button"
          onClick={onReset}
          className="btn-primary flex h-[46px] w-full items-center justify-center text-[14px]"
        >
          Continue shopping
        </button>
      </div>

      <p className="mt-4 text-[12px] text-[var(--color-faint)]">
        Questions about your delivery? Email support@pexly.app with your order number.
      </p>
    </section>
  );
}

export function FailedView({
  title,
  message,
  onRetry,
  onChooseOther,
}: {
  title: string;
  message: string;
  onRetry: () => void;
  onChooseOther: () => void;
}) {
  return (
    <section
      className="panel mx-auto w-full max-w-[500px] px-6 py-8 text-center"
      aria-live="polite"
    >
      <svg
        viewBox="0 0 72 72"
        className="mx-auto mb-5 h-16 w-16"
        fill="none"
        aria-hidden="true"
      >
        <circle cx="36" cy="36" r="32" fill="#fdecea" />
        <path
          d="M36 21v18"
          stroke="#b42318"
          strokeWidth="5"
          strokeLinecap="round"
        />
        <circle cx="36" cy="49" r="3.2" fill="#b42318" />
      </svg>

      <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--color-ink)]">
        {title}
      </h1>
      <p className="mx-auto mb-6 mt-1.5 max-w-[380px] text-[14px] text-[var(--color-sub)]">
        {message}
      </p>

      <button
        type="button"
        onClick={onRetry}
        className="btn-primary flex h-[48px] w-full items-center justify-center text-[14.5px]"
      >
        Try again
      </button>
      <button
        type="button"
        onClick={onChooseOther}
        className="mt-2.5 flex h-[46px] w-full items-center justify-center rounded-[8px] border border-[#d4d9cd] bg-white text-[14px] font-semibold text-[var(--color-ink)] transition-colors hover:bg-[var(--color-surface-muted)]"
      >
        Choose another payment method
      </button>
    </section>
  );
}
