/**
 * themeTokens.js — the per-user theme model (pure; see tests/themeTokens.test.mjs).
 * ----------------------------------------------------------------------------
 * The app is already built on CSS custom properties (styles/scss/sanonode-theme.scss:
 * --brand-primary, --sidebar-bg, --page-bg, --card-bg, --action-primary …).
 * A "theme" is therefore just a small set of colour overrides for those
 * properties. Applying one is `document.documentElement.style.setProperty(...)`
 * — no stylesheet rebuild, instant, and trivially reversible. That is what
 * makes the real-time preview possible.
 *
 * Stored shape (what goes to the API as JSON and comes back):
 *   { "version": 1, "colors": { "primary": "#d6531b", "sidebar": "#123f35", … } }
 * Only the keys in TOKENS are accepted; anything else is dropped on read.
 */

export const THEME_VERSION = 1

/** key → { label, group, css: the custom properties this colour drives } */
export const TOKENS = Object.freeze([
  { key: 'primary', label: 'Primary', group: 'Brand', hint: 'Buttons, links, active states', css: ['--brand-primary', '--action-primary', '--bs-primary', '--bs-link-color'] },
  { key: 'primaryHover', label: 'Primary (hover)', group: 'Brand', hint: 'Pressed / hovered primary buttons', css: ['--action-primary-hover'] },
  { key: 'secondary', label: 'Secondary', group: 'Brand', hint: 'Secondary text on brand surfaces, links on hover', css: ['--brand-primary-text', '--bs-link-hover-color'] },
  { key: 'accent', label: 'Accent (soft)', group: 'Brand', hint: 'Soft highlight behind active menu items and badges', css: ['--brand-primary-soft', '--bs-primary-bg-subtle', '--hk-menu-item-active-bg'] },

  { key: 'sidebar', label: 'Sidebar', group: 'Sidebar', hint: 'Left navigation background', css: ['--sidebar-bg', '--hk-menu-bg', '--hk-menu-border'] },
  { key: 'sidebarText', label: 'Sidebar text', group: 'Sidebar', hint: 'Menu labels and icons', css: ['--sidebar-text', '--hk-menu-text', '--hk-menu-icon-color'] },
  { key: 'sidebarHover', label: 'Sidebar hover', group: 'Sidebar', hint: 'Menu item under the pointer', css: ['--sidebar-hover-bg'] },

  { key: 'page', label: 'Page background', group: 'Surfaces', hint: 'Behind every card', css: ['--page-bg', '--bs-body-bg', '--hk-bg-secondary'] },
  { key: 'card', label: 'Cards & header', group: 'Surfaces', hint: 'Cards, dialogs, the top bar', css: ['--card-bg', '--header-bg', '--hk-bg-primary'] },
  { key: 'border', label: 'Borders', group: 'Surfaces', hint: 'Card and control outlines', css: ['--card-border', '--bs-border-color', '--hk-border-primary', '--hk-border-tertiary'] },

  { key: 'text', label: 'Text', group: 'Text', hint: 'Headings and body copy', css: ['--text-primary', '--bs-body-color', '--hk-text-primary'] },
  { key: 'textMuted', label: 'Muted text', group: 'Text', hint: 'Hints, captions, secondary labels', css: ['--text-secondary', '--hk-text-secondary'] }
])

export const TOKEN_KEYS = Object.freeze(TOKENS.map(token => token.key))
export const TOKEN_GROUPS = Object.freeze([...new Set(TOKENS.map(token => token.group))])

/** The shipped SanoNode palette — exactly the values in sanonode-theme.scss. */
export const DEFAULT_THEME = Object.freeze({
  version: THEME_VERSION,
  colors: Object.freeze({
    primary: '#d6531b',
    primaryHover: '#b94312',
    secondary: '#176452',
    accent: '#e3f1ec',
    sidebar: '#123f35',
    sidebarText: '#d9eee8',
    sidebarHover: '#1b5a4d',
    page: '#f5f1ea',
    card: '#fffdfc',
    border: '#e5ded4',
    text: '#163f38',
    textMuted: '#66756f'
  })
})

/** Starting points a user can pick and then tweak. */
export const PRESETS = Object.freeze([
  { id: 'sanonode', name: 'SanoNode (default)', colors: DEFAULT_THEME.colors },
  { id: 'ocean', name: 'Ocean', colors: { ...DEFAULT_THEME.colors, primary: '#1d6fa5', primaryHover: '#165781', secondary: '#0f4c75', accent: '#e1eff8', sidebar: '#0f2f45', sidebarText: '#d6e8f5', sidebarHover: '#174766' } },
  { id: 'forest', name: 'Forest', colors: { ...DEFAULT_THEME.colors, primary: '#2f7d4f', primaryHover: '#25633f', secondary: '#1f5a3a', accent: '#e3f3e9', sidebar: '#153426', sidebarText: '#d8eadf', sidebarHover: '#1f4a36' } },
  { id: 'plum', name: 'Plum', colors: { ...DEFAULT_THEME.colors, primary: '#7a3fb0', primaryHover: '#62328e', secondary: '#4b2a6b', accent: '#efe6f8', sidebar: '#2b1a3d', sidebarText: '#e6dbf2', sidebarHover: '#3d2756' } },
  { id: 'slate', name: 'Slate', colors: { ...DEFAULT_THEME.colors, primary: '#3b4a5a', primaryHover: '#2b3744', secondary: '#1f2a36', accent: '#e8ecf0', sidebar: '#1c232b', sidebarText: '#dbe2e9', sidebarHover: '#2a343f', page: '#f3f4f6', card: '#ffffff', border: '#dfe3e8', text: '#1f2a36', textMuted: '#667085' } }
])

