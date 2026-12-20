import { useEffect, useRef, useState } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import { Cancel01Icon } from '@hugeicons/core-free-icons';
import { PolicyType } from '../data/checkoutData';
import { legalDocuments, type LegalDocumentData } from '../data/legalDocuments';

interface PolicyModalProps {
  policy: PolicyType | null;
  onClose: () => void;
}

const POLICY_MAP: Record<PolicyType, LegalDocumentData> = {
  privacy: legalDocuments.privacy,
  terms: legalDocuments.terms,
  returns: legalDocuments.refund,
};

const CLOSE_DELAY_MS = 180;
const SWIPE_DISMISS_PX = 90;

export function PolicyModal({ policy, onClose }: PolicyModalProps) {
  const [renderedPolicy, setRenderedPolicy] = useState<PolicyType | null>(policy);
  const [state, setState] = useState<'open' | 'closing'>('open');
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const dragStartY = useRef<number | null>(null);
  const closeTimer = useRef<number | null>(null);

  useEffect(() => {
    if (closeTimer.current) {
      window.clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }

    if (policy) {
      setRenderedPolicy(policy);
      setState('open');
      setDragOffsetY(0);
    } else if (renderedPolicy) {
      setState('closing');
      closeTimer.current = window.setTimeout(() => {
        setRenderedPolicy(null);
        setDragOffsetY(0);
        closeTimer.current = null;
      }, CLOSE_DELAY_MS);
    }

    return () => {
      if (closeTimer.current) {
        window.clearTimeout(closeTimer.current);
        closeTimer.current = null;
      }
    };
  }, [policy, renderedPolicy]);

  useEffect(() => {
    if (!renderedPolicy) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [renderedPolicy, onClose]);

  if (!renderedPolicy) return null;

  const content = POLICY_MAP[renderedPolicy];

  const handleDragStart = (clientY: number) => {
    if (window.innerWidth >= 768) return;
    dragStartY.current = clientY;
  };

  const handleDragMove = (clientY: number) => {
    if (dragStartY.current === null) return;
    const delta = Math.max(0, clientY - dragStartY.current);
    setDragOffsetY(delta);
  };

  const handleDragEnd = () => {
    if (dragStartY.current === null) return;
    const shouldClose = dragOffsetY > SWIPE_DISMISS_PX;
    dragStartY.current = null;
    if (shouldClose) {
      onClose();
    } else {
      setDragOffsetY(0);
    }
  };

  return (
    <div
      data-state={state}
      className="policy-overlay fixed inset-0 z-50 flex items-end justify-center bg-[#0a211f]/45 p-0 backdrop-blur-[2px] md:items-center md:p-6"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="policy-modal-title"
    >
      <div
        data-state={state}
        style={
          dragOffsetY > 0
            ? { transform: `translateY(${dragOffsetY}px)`, transition: 'none' }
            : undefined
        }
        className="policy-surface flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-[16px] border border-b-0 border-[var(--color-line)] bg-white shadow-[0_-16px_44px_-12px_rgba(10,33,31,0.28)] md:max-h-[82vh] md:max-w-[680px] md:rounded-[12px] md:border-b md:shadow-[0_24px_48px_-16px_rgba(10,33,31,0.3)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile bottom-sheet grab handle + swipeable header */}
        <div
          className="shrink-0 touch-none border-b border-[var(--color-hairline)] bg-white select-none md:touch-auto md:select-text"
          onTouchStart={(e) => handleDragStart(e.touches[0].clientY)}
          onTouchMove={(e) => handleDragMove(e.touches[0].clientY)}
          onTouchEnd={handleDragEnd}
          onTouchCancel={handleDragEnd}
        >
          <div className="flex justify-center pt-2.5 pb-1 md:hidden" aria-hidden="true">
            <span className="h-1 w-10 rounded-full bg-[#cdd3c6]" />
          </div>

          <div className="flex items-start justify-between gap-4 px-5 pt-2 pb-4 md:px-6 md:py-5">
            <div className="min-w-0">
              <p className="text-[11.5px] font-medium tracking-[0.02em] text-[var(--color-faint)]">
                {content.eyebrow}
              </p>
              <h2
                id="policy-modal-title"
                className="mt-0.5 text-[18px] font-semibold tracking-[-0.02em] text-[var(--color-ink)] md:text-[20px]"
              >
                {content.title}
              </h2>
              <p className="mt-1 text-[12px] text-[var(--color-faint)]">
                Last updated {content.updated}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-[6px] text-[var(--color-sub)] transition-colors hover:bg-[var(--color-surface-subtle)] hover:text-[var(--color-ink)]"
            >
              <HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={1.85} aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Scrollable Plexy legal page content */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5 md:px-6 md:py-6">
          <p className="text-[13.5px] leading-[1.65] text-[var(--color-sub)] md:text-[14px]">
            {content.intro}
          </p>

          <div className="mt-6 space-y-6">
            {content.sections.map((section) => (
              <section
                key={section.title}
                className="border-t border-[var(--color-hairline)] pt-5 first:border-t-0 first:pt-0"
              >
                <h3 className="text-[14.5px] font-semibold tracking-[-0.01em] text-[var(--color-ink)] md:text-[15px]">
                  {section.title}
                </h3>
                <div className="mt-2 space-y-2.5">
                  {section.paragraphs.map((paragraph, idx) => (
                    <p
                      key={idx}
                      className="text-[13.5px] leading-[1.65] text-[var(--color-sub)] md:text-[14px]"
                    >
                      {paragraph}
                    </p>
                  ))}
                </div>
                {section.bullets && section.bullets.length > 0 && (
                  <ul className="mt-2.5 list-disc space-y-1.5 pl-5 text-[13.5px] leading-[1.6] text-[var(--color-sub)] md:text-[14px]">
                    {section.bullets.map((bullet, idx) => (
                      <li key={idx}>{bullet}</li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
          </div>
        </div>

        {/* Pinned footer with support email & close button */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-[var(--color-hairline)] bg-[var(--color-surface-muted)] px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:px-6 md:py-3.5">
          <a
            href="mailto:support@pexly.app"
            className="text-[12.5px] font-medium text-[var(--color-sub)] underline decoration-[#b7c1ad] underline-offset-4 transition-colors hover:text-[var(--color-ink)]"
          >
            support@pexly.app
          </a>
          <button
            type="button"
            onClick={onClose}
            className="btn-primary h-9 px-5 text-[13.5px]"
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}
