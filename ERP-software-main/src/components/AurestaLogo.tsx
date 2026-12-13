interface CrestProps {
  className?: string;
  monochrome?: boolean;
  monogram?: string;
}

/**
 * White-label geometric hospitality emblem.
 * Renders a crisp architectural monogram square when a client monogram is configured,
 * or a universal minimalist spire crest.
 */
export function AurestaCrest({
  className = 'w-9 h-12',
  monochrome = false,
  monogram,
}: CrestProps) {
  if (monogram && monogram.trim().length > 0) {
    const clean = monogram.trim().toUpperCase().slice(0, 3);
    return (
      <span
        aria-hidden="true"
        className={`inline-flex items-center justify-center rounded-md font-mono font-bold tracking-tight select-none shrink-0 ${
          monochrome
            ? 'bg-[#09090B] text-white border border-[#09090B]'
            : 'bg-[#141416] text-[#E6C975] border border-[#C8A24A]/60'
        } w-7 h-7 text-[11px]`}
      >
        {clean}
      </span>
    );
  }

  const fillColor = monochrome ? '#09090B' : 'url(#hotelCrestGold)';
  const cutoutFill = monochrome ? '#FFFFFF' : '#0A0A0B';

  return (
    <svg
      viewBox="0 0 120 164"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {!monochrome && (
        <defs>
          <linearGradient
            id="hotelCrestGold"
            x1="15"
            y1="6"
            x2="105"
            y2="156"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#E6C975" />
            <stop offset="45%" stopColor="#C8A24A" />
            <stop offset="100%" stopColor="#9A7527" />
          </linearGradient>
        </defs>
      )}
      <path d="M60 6L96 42L87.5 50.5L60 23L32.5 50.5L24 42L60 6Z" fill={fillColor} />
      <path
        d="M60 28L85 53L76.5 61.5L69 54V141L60 154L51 141V54L43.5 61.5L35 53L60 28Z"
        fill={fillColor}
      />
      <path
        d="M60 41L63.5 44.5V137.5L60 142.5L56.5 137.5V44.5L60 41Z"
        fill={cutoutFill}
        fillOpacity={monochrome ? '1' : '0.88'}
      />
      <path d="M44 48L10 82L44 116V102.5L23.5 82L44 61.5V48Z" fill={fillColor} />
      <path d="M76 48L110 82L76 116V102.5L96.5 82L76 61.5V48Z" fill={fillColor} />
    </svg>
  );
}
