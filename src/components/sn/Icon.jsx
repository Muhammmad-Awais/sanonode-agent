import * as Feather from 'react-feather'

const ALIASES = {
  calendar: 'Calendar',
  month: 'Grid',
  week: 'Columns',
  day: 'Calendar',
  list: 'List',
  chevronLeft: 'ChevronLeft',
  chevronRight: 'ChevronRight',
  plus: 'Plus',
  clock: 'Clock',
  video: 'Video',
  x: 'X',
  check: 'Check',
  trash: 'Trash2',
  calendarMinus: 'Calendar',
  calendarX: 'Calendar',
  repeat: 'Repeat',
  edit: 'Edit3',
  alert: 'AlertTriangle',
  external: 'ExternalLink',
  info: 'Info',
  users: 'Users',
  shield: 'Shield',
  swap: 'Repeat',
  user: 'User',
  refresh: 'RefreshCw',
  search: 'Search',
  phone: 'Phone',
  mapPin: 'MapPin',
  activity: 'Activity',
  settings: 'Settings',
  eye: 'Eye',
  eyeOff: 'EyeOff',
  save: 'Save',
  filter: 'Filter',
  chevronDown: 'ChevronDown',
  chevronUp: 'ChevronUp'
}

export default function Icon({ icon = 'calendar', size = 18, ...rest }) {
  const Component = Feather[ALIASES[icon]] || Feather[icon] || Feather.Calendar
  return <Component size={size} strokeWidth={1.8} aria-hidden='true' focusable='false' {...rest} />
}
