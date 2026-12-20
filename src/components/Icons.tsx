import { useState } from 'react';

const LOCAL_LOGO_MAP: Record<string, string> = {
  BTC: '/logos/bitcoin-btc-logo.svg',
  ETH: '/logos/ethereum-eth-logo.svg',
  SOL: '/logos/solana-sol-logo.svg',
  USDT: '/logos/tether-usdt-logo.svg',
  USDC: '/logos/usd-coin-usdc-logo.svg',
  BNB: '/logos/binance-coin-bnb-logo.svg',
  ARB: '/logos/arbitrum-arb-logo.svg',
  OP: '/logos/optimism-ethereum-op-logo.svg',
  POL: '/logos/polygon-matic-logo.svg',
  MATIC: '/logos/polygon-matic-logo.svg',
};

export function PlexyBrandMark({ className = 'h-7 w-auto' }: { className?: string }) {
  return (
    <img
      src="/logos/pexly-logo.svg"
      alt="Pexly"
      width={1985}
      height={463}
      referrerPolicy="no-referrer"
      className={`${className} block object-contain`}
    />
  );
}

export function ProductJarIcon({ className = 'w-9 h-10' }: { className?: string }) {
  return (
    <svg viewBox="0 0 34 40" className={className} aria-hidden="true">
      <rect x="5" y="9" width="24" height="28" rx="5" fill="#7a5233" />
      <rect x="6" y="10" width="6" height="26" rx="2" fill="#8f6240" opacity="0.5" />
      <rect x="3" y="2" width="28" height="9" rx="2.5" fill="#222725" />
      <rect x="9" y="17" width="16" height="12" rx="2" fill="#f3e6d3" />
      <path d="M12.5 22h9" stroke="#7a5233" strokeWidth="1.5" strokeLinecap="round" />
      <path d="M14 25.5h6" stroke="#7a5233" strokeWidth="1.2" strokeLinecap="round" opacity="0.7" />
    </svg>
  );
}

export function ProductDropperIcon({ className = 'w-9 h-10' }: { className?: string }) {
  return (
    <svg viewBox="0 0 34 40" className={className} aria-hidden="true">
      <rect x="13" y="2" width="8" height="8" rx="4" fill="#222725" />
      <rect x="10" y="9" width="14" height="4" rx="1.5" fill="#3a423e" />
      <path
        d="M11 13h12l2.5 5v16a3.5 3.5 0 0 1-3.5 3.5H12A3.5 3.5 0 0 1 8.5 34V18L11 13z"
        fill="#6b4426"
      />
      <rect x="10" y="19" width="4" height="16" rx="1.5" fill="#8f6240" opacity="0.45" />
      <rect x="10.5" y="21" width="13" height="11" rx="1.5" fill="#eef4e4" />
      <path d="M13 25h8" stroke="#0a211f" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M14 28.5h6" stroke="#4c5b57" strokeWidth="1.1" strokeLinecap="round" />
    </svg>
  );
}

export function VisaMark({ className = 'h-5 w-auto' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 38 24"
      className={`${className} rounded-[3px] border border-[rgba(11,18,16,0.09)] bg-white`}
      aria-label="Visa"
    >
      <text
        x="19"
        y="16.2"
        textAnchor="middle"
        fontFamily="Arial, Helvetica, sans-serif"
        fontWeight="800"
        fontStyle="italic"
        fontSize="11.5"
        fill="#1434cb"
      >
        VISA
      </text>
    </svg>
  );
}

export function MastercardMark({ className = 'h-5 w-auto' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 38 24"
      className={`${className} rounded-[3px] border border-[rgba(11,18,16,0.09)] bg-white`}
      aria-label="Mastercard"
    >
      <circle cx="15" cy="12" r="6.8" fill="#eb001b" />
      <circle cx="23" cy="12" r="6.8" fill="#f79e1b" fillOpacity="0.92" />
      <path d="M19 7a6.8 6.8 0 0 1 0 10 6.8 6.8 0 0 1 0-10z" fill="#ff5f00" />
    </svg>
  );
}

export function AmexMark({ className = 'h-5 w-auto' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 38 24"
      className={`${className} rounded-[3px] border border-[rgba(11,18,16,0.09)] bg-[#1f72cd]`}
      aria-label="American Express"
    >
      <text
        x="19"
        y="15"
        textAnchor="middle"
        fontFamily="Arial, Helvetica, sans-serif"
        fontWeight="800"
        fontSize="8.2"
        letterSpacing="0.4"
        fill="#fff"
      >
        AMEX
      </text>
    </svg>
  );
}

export function GooglePayIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path
        d="M21.6 12.2c0-.6-.05-1.1-.15-1.6H12v3h5.4a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.7 3-4.3 3-6.9z"
        fill="#4285f4"
      />
      <path
        d="M12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1-2.6 0-4.8-1.7-5.6-4.1H3.1v2.5A10 10 0 0 0 12 22z"
        fill="#34a853"
      />
      <path
        d="M6.4 14c-.2-.6-.3-1.3-.3-2s.1-1.4.3-2V7.5H3.1a10 10 0 0 0 0 9z"
        fill="#fbbc04"
      />
      <path
        d="M12 5.9c1.5 0 2.8.5 3.8 1.5l2.8-2.8A10 10 0 0 0 3.1 7.5L6.4 10c.8-2.4 3-4.1 5.6-4.1z"
        fill="#ea4335"
      />
    </svg>
  );
}

export function CryptoIcon({ symbol, className = 'w-7 h-7' }: { symbol: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  const upper = symbol.toUpperCase();
  const src = LOCAL_LOGO_MAP[upper];

  if (upper === 'TRX') {
    return (
      <svg viewBox="0 0 32 32" className={`${className} shrink-0`} aria-hidden="true">
        <circle cx="16" cy="16" r="16" fill="#ef0027" />
        <path
          d="M9.5 9.5l13.4 2.4-2.1 4.1-4.8 7.5L9.5 9.5zm2.4 1.9l4.2 8.2 3.1-4.8-7.3-3.4zm8.8.8l-6.1-1.1 5.6 2.6.5-1.5zm-1.1 3.7l-2.6 4 3.9-6.1-1.3 2.1z"
          fill="#fff"
        />
      </svg>
    );
  }

  if (upper === 'LTC') {
    return (
      <svg viewBox="0 0 32 32" className={`${className} shrink-0`} aria-hidden="true">
        <circle cx="16" cy="16" r="16" fill="#345d9d" />
        <path
          d="m11.1 22.9 1.5-5.8-2 .7.6-2.1 2-.7L14.6 8h4.5l-1.8 7 1.9-.7-.6 2.1-1.9.7-.9 3.4h8.5l-.9 3.4z"
          fill="#fff"
        />
      </svg>
    );
  }

  if (!src || failed) {
    return (
      <span
        className={`${className} inline-flex shrink-0 items-center justify-center rounded-full border border-[var(--color-hairline)] bg-[var(--color-surface-muted)] text-[10px] font-bold text-[var(--color-sub)]`}
        aria-hidden="true"
      >
        {upper.slice(0, 3)}
      </span>
    );
  }

  return (
    <img
      src={src}
      alt={upper}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${className} shrink-0 object-contain`}
    />
  );
}
