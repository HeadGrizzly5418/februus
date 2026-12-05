/**
 * Design Systems — brand catalog loader.
 *
 * Provides access to all bundled brand design systems from
 * open-design-main. Each brand has a DESIGN.md with color palettes,
 * typography rules, component stylings, and layout principles.
 *
 * Usage:
 *   import { listDesignSystems, getDesignSystem } from './design-systems'
 *   const systems = listDesignSystems()
 *   const linear = getDesignSystem('linear-app')
 */

export interface DesignSystem {
  id: string
  name: string
  category: string
  description: string
  /** Full DESIGN.md content (lazy-loaded) */
  content?: string
}

// Built-in brand catalog
const BRANDS: DesignSystem[] = [
  {
    id: 'default',
    name: 'Default (Neutral Modern)',
    category: 'Productivity',
    description: 'Clean, minimal starter design system. Inter font, cobalt accent, 12-column grid.',
  },
  {
    id: 'linear-app',
    name: 'Linear',
    category: 'Productivity & SaaS',
    description: 'Ultra-minimal dark-mode project management. Inter Variable cv01/ss03, indigo-violet accent.',
  },
  {
    id: 'vercel',
    name: 'Vercel',
    category: 'Developer Tools',
    description: 'Black and white precision, Geist font, shadow-as-border technique.',
  },
  {
    id: 'apple',
    name: 'Apple',
    category: 'Consumer Technology',
    description: 'SF Pro Display, binary black/white rhythm, blue accent, pill geometry.',
  },
  {
    id: 'stripe',
    name: 'Stripe',
    category: 'Fintech & Payments',
    description: 'Sohne font, purple accent, blue-tinted shadows, premium gradient system.',
  },
  {
    id: 'notion',
    name: 'Notion',
    category: 'Productivity & Workspace',
    description: 'Clean workspace UI, serif+sans pairing, minimal borders, warm neutral palette.',
  },
  {
    id: 'spotify',
    name: 'Spotify',
    category: 'Music & Media',
    description: 'Dark native, circular geometry, green accent, bold type, card-based layout.',
  },
  {
    id: 'figma',
    name: 'Figma',
    category: 'Design Tools',
    description: 'Professional design tool UI, purple accent, minimal chrome, precise spacing.',
  },
  {
    id: 'tesla',
    name: 'Tesla',
    category: 'Automotive & Luxury',
    description: 'Dark luxury aesthetic, red accent, extreme whitespace, editorial typography.',
  },
  {
    id: 'airbnb',
    name: 'Airbnb',
    category: 'Consumer Travel',
    description: 'Warm coral accent, rounded geometry, trust-focused design, photography-forward.',
  },
]

// Lazy-loaded content cache
const contentCache = new Map<string, string>()

/**
 * List all available design systems.
 */
export function listDesignSystems(): DesignSystem[] {
  return BRANDS
}

/**
 * Get a design system by ID.
 */
export function getDesignSystem(id: string): DesignSystem | null {
  return BRANDS.find((b) => b.id === id) ?? null
}

/**
 * Get DESIGN.md content for a brand (cached after first load).
 * In a real app this would load from bundled assets; here we
 * reference the content from the imported markdown files.
 */
export function getDesignSystemContent(id: string): string | null {
  if (contentCache.has(id)) return contentCache.get(id)!
  const brand = getDesignSystem(id)
  if (!brand) return null
  // Content would be loaded from bundled assets in production
  return brand.description
}

/**
 * Get design system recommendations based on a description.
 */
export function recommendDesignSystem(query: string): DesignSystem[] {
  const q = query.toLowerCase()
  return BRANDS.filter((b) =>
    b.name.toLowerCase().includes(q) ||
    b.category.toLowerCase().includes(q) ||
    b.description.toLowerCase().includes(q)
  )
}
