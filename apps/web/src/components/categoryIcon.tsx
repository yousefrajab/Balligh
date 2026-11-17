/**
 * The icon of a problem category (its `icon` field: a Lucide name such as "trash-2"), in the category's
 * colour. A fixed map keeps the bundle small; an unknown name falls back to a neutral icon.
 */
import {
  Biohazard, Bug, CircleHelp, Construction, Droplets, Flame, GlassWater, Lightbulb, type LucideIcon, Recycle, Siren,
  Trash2, TreePine, TriangleAlert, Waves, Wind, Zap,
} from 'lucide-react';
import { createElement } from 'react';
import { cx } from './ui';

const ICONS: Record<string, LucideIcon> = {
  'trash-2': Trash2, droplets: Droplets, waves: Waves, biohazard: Biohazard, construction: Construction, zap: Zap,
  'glass-water': GlassWater, bug: Bug, 'circle-help': CircleHelp, flame: Flame, lightbulb: Lightbulb, recycle: Recycle,
  siren: Siren, 'tree-pine': TreePine, 'triangle-alert': TriangleAlert, wind: Wind,
};

export const categoryIconOf = (name?: string | null) => (name && ICONS[name]) || CircleHelp;

/** A rounded tile with the icon on a soft tint of the category colour. */
export function CategoryIcon({ icon, color, size = 'md', className }: { icon?: string | null; color: string; size?: 'sm' | 'md' | 'lg'; className?: string }) {
  const box = { sm: 'size-6 rounded-md', md: 'size-9 rounded-lg', lg: 'size-12 rounded-xl' }[size];
  const glyph = { sm: 'size-3.5', md: 'size-[18px]', lg: 'size-6' }[size];
  return (
    <span className={cx('inline-flex shrink-0 items-center justify-center', box, className)}
      style={{ background: `color-mix(in srgb, ${color} 14%, transparent)`, color }} aria-hidden>
      {createElement(categoryIconOf(icon), { className: glyph, strokeWidth: 2.2 })}
    </span>
  );
}
