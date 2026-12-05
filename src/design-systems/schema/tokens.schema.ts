/* ─────────────────────────────────────────────────────────────────────────
 * Design System Token Schema
 *
 * The structural contract for every brand's token system.
 * Each token belongs to one of four layers:
 *   A1-identity  — Required, IS the brand (bg, fg, accent, fonts)
 *   A1-structure — Required, structural decisions (type scale, grid)
 *   A2           — Required with fallback (spacing, radius, motion)
 *   B-slot       — Optional schema slot (aliases to sibling)
 *   C-extension  — Brand-specific, not in shared schema
 * ─────────────────────────────────────────────────────────────────── */

export type TokenLayer = "A1-identity" | "A1-structure" | "A2" | "B-slot";

export type TokenSpec = {
  readonly name: string;
  readonly layer: TokenLayer;
  readonly description: string;
  readonly fallback?: string;
  readonly aliasTo?: string;
};

export const TOKEN_SCHEMA: readonly TokenSpec[] = [
  // ─── Surface ──────────────────────────────────────────────────────
  { name: "--bg",           layer: "A1-identity",  description: "Page background — defines the brand canvas." },
  { name: "--surface",      layer: "A1-identity",  description: "Card / lifted container background." },
  { name: "--surface-warm", layer: "B-slot",       description: "Tertiary surface tier.", aliasTo: "var(--surface)" },

  // ─── Foreground ───────────────────────────────────────────────────
  { name: "--fg",     layer: "A1-identity", description: "Primary text color." },
  { name: "--fg-2",   layer: "B-slot",      description: "Secondary text tier.", aliasTo: "var(--fg)" },
  { name: "--muted",  layer: "A1-identity", description: "Subtext / captions." },
  { name: "--meta",   layer: "B-slot",      description: "Tertiary FG / metadata tier.", aliasTo: "var(--muted)" },

  // ─── Border ───────────────────────────────────────────────────────
  { name: "--border",      layer: "A1-identity", description: "Default border / card edge." },
  { name: "--border-soft", layer: "B-slot",      description: "Inner row separator.", aliasTo: "var(--border)" },

  // ─── Accent ───────────────────────────────────────────────────────
  { name: "--accent",        layer: "A1-identity", description: "Brand accent. ≤2 visible uses per screen." },
  { name: "--accent-on",     layer: "A2",          description: "FG when --accent is the bg.", fallback: "#ffffff" },
  { name: "--accent-hover",  layer: "A2",          description: "Hover state for accent bg.", fallback: "var(--accent-hover)" },
  { name: "--accent-active", layer: "A2",          description: "Active state for accent bg.", fallback: "var(--accent-active)" },

  // ─── Semantic ─────────────────────────────────────────────────────
  { name: "--success", layer: "A2", description: "Success state.", fallback: "#16a34a" },
  { name: "--warn",    layer: "A2", description: "Warning state.", fallback: "#eab308" },
  { name: "--danger",  layer: "A2", description: "Danger state.",  fallback: "#dc2626" },

  // ─── Typography — fonts ───────────────────────────────────────────
  { name: "--font-display", layer: "A1-identity", description: "Display / heading font stack." },
  { name: "--font-body",    layer: "A1-identity", description: "Body font stack." },
  { name: "--font-mono",    layer: "A2",          description: "Monospace font stack.",
    fallback: 'ui-monospace, "SF Mono", "JetBrains Mono", Menlo, Monaco, Consolas, monospace' },

  // ─── Typography — type scale ──────────────────────────────────────
  { name: "--text-xs",   layer: "A1-structure", description: "Type scale step — extra small (≈11–12px)." },
  { name: "--text-sm",   layer: "A1-structure", description: "Type scale step — small (≈12–14px)." },
  { name: "--text-base", layer: "A1-structure", description: "Type scale step — body baseline." },
  { name: "--text-lg",   layer: "A1-structure", description: "Type scale step — H3 / featured body." },
  { name: "--text-xl",   layer: "A1-structure", description: "Type scale step — H2." },
  { name: "--text-2xl",  layer: "A1-structure", description: "Type scale step — section title." },
  { name: "--text-3xl",  layer: "A1-structure", description: "Type scale step — H1." },
  { name: "--text-4xl",  layer: "A1-structure", description: "Type scale step — display / hero." },

  // ─── Typography — leading & tracking ──────────────────────────────
  { name: "--leading-body",     layer: "A1-structure", description: "Line-height for reading body." },
  { name: "--leading-tight",    layer: "A1-structure", description: "Line-height for headings." },
  { name: "--tracking-display", layer: "A1-structure", description: "Letter-spacing applied to display sizes." },

  // ─── Spacing — base scale ─────────────────────────────────────────
  { name: "--space-1",  layer: "A2", description: "Base spacing — 4px tier.",  fallback: "4px" },
  { name: "--space-2",  layer: "A2", description: "Base spacing — 8px tier.",  fallback: "8px" },
  { name: "--space-3",  layer: "A2", description: "Base spacing — 12px tier.", fallback: "12px" },
  { name: "--space-4",  layer: "A2", description: "Base spacing — 16px tier.", fallback: "16px" },
  { name: "--space-5",  layer: "A2", description: "Base spacing — 20px tier.", fallback: "20px" },
  { name: "--space-6",  layer: "A2", description: "Base spacing — 24px tier.", fallback: "24px" },
  { name: "--space-8",  layer: "A2", description: "Base spacing — 32px tier.", fallback: "32px" },
  { name: "--space-12", layer: "A2", description: "Base spacing — 48px tier.", fallback: "48px" },

  // ─── Radius ───────────────────────────────────────────────────────
  { name: "--radius-sm",   layer: "A2", description: "Small radius — buttons, inputs, chips.", fallback: "8px" },
  { name: "--radius-md",   layer: "A2", description: "Medium radius — cards, modals.",         fallback: "12px" },
  { name: "--radius-lg",   layer: "A2", description: "Large radius — featured containers.",    fallback: "16px" },
  { name: "--radius-pill", layer: "A2", description: "Pill radius — avatars, badges.",         fallback: "9999px" },

  // ─── Elevation ────────────────────────────────────────────────────
  { name: "--elev-flat",   layer: "A2", description: "No elevation.",                          fallback: "none" },
  { name: "--elev-ring",   layer: "A2", description: "Hairline ring (1px box-shadow border).", fallback: "0 0 0 1px var(--border)" },
  { name: "--elev-raised", layer: "A2", description: "Raised surface (blur or whisper).",
    fallback: "0 2px 8px rgba(0, 0, 0, 0.24)" },

  // ─── Focus ────────────────────────────────────────────────────────
  { name: "--focus-ring", layer: "A2", description: "Keyboard focus indicator.",
    fallback: "0 0 0 3px rgba(124, 92, 255, 0.3)" },

  // ─── Motion ───────────────────────────────────────────────────────
  { name: "--motion-fast",   layer: "A2", description: "Hover / micro-state duration.", fallback: "150ms" },
  { name: "--motion-base",   layer: "A2", description: "General state-change duration.", fallback: "200ms" },
  { name: "--ease-standard", layer: "A2", description: "Standard easing curve.",
    fallback: "cubic-bezier(0.2, 0, 0, 1)" },
];

export function getRequiredA1Names(): readonly string[] {
  return TOKEN_SCHEMA.filter((t) => t.layer === "A1-identity" || t.layer === "A1-structure").map((t) => t.name);
}

export function getRequiredA2Names(): readonly string[] {
  return TOKEN_SCHEMA.filter((t) => t.layer === "A2").map((t) => t.name);
}

export function getAllSchemaNames(): readonly string[] {
  return TOKEN_SCHEMA.map((t) => t.name);
}
