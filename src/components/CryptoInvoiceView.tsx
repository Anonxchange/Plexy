import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  Alert02Icon,
  ArrowDown01Icon,
  ArrowLeft01Icon,
  Copy01Icon,
  LinkSquare02Icon,
  RefreshIcon,
  Tick02Icon,
} from '@hugeicons/core-free-icons';
import {
  CartItem,
  CryptoOption,
  CurrencyCode,
  DEMO_MODE,
  buildWalletUri,
  formatMoney,
  formatUnitRate,
} from '../data/checkoutData';
import { CryptoIcon, ProductDropperIcon, ProductJarIcon } from './Icons';

interface CryptoInvoiceViewProps {
  coin: CryptoOption;
  currency: CurrencyCode;
  invoiceId: string;
  payAddress: string;
  items: CartItem[];
  orderAmountNgn: number;
  initialCryptoAmount: string;
  email: string;
  shippingLabel: string;
  shippingAddressLine: string;
  confirmStep: number;
  confirmCount: number;
  remainingSeconds: number;
  totalSeconds: number;
  partialInfo: { received: string; remaining: string } | null;
  onCheckStatus: () => Promise<void> | void;
  onBack: () => void;
  onSimulatePaid: () => void;
  onSimulateUnderpaid: () => void;
  onSimulateExpire: () => void;
}

