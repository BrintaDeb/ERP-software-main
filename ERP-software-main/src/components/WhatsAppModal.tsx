import { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, MessageCircle, X } from 'lucide-react';
import { useAurestaStore } from '../store/useAurestaStore';
import { buildWhatsAppUrl } from '../utils/hotelLogic';

export function WhatsAppModal() {
  const { whatsappModal, closeWhatsAppModal, recordWhatsAppDispatch } = useAurestaStore();
  const [copied, setCopied] = useState(false);
  const [dispatched, setDispatched] = useState(false);

  useEffect(() => {
    if (!whatsappModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeWhatsAppModal();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [whatsappModal, closeWhatsAppModal]);

  if (!whatsappModal) return null;

  const waUrl = buildWhatsAppUrl(whatsappModal.recipientPhone, whatsappModal.message);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(whatsappModal.message);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const handleDispatchClick = () => {
    recordWhatsAppDispatch(whatsappModal);
    setDispatched(true);
    window.setTimeout(() => setDispatched(false), 2500);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wa-modal-title"
      onClick={closeWhatsAppModal}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[92dvh] overflow-y-auto bg-[#141416] border border-[#C8A24A]/30 text-[#F8F5F0] shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#C8A24A]/20 bg-[#0A0A0B]">
          <div className="flex items-center gap-3">
            <MessageCircle className="w-5 h-5 text-[#C8A24A]" aria-hidden="true" />
            <div>
              <h3 id="wa-modal-title" className="font-serif text-xl tracking-wide text-[#F8F5F0]">
                {whatsappModal.title}
              </h3>
              <p className="text-xs text-[#F8F5F0]/60 tabular-nums">
                To: {whatsappModal.recipientName} · {whatsappModal.recipientPhone}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeWhatsAppModal}
            aria-label="Close WhatsApp preview"
            className="p-2 text-[#F8F5F0]/60 hover:text-[#F8F5F0] transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Simulated WhatsApp message preview */}
        <div className="p-6 bg-[#0E1311]">
          <div className="text-xs text-[#C8A24A] tracking-[0.18em] uppercase mb-3">
            Live WhatsApp Dispatch Preview
          </div>
          <div className="bg-[#162720] border border-emerald-500/20 p-4 text-sm text-[#E9EDEF] whitespace-pre-wrap font-mono leading-relaxed max-h-72 overflow-y-auto">
            {whatsappModal.message}
          </div>
          {dispatched && (
            <p className="mt-3 text-xs text-emerald-400">
              Logged in ERP Live Event Feed &amp; WhatsApp Dispatch History.
            </p>
          )}
        </div>

        {/* Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-t border-[#C8A24A]/20 bg-[#0A0A0B]">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium tracking-wider uppercase border border-[#C8A24A]/35 text-[#F8F5F0] hover:bg-[#C8A24A]/10 transition-colors whitespace-nowrap"
          >
            {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
            {copied ? 'Copied Message' : 'Copy Text'}
          </button>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={handleDispatchClick}
              className="px-4 py-2.5 text-xs font-medium tracking-wider uppercase border border-[#C8A24A]/40 text-[#C8A24A] hover:bg-[#C8A24A]/15 transition-colors whitespace-nowrap"
            >
              Log &amp; Queue Alert
            </button>
            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={handleDispatchClick}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold tracking-wider uppercase bg-[#C8A24A] text-[#0A0A0B] hover:bg-[#A88332] transition-colors whitespace-nowrap"
            >
              Open in WhatsApp
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
