const DARK_TEXT = '#0f172a';
const LIGHT_TEXT = '#ffffff';
// Relative luminance of #0f172a
const DARK_TEXT_LUMINANCE = 0.008;

function parseRgb(color: string): [number, number, number] | null {
  const trimmed = color.trim();
  const hexMatch = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(trimmed);
  if (hexMatch) {
    const raw = hexMatch[1];
    if (raw.length === 3) {
      return [
        parseInt(raw[0] + raw[0], 16),
        parseInt(raw[1] + raw[1], 16),
        parseInt(raw[2] + raw[2], 16),
      ];
    }
    return [
      parseInt(raw.slice(0, 2), 16),
      parseInt(raw.slice(2, 4), 16),
      parseInt(raw.slice(4, 6), 16),
    ];
  }

  const rgbMatch = /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/i.exec(trimmed);
  if (rgbMatch) {
    return [
      Math.min(255, Number(rgbMatch[1])),
      Math.min(255, Number(rgbMatch[2])),
      Math.min(255, Number(rgbMatch[3])),
    ];
  }

  return null;
}

function linearizeChannel(channel255: number): number {
  const srgb = channel255 / 255;
  return srgb <= 0.03928 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
}

/**
 * Picks a high-contrast foreground color (#0f172a or #ffffff) for text
 * rendered on top of the given background color using WCAG 2.1 luminance.
 */
export function getContrastTextColor(bgColor?: string | null): '#0f172a' | '#ffffff' {
  if (!bgColor) return LIGHT_TEXT;
  const rgb = parseRgb(bgColor);
  if (!rgb) return LIGHT_TEXT;

  const [r, g, b] = rgb;
  const luminance =
    0.2126 * linearizeChannel(r) +
    0.7152 * linearizeChannel(g) +
    0.0722 * linearizeChannel(b);

  const contrastWithWhite = (1.0 + 0.05) / (luminance + 0.05);
  const contrastWithDark = (luminance + 0.05) / (DARK_TEXT_LUMINANCE + 0.05);

  return contrastWithDark > contrastWithWhite ? DARK_TEXT : LIGHT_TEXT;
}
