/**
 * Normalizes a user-supplied WebGUI or management URL into a safe external href.
 * Returns null if empty or using an unsafe protocol.
 */
export function toExternalHref(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (trimmed.includes('://')) {
    if (lower.startsWith('http://') || lower.startsWith('https://')) {
      return trimmed;
    }
    return null;
  }
  const firstPart = lower.split('/')[0];
  if (
    firstPart.startsWith('javascript:') ||
    firstPart.startsWith('data:') ||
    firstPart.startsWith('vbscript:') ||
    firstPart.startsWith('file:')
  ) {
    return null;
  }
  return `http://${trimmed}`;
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    return true;
  } catch {
    return false;
  }
}
