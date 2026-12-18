/**
 * Icon.jsx — icon adapter
 * ============================================================================
 * The source project used `@core/components/icon` (an MUI/Remix icon wrapper).
 * This repo already depends on `react-feather`, so the same icon *meanings* are
 * mapped onto it. No new icon package is added.
 *
 * Every icon is decorative: `aria-hidden` and `focusable="false"` keep screen
 * readers from announcing a second, duplicate label next to the visible text.
 * ============================================================================
 */
import React from 'react'
import * as Feather from 'react-feather'

/** Semantic name → react-feather export. */
const ALIASES = {
  shield: 'Shield',
  grid: 'Grid',
  lock: 'Lock',
  tree: 'GitBranch',
  branch: 'GitBranch',
  leaf: 'FileText',
  file: 'FileText',
  depth: 'Layers',
  layers: 'Layers',
  alert: 'AlertTriangle',
  warning: 'AlertTriangle',
  close: 'X',
  x: 'X',
  check: 'Check',
  plus: 'Plus',
  edit: 'Edit3',
  pencil: 'Edit3',
  trash: 'Trash2',
  search: 'Search',
  chevronDown: 'ChevronDown',
  chevronRight: 'ChevronRight',
  folder: 'Folder',
  folderOpen: 'Folder',
  info: 'Info',
  users: 'Users',
  user: 'User',
  building: 'Briefcase',
  practice: 'Briefcase',
  refresh: 'RefreshCw',
  save: 'Save',
  unlink: 'Minus',
  arrowLeft: 'ArrowLeft',
  eye: 'Eye'
}

/**
 * @param {string} icon  semantic name (see ALIASES) or a raw react-feather name
 * @param {number} size  pixel size
 */
export default function Icon({ icon = 'info', size = 18, className = '', ...rest }) {
  const Component = Feather[ALIASES[icon]] || Feather[icon] || Feather.Info
  return (
    <Component
      size={size}
      strokeWidth={1.8}
      className={className}
      aria-hidden='true'
      focusable='false'
      {...rest}
    />
  )
}
