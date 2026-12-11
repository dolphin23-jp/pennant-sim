/** Colours for the painted park and the figures: parse, mix and shade CSS colours. */

export type Rgb = [number, number, number];

const NAMED: Record<string, Rgb> = {
  white: [255, 255, 255],
  black: [0, 0, 0],
};

/** #rgb, #rrggbb, rgb(r g b / a) or rgb(r, g, b): the colour without its alpha. */
export function parseColor(text: string, fallback: Rgb = [128, 128, 128]): Rgb {
  const value = text.trim().toLowerCase();
  if (NAMED[value]) return NAMED[value]!;
  const hex = value.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/);
  if (hex) {
    const digits = hex[1]!;
    const full =
      digits.length === 3
        ? digits
            .split('')
            .map((digit) => digit + digit)
            .join('')
        : digits;
    return [0, 2, 4].map((at) => parseInt(full.slice(at, at + 2), 16)) as Rgb;
  }
  const rgb = value.match(/rgba?\(([^)]+)\)/);
  if (rgb) {
    const parts = rgb[1]!
      .split(/[\s,/]+/)
      .filter(Boolean)
      .slice(0, 3)
      .map(Number);
    if (parts.length === 3 && parts.every((part) => Number.isFinite(part))) return parts as Rgb;
  }
  return fallback;
}

export const css = ([r, g, b]: Rgb, alpha = 1): string =>
  alpha >= 1
    ? `rgb(${Math.round(r)} ${Math.round(g)} ${Math.round(b)})`
    : `rgb(${Math.round(r)} ${Math.round(g)} ${Math.round(b)} / ${Math.round(alpha * 1000) / 10}%)`;

export const mixRgb = (a: Rgb, b: Rgb, t: number): Rgb => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

export const shade = (color: Rgb, amount: number): Rgb =>
  amount >= 0 ? mixRgb(color, [255, 255, 255], amount) : mixRgb(color, [0, 0, 0], -amount);

export function toHsl([r, g, b]: Rgb): [number, number, number] {
  const red = r / 255;
  const green = g / 255;
  const blue = b / 255;
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const light = (max + min) / 2;
  if (max === min) return [0, 0, light];
  const delta = max - min;
  const saturation = light > 0.5 ? delta / (2 - max - min) : delta / (max + min);
  const hue =
    max === red
      ? (green - blue) / delta + (green < blue ? 6 : 0)
      : max === green
        ? (blue - red) / delta + 2
        : (red - green) / delta + 4;
  return [hue * 60, saturation, light];
}

export function fromHsl(hue: number, saturation: number, light: number): Rgb {
  const chroma = (1 - Math.abs(2 * light - 1)) * saturation;
  const h = (((hue % 360) + 360) % 360) / 60;
  const x = chroma * (1 - Math.abs((h % 2) - 1));
  const [r, g, b] =
    h < 1
      ? [chroma, x, 0]
      : h < 2
        ? [x, chroma, 0]
        : h < 3
          ? [0, chroma, x]
          : h < 4
            ? [0, x, chroma]
            : h < 5
              ? [x, 0, chroma]
              : [chroma, 0, x];
  const m = light - chroma / 2;
  return [(r + m) * 255, (g + m) * 255, (b + m) * 255];
}

/** The same hue at a set lightness and at least some saturation. */
export function withLight(color: Rgb, light: number, minSaturation = 0): Rgb {
  const [hue, saturation] = toHsl(color);
  return fromHsl(hue, Math.max(minSaturation, saturation), light);
}

/** Light enough to read on a dark ground: a dark club colour lifted. */
export function readable(color: Rgb, minLight = 0.32): Rgb {
  const [hue, saturation, light] = toHsl(color);
  return light >= minLight ? color : fromHsl(hue, saturation, minLight);
}
