import { useMemo } from 'react';
import QRCode from 'qrcode';

interface QrCodeSvgProps {
  value: string;
  size?: number;
  darkColor?: string;
  lightColor?: string;
  label?: string;
  className?: string;
  testId?: string;
}

/**
 * Synchronous, zero-flicker ISO/IEC 18004 scannable QR Code SVG renderer.
 * Uses qrcode's matrix generator and renders a single crisp SVG path (no raw HTML injection).
 */
export function QrCodeSvg({
  value,
  size = 160,
  darkColor = '#0A0A0C',
  lightColor = '#F8F5F0',
  label = 'Scannable QR Code',
  className = '',
  testId,
}: QrCodeSvgProps) {
  const { pathData, viewBoxSize } = useMemo(() => {
    const safeVal = value.trim() || 'https://portal.yourhotel.com';
    const qr = QRCode.create(safeVal, { errorCorrectionLevel: 'M' });
    const count = qr.modules.size;
    const quietZone = 2;
    const total = count + quietZone * 2;
    const segments: string[] = [];

    for (let row = 0; row < count; row++) {
      for (let col = 0; col < count; col++) {
        if (qr.modules.get(row, col)) {
          const x = col + quietZone;
          const y = row + quietZone;
          segments.push(`M${x} ${y}h1v1h-1z`);
        }
      }
    }

    return { pathData: segments.join(''), viewBoxSize: total };
  }, [value]);

  return (
    <svg
      role="img"
      aria-label={label}
      data-testid={testId}
      width={size}
      height={size}
      viewBox={`0 0 ${viewBoxSize} ${viewBoxSize}`}
      shapeRendering="crispEdges"
      className={className}
    >
      <rect width={viewBoxSize} height={viewBoxSize} fill={lightColor} />
      <path d={pathData} fill={darkColor} />
    </svg>
  );
}
