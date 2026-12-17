/**
 * Icons (lucide-react). The menu stores an icon *name*; this file maps it to an SVG.
 */
import {
  CakeSlice, Coffee, Cookie, Croissant, GlassWater, Leaf, Milk, Sandwich, type LucideIcon, type LucideProps,
} from 'lucide-react';
import type { kvApi } from 'cdk-blocks';

export type MenuIconName = Parameters<typeof kvApi.addItem>[2];

export const MENU_ICONS: Record<MenuIconName, LucideIcon> = {
  coffee: Coffee,
  milk: Milk,
  ice: GlassWater,
  tea: Leaf,
  croissant: Croissant,
  cake: CakeSlice,
  cookie: Cookie,
  sandwich: Sandwich,
};

/** Draws a menu item's icon; falls back to a cup for data saved before icons existed. */
export function MenuIcon({ name, ...props }: { name: string | undefined } & LucideProps) {
  const Icon = MENU_ICONS[name as MenuIconName] ?? Coffee;
  return <Icon aria-hidden {...props} />;
}