export function CryptoInvoiceView({
  coin,
  currency,
  invoiceId,
  payAddress,
  items,
  orderAmountNgn,
  initialCryptoAmount,
  email,
  shippingLabel,
  shippingAddressLine,
  confirmStep,
  confirmCount,
  remainingSeconds,
  totalSeconds,
  partialInfo,
  onCheckStatus,
  onBack,
  onSimulatePaid,
  onSimulateUnderpaid,
  onSimulateExpire,
}: CryptoInvoiceViewProps) {
  const [copiedKey, setCopiedKey] = useState<'amt' | 'addr' | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(true);
  const [checking, setChecking] = useState(false);

  const amountDue = partialInfo ? partialInfo.remaining : initialCryptoAmount;
  const walletUri = buildWalletUri(coin, payAddress, amountDue);

  const minutes = Math.floor(remainingSeconds / 60);
  const seconds = remainingSeconds % 60;
  const timerLabel = `${minutes}:${String(seconds).padStart(2, '0')}`;
  const timerPercent = Math.max(0, Math.min(100, (remainingSeconds / totalSeconds) * 100));
  const timerState =
    remainingSeconds <= 60 ? 'critical' : remainingSeconds <= 300 ? 'warn' : 'normal';

  useEffect(() => {
    if (!copiedKey) return;
    const t = setTimeout(() => setCopiedKey(null), 1500);
    return () => clearTimeout(t);
  }, [copiedKey]);

  const handleCopy = (key: 'amt' | 'addr', text: string) => {
    const fallback = () => {
      const ta = document.createElement('textarea');
      ta.value = text;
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
      navigator.clipboard.writeText(text).catch(fallback);
    } else {
      fallback();
    }
    setCopiedKey(key);
  };

  const handleCheckStatus = async () => {
    setChecking(true);
    try {
      await onCheckStatus();
    } finally {
      setTimeout(() => setChecking(false), 500);
    }
  };

  const steps = [
    'Waiting for your payment',
    confirmStep === 1 && confirmCount > 0
      ? `Confirming on the network (${confirmCount}/3)`
      : 'Confirming on the network',
    'Payment complete',
  ];

  return (
    <section
      className="panel mx-auto w-full max-w-[540px] p-5 sm:p-7"
      aria-live="polite"
    >
      <button
        type="button"
        onClick={onBack}
        className="mb-4 inline-flex items-center gap-1 text-[13.5px] font-medium text-[var(--color-sub)] transition-colors hover:text-[var(--color-ink)]"
      >
        <HugeiconsIcon icon={ArrowLeft01Icon} size={16} strokeWidth={1.85} aria-hidden="true" />
        Change payment method
      </button>

      {DEMO_MODE && (
        <div className="mb-4 flex items-center gap-2 rounded-[8px] border border-[var(--color-warn-border)] bg-[var(--color-warn-soft)] px-3 py-2 text-[12.5px] font-medium text-[var(--color-warn)]">
          <HugeiconsIcon icon={Alert02Icon} size={16} strokeWidth={1.85} className="shrink-0" aria-hidden="true" />
          <span>Demo mode: placeholder address shown — do not send funds.</span>
        </div>
      )}

      {/* Coin header */}
      <div className="flex items-center gap-3.5">
        <CryptoIcon symbol={coin.symbol} className="h-11 w-11" />
        <div className="min-w-0">
          <h1 className="text-[21px] font-semibold leading-tight tracking-[-0.02em] text-[var(--color-ink)] tabular-nums">
            Send {amountDue} {coin.symbol}
          </h1>
          <p className="mt-0.5 text-[13.5px] text-[var(--color-sub)]">
            {partialInfo
              ? `Remaining balance on ${coin.networkLabel}`
              : `${formatMoney(orderAmountNgn, currency)} · ${coin.networkLabel}`}
          </p>
        </div>
      </div>

      {/* Countdown + urgency draining bar + manual check status */}
      <div
        className={`mt-5 overflow-hidden rounded-[8px] border transition-colors ${
          timerState === 'critical'
            ? 'border-[#f3b8b2] bg-[var(--color-error-soft)]'
            : timerState === 'warn'
              ? 'border-[var(--color-warn-border)] bg-[var(--color-warn-soft)]'
              : 'border-[var(--color-hairline)] bg-[var(--color-surface-muted)]'
        }`}
      >
        <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
          <div className="flex items-center gap-2 text-[13.5px] text-[var(--color-sub)]">
            <span>{timerState === 'critical' ? 'Expiring soon' : 'Expires in'}</span>
            <strong
              className={`font-mono text-[14.5px] font-semibold tabular-nums ${
                timerState === 'critical'
                  ? 'text-[var(--color-error)]'
                  : timerState === 'warn'
                    ? 'text-[var(--color-warn)]'
                    : 'text-[var(--color-ink)]'
              }`}
            >
              {timerLabel}
            </strong>
          </div>
          <button
            type="button"
            onClick={handleCheckStatus}
            disabled={checking}
            className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--color-sub)] transition-colors hover:text-[var(--color-ink)] disabled:opacity-60"
          >
            <HugeiconsIcon
              icon={RefreshIcon}
              size={14}
              strokeWidth={1.85}
              className={checking ? 'anim-spin' : ''}
              aria-hidden="true"
            />
            <span>{checking ? 'Checking…' : 'Check status'}</span>
          </button>
        </div>
        <div
          className="h-1 w-full bg-black/5"
          role="progressbar"
          aria-valuenow={Math.round(timerPercent)}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Invoice time remaining"
        >
          <div
            className="h-full transition-[width,background-color] duration-1000 linear"
            style={{
              width: `${timerPercent}%`,
              backgroundColor:
                timerState === 'critical'
                  ? '#b42318'
                  : timerState === 'warn'
                    ? '#d97706'
                    : '#0a211f',
            }}
          />
        </div>
      </div>

      {/* QR Code */}
      <div className="my-5 flex flex-col items-center">
        <div className="rounded-[10px] border border-[var(--color-line)] bg-white p-3.5 shadow-[0_8px_22px_-16px_rgba(10,33,31,0.28)]">
          <QRCodeSVG
            value={walletUri ?? payAddress}
            size={184}
            level="M"
            fgColor="#0a211f"
            bgColor="#ffffff"
            aria-label={`QR code for ${coin.symbol} payment address`}
          />
        </div>
        {walletUri && (
          <a
            href={walletUri}
            className="mt-3 inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--color-accent)] hover:underline"
          >
            Open in wallet
            <HugeiconsIcon icon={LinkSquare02Icon} size={14} strokeWidth={1.85} aria-hidden="true" />
          </a>
        )}
      </div>

      {/* Network warning */}
      <div className="mb-3 rounded-[8px] border border-[var(--color-warn-border)] bg-[var(--color-warn-soft)] px-3.5 py-2.5 text-[13px] text-[var(--color-warn)]">
        Send only <strong>{coin.symbol}</strong> on the <strong>{coin.networkLabel}</strong>{' '}
        network. Other assets or networks cannot be recovered.
      </div>

      {/* Copyable Amount */}
      <div className="mb-2.5 flex items-center gap-3 rounded-[8px] border border-[rgba(10,33,31,0.12)] bg-white px-3.5 py-2.5">
        <div className="min-w-0 flex-1">
          <span className="block text-[11.5px] text-[var(--color-faint)]">Exact amount</span>
          <span className="block break-all text-[14.5px] font-semibold text-[var(--color-ink)] tabular-nums">
            {amountDue} {coin.symbol}
          </span>
        </div>
        <button
          type="button"
          onClick={() => handleCopy('amt', amountDue)}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[6px] border border-[rgba(10,33,31,0.12)] bg-[var(--color-surface-muted)] px-3 text-[12.5px] font-semibold text-[var(--color-ink)] transition-colors hover:bg-white"
        >
          {copiedKey === 'amt' ? (
            <>
              <HugeiconsIcon icon={Tick02Icon} size={14} strokeWidth={2.25} className="text-[#0a211f]" aria-hidden="true" />
              Copied
            </>
          ) : (
            <>
              <HugeiconsIcon icon={Copy01Icon} size={14} strokeWidth={1.85} aria-hidden="true" />
              Copy
            </>
          )}
        </button>
      </div>

      {/* Copyable Address */}
      <div className="mb-3 flex items-center gap-3 rounded-[8px] border border-[rgba(10,33,31,0.12)] bg-white px-3.5 py-2.5">
        <div className="min-w-0 flex-1">
          <span className="block text-[11.5px] text-[var(--color-faint)]">Wallet address</span>
          <span className="block break-all font-mono text-[12.5px] font-medium text-[var(--color-ink)]">
            {payAddress}
          </span>
        </div>
        <button
          type="button"
          onClick={() => handleCopy('addr', payAddress)}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-[6px] border border-[rgba(10,33,31,0.12)] bg-[var(--color-surface-muted)] px-3 text-[12.5px] font-semibold text-[var(--color-ink)] transition-colors hover:bg-white"
        >
          {copiedKey === 'addr' ? (
            <>
              <HugeiconsIcon icon={Tick02Icon} size={14} strokeWidth={2.25} className="text-[#0a211f]" aria-hidden="true" />
              Copied
            </>
          ) : (
            <>
              <HugeiconsIcon icon={Copy01Icon} size={14} strokeWidth={1.85} aria-hidden="true" />
              Copy
            </>
          )}
        </button>
      </div>

      {/* Partial payment alert */}
      {partialInfo && (
        <div className="mb-3 rounded-[8px] border border-[var(--color-accent-border)] bg-[var(--color-surface-subtle)] px-3.5 py-3 text-[13.5px] text-[var(--color-ink)]">
          We received <strong>{partialInfo.received} {coin.symbol}</strong>. Send the remaining{' '}
          <strong>{partialInfo.remaining} {coin.symbol}</strong> to the same address to finish
          your order.
        </div>
      )}

      {/* 3-step live confirmation progress */}
      <ol className="mt-4 border-t border-[var(--color-hairline)] pt-3.5">
        {steps.map((label, idx) => {
          const isDone = confirmStep > idx;
          const isActive = confirmStep === idx;
          return (
            <li
              key={label}
              className={`flex items-center gap-3 py-2 text-[14px] ${
                isActive
                  ? 'font-semibold text-[var(--color-ink)]'
                  : isDone
                    ? 'text-[var(--color-sub)]'
                    : 'text-[var(--color-faint)]'
              }`}
            >
              <span
                className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border ${
                  isDone
                    ? 'border-[#0a211f] bg-[#0a211f]'
                    : isActive
                      ? 'border-[#0a211f] bg-white shadow-[0_0_0_3px_rgba(216,255,133,0.65)]'
                      : 'border-[#c4cabd] bg-white'
                }`}
              >
                {isDone && (
                  <HugeiconsIcon
                    icon={Tick02Icon}
                    size={14}
                    strokeWidth={2.75}
                    className="text-[#d8ff85]"
                    aria-hidden="true"
                  />
                )}
                {isActive && (
                  <span className="anim-pulse h-2 w-2 rounded-full bg-[#0a211f]" />
                )}
              </span>
              <span>{label}</span>
            </li>
          );
        })}
      </ol>

      {/* Expandable Order details accordion */}
      <div className="mt-5 overflow-hidden rounded-[10px] border border-[var(--color-line)] bg-[var(--color-surface-muted)]">
        <button
          type="button"
          onClick={() => setDetailsOpen((prev) => !prev)}
          aria-expanded={detailsOpen}
          className="flex w-full items-center justify-between px-4 py-3 text-left text-[14px] font-semibold text-[var(--color-ink)] hover:bg-[var(--color-surface-subtle)]"
        >
          <span>Order details</span>
          <HugeiconsIcon
            icon={ArrowDown01Icon}
            size={16}
            strokeWidth={1.85}
            className={`text-[var(--color-sub)] transition-transform duration-150 ${
              detailsOpen ? 'rotate-180' : ''
            }`}
            aria-hidden="true"
          />
        </button>

        {detailsOpen && (
          <div className="space-y-3 border-t border-[var(--color-hairline)] bg-white px-4 py-3.5 text-[13.5px]">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[12px] text-[var(--color-faint)]">Receipt email</p>
                <p className="truncate font-medium text-[var(--color-ink)]">{email}</p>
              </div>
              <button
                type="button"
                onClick={onBack}
                className="shrink-0 text-[12.5px] font-medium text-[var(--color-accent)] underline underline-offset-2"
              >
                Change
              </button>
            </div>

            <div className="min-w-0">
              <p className="text-[12px] text-[var(--color-faint)]">Delivering to</p>
              <p className="font-medium text-[var(--color-ink)]">{shippingAddressLine}</p>
              <p className="text-[12px] text-[var(--color-sub)]">{shippingLabel}</p>
            </div>

            <div className="min-w-0">
              <p className="text-[12px] text-[var(--color-faint)]">Invoice ID</p>
              <p className="font-mono text-[12.5px] font-medium text-[var(--color-ink)]">
                {invoiceId}
              </p>
            </div>

            <div className="space-y-2.5 border-t border-[var(--color-hairline)] pt-3">
              {items.map((item) => (
                <div key={item.id} className="flex items-center gap-3">
                  <div className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-[7px] border border-[var(--color-hairline)] bg-[var(--color-surface-muted)]">
                    {item.imageUrl ? (
                      <img
                        src={item.imageUrl}
                        alt={item.name}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                    ) : item.icon === 'jar' ? (
                      <ProductJarIcon className="h-7 w-6" />
                    ) : (
                      <ProductDropperIcon className="h-7 w-6" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold text-[var(--color-ink)]">{item.name}</p>
                    <p className="text-[12px] text-[var(--color-sub)] tabular-nums">
                      Qty {item.quantity} · {formatMoney(item.unitPriceNgn * item.quantity, currency)}
                    </p>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex items-baseline justify-between border-t border-[var(--color-hairline)] pt-2.5 text-[13.5px]">
              <span className="font-semibold text-[var(--color-ink)]">Total due</span>
              <span className="font-semibold text-[var(--color-ink)] tabular-nums">
                {amountDue} {coin.symbol}
              </span>
            </div>

            <p className="text-[12px] text-[var(--color-faint)] tabular-nums">
              Rate estimate: 1 {coin.symbol} ≈ {formatUnitRate(coin, currency)}
            </p>
          </div>
        )}
      </div>

      {/* Demo controls */}
      {DEMO_MODE && (
        <div className="mt-5 border-t border-dashed border-[rgba(10,33,31,0.16)] pt-4">
          <p className="mb-2 text-[12px] text-[var(--color-faint)]">Demo controls</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onSimulatePaid}
              disabled={confirmStep >= 1}
              className="h-8 rounded-[6px] border border-[#d4d9cd] bg-white px-3 text-[12.5px] font-medium text-[var(--color-ink)] transition-colors hover:bg-[var(--color-surface-muted)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              Payment detected
            </button>
            <button
              type="button"
              onClick={onSimulateUnderpaid}
              disabled={confirmStep >= 1}
              className="h-8 rounded-[6px] border border-[#d4d9cd] bg-white px-3 text-[12.5px] font-medium text-[var(--color-ink)] transition-colors hover:bg-[var(--color-surface-muted)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              Underpaid
            </button>
            <button
              type="button"
              onClick={onSimulateExpire}
              className="h-8 rounded-[6px] border border-[#d4d9cd] bg-white px-3 text-[12.5px] font-medium text-[var(--color-ink)] transition-colors hover:bg-[var(--color-surface-muted)]"
            >
              Expire
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