/* ------------------------------- colours ---------------------------------- */

export const isHex = value => /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(String(value ?? '').trim())

/** '#abc' / 'ABC' / ' #aabbcc ' → '#aabbcc'; anything else → '' */
export function normalizeHex(value) {
  let text = String(value ?? '').trim().toLowerCase()
  if (text && !text.startsWith('#')) text = `#${text}`
  if (!isHex(text)) return ''
  if (text.length === 4) text = `#${text[1]}${text[1]}${text[2]}${text[2]}${text[3]}${text[3]}`
  return text
}

export function hexToRgb(hex) {
  const clean = normalizeHex(hex)
  if (!clean) return null
  return { r: parseInt(clean.slice(1, 3), 16), g: parseInt(clean.slice(3, 5), 16), b: parseInt(clean.slice(5, 7), 16) }
}

export const rgbTriple = hex => {
  const rgb = hexToRgb(hex)
  return rgb ? `${rgb.r}, ${rgb.g}, ${rgb.b}` : ''
}

/** Darken by `amount` (0–1) — used to derive a hover shade when the user only picks a primary. */
export function shade(hex, amount = 0.15) {
  const rgb = hexToRgb(hex)
  if (!rgb) return ''
  const f = channel => Math.max(0, Math.min(255, Math.round(channel * (1 - amount))))
  return `#${[f(rgb.r), f(rgb.g), f(rgb.b)].map(n => n.toString(16).padStart(2, '0')).join('')}`
}

/** WCAG relative luminance → pick white or near-black text for a background. */
export function contrastText(hex) {
  const rgb = hexToRgb(hex)
  if (!rgb) return '#ffffff'
  const lin = c => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  const L = 0.2126 * lin(rgb.r) + 0.7152 * lin(rgb.g) + 0.0722 * lin(rgb.b)
  return L > 0.45 ? '#1f2a28' : '#ffffff'
}

/** Contrast ratio between two colours (1–21). */
export function contrastRatio(a, b) {
  const lum = hex => {
    const rgb = hexToRgb(hex)
    if (!rgb) return 0
    const lin = c => {
      const s = c / 255
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
    }
    return 0.2126 * lin(rgb.r) + 0.7152 * lin(rgb.g) + 0.0722 * lin(rgb.b)
  }
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

/* --------------------------------- model ---------------------------------- */

/** Anything from the API / storage → a complete, valid theme (unknown keys dropped, bad colours defaulted). */
export function sanitizeTheme(raw) {
  let value = raw
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value)
    } catch {
      value = null
    }
  }
  const colors = value && typeof value === 'object' ? value.colors || value : {}
  const out = {}
  for (const key of TOKEN_KEYS) out[key] = normalizeHex(colors?.[key]) || DEFAULT_THEME.colors[key]
  return { version: THEME_VERSION, colors: out }
}

export const isDefaultTheme = theme => TOKEN_KEYS.every(key => normalizeHex(theme?.colors?.[key]) === DEFAULT_THEME.colors[key])

export const sameTheme = (a, b) => TOKEN_KEYS.every(key => normalizeHex(a?.colors?.[key]) === normalizeHex(b?.colors?.[key]))

/** What goes over the wire: compact JSON, only our keys. */
export const serializeTheme = theme => JSON.stringify(sanitizeTheme(theme))

/** Problems worth telling the user about before they save. */
export function themeWarnings(theme) {
  const c = sanitizeTheme(theme).colors
  const warnings = []
  if (contrastRatio(c.primary, '#ffffff') < 3) warnings.push('White text on the primary colour will be hard to read — pick a darker primary.')
  if (contrastRatio(c.sidebarText, c.sidebar) < 4.5) warnings.push('Sidebar text does not stand out enough from the sidebar background.')
  if (contrastRatio(c.text, c.card) < 4.5) warnings.push('Body text does not stand out enough from the card background.')
  if (contrastRatio(c.text, c.page) < 4.5) warnings.push('Body text does not stand out enough from the page background.')
  return warnings
}

/* --------------------------------- apply ---------------------------------- */

/** The CSS custom properties a theme sets (also handy for the preview swatches). */
export function cssVariablesFor(theme) {
  const c = sanitizeTheme(theme).colors
  const vars = {}
  for (const token of TOKENS) for (const name of token.css) vars[name] = c[token.key]
  vars['--bs-primary-rgb'] = rgbTriple(c.primary)
  vars['--bs-body-color-rgb'] = rgbTriple(c.text)
  vars['--hk-menu-item-active-text'] = c.secondary
  vars['--action-border'] = shade(c.primary, -0.35) || c.primary // a lighter outline tone
  vars['--hk-bg-hover'] = c.accent
  return vars
}

const APPLIED = '__snThemeVars'

/** Write a theme onto <html>. Idempotent; call again with a new theme to replace. */
export function applyTheme(theme, root = typeof document !== 'undefined' ? document.documentElement : null) {
  if (!root) return
  clearTheme(root)
  const vars = cssVariablesFor(theme)
  for (const [name, value] of Object.entries(vars)) if (value) root.style.setProperty(name, value)
  root[APPLIED] = Object.keys(vars)
  root.setAttribute('data-sn-theme', isDefaultTheme(theme) ? 'default' : 'custom')
}

/** Remove every property applyTheme set — the stylesheet defaults show through again. */
export function clearTheme(root = typeof document !== 'undefined' ? document.documentElement : null) {
  if (!root) return
  for (const name of root[APPLIED] || []) root.style.removeProperty(name)
  root[APPLIED] = []
  root.removeAttribute('data-sn-theme')
}
