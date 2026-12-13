import { useEffect, useRef, useState } from 'react';
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
} from 'motion/react';
import { CheckCircle2, X } from 'lucide-react';
import { formatINR } from '../../utils/hotelLogic';
import { computeCounterDelta, CounterDirection } from '../../utils/billingMotion';

export const BILLING_ITEM_SPRING = {
  type: 'spring' as const,
  stiffness: 420,
  damping: 30,
  mass: 0.72,
};

export const BILLING_TAP_SPRING = {
  scale: 0.97,
  transition: { type: 'spring' as const, stiffness: 520, damping: 28 },
};

interface SpringCurrencyCounterProps {
  value: number;
  prefix?: string;
  className?: string;
  showDelta?: boolean;
  highlightOnIncrease?: string;
  highlightOnDecrease?: string;
  testId?: string;
  animateFromZero?: boolean;
}

/**
 * Zero-rerender spring-physics animated Indian Rupee currency counter using motion/react
 * useSpring + useTransform, with directional micro-spring pulse and floating delta badge.
 */
export function SpringCurrencyCounter({
  value,
  prefix = '',
  className = '',
  showDelta = false,
  highlightOnIncrease = 'text-amber-700',
  highlightOnDecrease = 'text-emerald-700',
  testId,
  animateFromZero = false,
}: SpringCurrencyCounterProps) {
  const reducedMotion = useReducedMotion();
  const safeTarget = Number.isFinite(value) ? Math.round(value) : 0;
  const initialStart = animateFromZero && !reducedMotion ? 0 : safeTarget;

  const rawValue = useMotionValue(initialStart);
  const springValue = useSpring(rawValue, {
    stiffness: 260,
    damping: 26,
    mass: 0.72,
    restDelta: 0.5,
    restSpeed: 1,
  });
  const formattedText = useTransform(
    springValue,
    (latest) => `${prefix}${formatINR(Math.round(latest))}`
  );

  const [pulseSeq, setPulseSeq] = useState(0);
  const [deltaState, setDeltaState] = useState<{
    id: number;
    label: string;
    direction: CounterDirection;
  } | null>(null);

  const prevValueRef = useRef<number>(initialStart);
  const clearDeltaRef = useRef<number | null>(null);

  useEffect(() => {
    const prev = prevValueRef.current;
    if (prev !== safeTarget) {
      const diff = computeCounterDelta(prev, safeTarget, formatINR);
      prevValueRef.current = safeTarget;

      if (reducedMotion) {
        rawValue.jump(safeTarget);
        springValue.jump(safeTarget);
      } else {
        rawValue.set(safeTarget);
        setPulseSeq((s) => s + 1);
      }

      if (showDelta && diff.formattedDelta && diff.direction !== 'none') {
        const nextId = Date.now() + Math.random();
        setDeltaState({
          id: nextId,
          label: diff.formattedDelta,
          direction: diff.direction,
        });
        if (clearDeltaRef.current) window.clearTimeout(clearDeltaRef.current);
        clearDeltaRef.current = window.setTimeout(() => {
          setDeltaState(null);
        }, 1900);
      }
    }
  }, [safeTarget, rawValue, springValue, reducedMotion, showDelta]);

  useEffect(() => {
    return () => {
      if (clearDeltaRef.current) window.clearTimeout(clearDeltaRef.current);
    };
  }, []);

  const activeAccent =
    deltaState?.direction === 'up'
      ? highlightOnIncrease
      : deltaState?.direction === 'down'
      ? highlightOnDecrease
      : '';

  return (
    <span className="relative inline-flex items-baseline gap-1.5 tabular-nums">
      <motion.span
        key={pulseSeq > 0 ? `pulse-${pulseSeq}` : 'init'}
        data-testid={testId}
        initial={pulseSeq > 0 && !reducedMotion ? { scale: 1.06, y: -1 } : false}
        animate={{ scale: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 440, damping: 22 }}
        className={`inline-block origin-right transition-colors duration-300 ${className} ${activeAccent}`}
      >
        <motion.span>{formattedText}</motion.span>
      </motion.span>

      <AnimatePresence mode="popLayout">
        {showDelta && deltaState && (
          <motion.span
            key={deltaState.id}
            data-testid={testId ? `${testId}-delta` : undefined}
            initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: 6, scale: 0.88 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -8, scale: 0.92 }}
            transition={{ type: 'spring', stiffness: 420, damping: 24 }}
            className={`font-mono text-[11px] font-semibold tracking-tight whitespace-nowrap ${
              deltaState.direction === 'down' ? 'text-emerald-700' : 'text-amber-700'
            }`}
          >
            {deltaState.label}
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  );
}

interface SpringCountBadgeProps {
  count: number;
  suffix?: string;
  className?: string;
  testId?: string;
}

/**
 * Tactile spring pop counter for cart item counts & folio line-item quantities.
 */
export function SpringCountBadge({
  count,
  suffix = '',
  className = '',
  testId,
}: SpringCountBadgeProps) {
  const reducedMotion = useReducedMotion();
  return (
    <motion.span
      key={count}
      data-testid={testId}
      initial={reducedMotion ? false : { scale: 1.24, y: -2 }}
      animate={{ scale: 1, y: 0 }}
      transition={{ type: 'spring', stiffness: 520, damping: 20 }}
      className={`inline-block tabular-nums ${className}`}
    >
      {count}
      {suffix}
    </motion.span>
  );
}

interface SettlementBannerProps {
  visible: boolean;
  title: string;
  subtitle: string;
  amount: number;
  reference?: string;
  onDismiss: () => void;
  testId?: string;
}

/**
 * Spring-animated settlement receipt banner for Room Folio checkout and POS bill settlement.
 */
export function SettlementReceiptBanner({
  visible,
  title,
  subtitle,
  amount,
  reference,
  onDismiss,
  testId,
}: SettlementBannerProps) {
  const reducedMotion = useReducedMotion();
  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          role="status"
          data-testid={testId}
          initial={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -12, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -8, scale: 0.98 }}
          transition={{ type: 'spring', stiffness: 360, damping: 26 }}
          className="bg-emerald-50 border border-emerald-300 px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs text-emerald-950 shadow-sm"
        >
          <div className="flex items-center gap-3 min-w-0">
            <motion.div
              initial={reducedMotion ? false : { scale: 0.4, rotate: -25 }}
              animate={{ scale: 1, rotate: 0 }}
              transition={{ type: 'spring', stiffness: 460, damping: 18, delay: 0.05 }}
              className="w-8 h-8 shrink-0 bg-emerald-100 border border-emerald-300 flex items-center justify-center text-emerald-800"
            >
              <CheckCircle2 className="w-4 h-4" />
            </motion.div>
            <div className="min-w-0">
              <p className="font-semibold text-emerald-950 flex flex-wrap items-center gap-2">
                <span>{title}</span>
                {reference && (
                  <span className="font-mono text-[11px] text-[#09090B]">{reference}</span>
                )}
              </p>
              <p className="text-[11px] text-emerald-800 truncate">{subtitle}</p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="text-right">
              <p className="text-[10px] uppercase tracking-[0.16em] text-emerald-800">
                Settled Total
              </p>
              <SpringCurrencyCounter
                value={amount}
                animateFromZero
                className="font-mono text-base font-bold text-emerald-900"
              />
            </div>
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Dismiss settlement confirmation"
              className="p-1.5 text-emerald-700 hover:text-emerald-950 transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
