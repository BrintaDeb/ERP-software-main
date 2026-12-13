import { PcAppArtifactKind } from '../utils/lowEndPcAppEngine';

const DEFAULT_FILENAMES: Record<PcAppArtifactKind, string> = {
  'windows-bat': 'Launch-HotelOS-LowEndPC.bat',
  'linux-sh': 'launch-hotelos-lowend-pc.sh',
  'electron-main': 'main.js',
  'electron-package': 'package.json',
  'portable-kit': 'hotelos-lowend-pc-kit.json',
  'portable-packager': 'Package-HotelOS-Portable.ps1',
};

function parseFilenameFromHeader(header: string | null, fallback: string): string {
  if (!header) return fallback;
  const match = header.match(/filename="([^"]+)"/i);
  return match?.[1]?.trim() || fallback;
}

/**
 * Downloads a developer-approved Low-End PC deployment artifact directly from the server.
 * The server rejects (HTTP 403) unless Developer access has been granted for the hotel.
 */
export async function downloadGatedPcArtifact(params: {
  artifact: PcAppArtifactKind;
  hotelId: string;
  token: string;
  origin: string;
  softwareName?: string;
}): Promise<{ ok: true; filename: string } | { ok: false; error: string }> {
  const qs = new URLSearchParams({
    hotelId: params.hotelId,
    origin: params.origin,
  });
  if (params.softwareName) {
    qs.set('softwareName', params.softwareName);
  }

  const resp = await fetch(
    `/api/pc-app/download/${encodeURIComponent(params.artifact)}?${qs.toString()}`,
    {
      headers: {
        Authorization: `Bearer ${params.token}`,
      },
    }
  );

  if (!resp.ok) {
    let message = 'Low-End PC deployment access is locked by the Developer.';
    try {
      const data = (await resp.json()) as { error?: string };
      if (data.error) message = data.error;
    } catch {
      // ignore non-json error body
    }
    return { ok: false, error: message };
  }

  const filename = parseFilenameFromHeader(
    resp.headers.get('Content-Disposition'),
    DEFAULT_FILENAMES[params.artifact]
  );
  const blob = await resp.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
  return { ok: true, filename };
}
