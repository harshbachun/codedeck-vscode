// Prototype variants: genuinely different designs of one interface piece, each diverging on a named
// axis (emilkowalski/skills: prototype). The dashboard implements each variant in CSS keyed by a data
// attribute on <html> (`data-ds-<group>="<variant>"`), so every variant is the real, working app and
// switching is instant. The first variant of every group is the original design.

export interface VariantDef {
  id: string;
  name: string;
  /** The axis this variant explores, in a phrase. */
  axis: string;
  /** When it is the right choice. */
  wins: string;
  /** What it costs. */
  cost: string;
}

export interface VariantGroupDef {
  id: string;
  name: string;
  /** Component the group restyles (selected on the canvas when the group is opened). */
  component: string;
  variants: readonly VariantDef[];
}

export const VARIANT_GROUPS: readonly VariantGroupDef[] = [
  {
    id: 'nav', name: 'Navigation', component: 'nav', variants: [
      { id: 'tabs', name: 'Top tabs', axis: 'Original: a segmented tab ribbon under the top bar', wins: 'Four equal destinations, labels always visible', cost: 'Uses a full-width strip above the content' },
      { id: 'sidebar', name: 'Sidebar', axis: 'Layout: a vertical list beside the panel content', wins: 'Labels stay readable and the list can grow', cost: 'Takes about 150px of panel width' },
      { id: 'rail', name: 'Floating rail', axis: 'Density and material: an icon rail floating on glass', wins: 'Maximum room for forms; feels like an iPad app', cost: 'Icons must be learned; labels only on the active item' },
      { id: 'toolbar', name: 'Contextual toolbar', axis: 'Interaction model: a compact toolbar at the bottom, in thumb reach', wins: 'One-handed use while holding the tablet', cost: 'Sits next to the output drawer; less discoverable at the top' },
    ],
  },
  {
    id: 'buttons', name: 'Buttons', component: 'btn', variants: [
      { id: 'original', name: 'Original', axis: 'Original: bordered fills', wins: 'Familiar, high affordance', cost: 'Visually heavy next to cards' },
      { id: 'native', name: 'Native', axis: 'Personality: iPadOS tinted fills, no borders', wins: 'Clear hierarchy (filled primary, tinted secondary)', cost: 'Tinted buttons need a strong accent colour' },
      { id: 'minimal', name: 'Minimal', axis: 'Restraint: text buttons, only the primary is filled', wins: 'Quiet daily-use tool; the primary action stands out', cost: 'Secondary actions read less like buttons' },
      { id: 'translucent', name: 'Translucent', axis: 'Material: glass buttons with a bright top edge', wins: 'Matches a Liquid Glass theme over a gradient', cost: 'Lower contrast over busy backgrounds; costs a backdrop blur' },
    ],
  },
  {
    id: 'topbar', name: 'Top bar', component: 'topbar', variants: [
      { id: 'original', name: 'Original', axis: 'Original: opaque bar with a separator', wins: 'Clear structure', cost: 'Uses a fixed strip' },
      { id: 'floating', name: 'Floating capsule', axis: 'Material: a translucent capsule inset from the edges', wins: 'Feels light; content shows around it', cost: 'Slightly less room for long file names' },
      { id: 'minimal', name: 'Inline header', axis: 'Density: no bar, title text on the background', wins: 'Most vertical space for code', cost: 'Weaker separation between status and content' },
    ],
  },
  {
    id: 'cards', name: 'Cards', component: 'card', variants: [
      { id: 'original', name: 'Bordered', axis: 'Original: hairline border on a surface', wins: 'Works on any background', cost: 'Borders add visual noise when cards stack' },
      { id: 'grouped', name: 'Grouped inset', axis: 'Familiarity: iPadOS grouped list, no border, larger radius', wins: 'Reads as native settings-style groups', cost: 'Needs contrast between background and surface' },
      { id: 'elevated', name: 'Elevated', axis: 'Depth: a soft semi-transparent shadow instead of a border', wins: 'Clear layering without hard lines', cost: 'Shadows are subtle on very dark backgrounds' },
    ],
  },
];

export const VARIANT_GROUP_BY_ID: ReadonlyMap<string, VariantGroupDef> = /* @__PURE__ */ new Map(VARIANT_GROUPS.map((g) => [g.id, g]));

/** Default (original) variant of a group. */
export function originalVariant(groupId: string): string {
  return VARIANT_GROUP_BY_ID.get(groupId)?.variants[0]?.id ?? '';
}

/** Tabs of the control panel, in their original order; `layout.tabOrder` is a permutation of these. */
export const TAB_IDS = ['structures', 'statements', 'edit', 'run'] as const;
export type TabId = (typeof TAB_IDS)[number];
export const CODE_SIDES = ['left', 'right'] as const;
export type CodeSide = (typeof CODE_SIDES)[number];
