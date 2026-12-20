import type { CSSProperties } from 'react';

export const themes = [
  {id: 'glass', name: 'Classic Glass', detail: 'Soft light and smoky glass'},
  {id: 'colorful', name: 'Colorful', detail: 'A color for every task and list'},
  {id: 'blend', name: 'Desktop Blend', detail: 'Borderless on black wallpaper'}
] as const;

export function itemColor(item?: {colorIndex?: number}, list = false): CSSProperties {
  const hue = ((list ? 264 : 169) + (item?.colorIndex ?? 0) * 137.508) % 360;
  return {'--tone': 'hsl(' + hue.toFixed(2) + ' 89% 76%)'} as CSSProperties;
}
