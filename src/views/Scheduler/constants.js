export const CALENDAR_PALETTE = [
  { main: '#A78BFA', light: '#EDE9FE', dark: '#4C1D95', name: 'Lavender' },
  { main: '#86EFAC', light: '#DCFCE7', dark: '#14532D', name: 'Mint' },
  { main: '#FCA5A5', light: '#FEE2E2', dark: '#7F1D1D', name: 'Blush' },
  { main: '#93C5FD', light: '#DBEAFE', dark: '#1E3A8A', name: 'Periwinkle' },
  { main: '#FCD34D', light: '#FEF3C7', dark: '#78350F', name: 'Butter' },
  { main: '#5EEAD4', light: '#CCFBF1', dark: '#134E4A', name: 'Aqua' },
  { main: '#F9A8D4', light: '#FCE7F3', dark: '#831843', name: 'Rose' },
  { main: '#7DD3FC', light: '#E0F2FE', dark: '#0C4A6E', name: 'Sky' },
  { main: '#FDBA74', light: '#FFEDD5', dark: '#7C2D12', name: 'Peach' },
  { main: '#C4B5FD', light: '#F3E8FF', dark: '#581C87', name: 'Lilac' }
]

export const BRAND = {
  main: '#D6531B',
  light: '#E3F1EC',
  dark: '#B94312',
  sidebar: '#123F35',
  sidebarHover: '#1B5A4D',
  text: '#176452'
}

export const SWAP_COLOR = '#F59E0B'
export const SWAP_COLOR_DARK = '#B45309'
export const DANGER = '#E53E3E'
export const DANGER_DARK = '#B91C1C'

export const VIEW_OPTIONS = [
  { key: 'timeGridDay', label: 'Day', icon: 'day' },
  { key: 'timeGridWeek', label: 'Week', icon: 'week' },
  { key: 'dayGridMonth', label: 'Month', icon: 'month' },
  { key: 'listWeek', label: 'List', icon: 'list' }
]

/* Appointment status filter. Keys match normalizeStatus() in schedulerHelpers.js,
   which maps whatever the API sends (status / appointmentStatus / flags) to one of these. */
export const STATUS_OPTIONS = [
  { value: 'scheduled', label: 'Scheduled' },
  { value: 'confirmed', label: 'Confirmed' },
  { value: 'checked_in', label: 'Checked In' },
  { value: 'in_room', label: 'In Room' },
  { value: 'rescheduled', label: 'Rescheduled' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'no_show', label: 'No Show' }
]

export const ALL_PROVIDER_OPTION = { value: -1, label: 'All Providers' }

export const FREQUENCY_OPTIONS = ['Weekly', 'BiWeekly', 'Monthly'].map(f => ({
  value: f,
  label: f === 'BiWeekly' ? 'Bi-Weekly' : f
}))

export const DELETE_MODES = [
  { value: 'single', label: 'This Appointment', icon: 'calendarMinus' },
  { value: 'future', label: 'This & Future', icon: 'calendarX' },
  { value: 'all', label: 'All Appointments', icon: 'trash' }
]

export const SCHEDULER_SETTINGS = Object.freeze({
  defaultView: 'timeGridDay',
  slotMinTime: '06:00:00',
  slotMaxTime: '22:00:00',
  slotDuration: '00:15:00',
  slotLabelInterval: '01:00',
  dayMaxEvents: 3,
  minAppointmentMinutes: 15,
  defaultAppointmentMinutes: 30,
  maxOccurrenceCount: 26,

  queryGcTimeMs: 2 * 60 * 1000
})

export const APPROVED_MEETING_HOSTS = String(
  import.meta.env.VITE_APPROVED_MEETING_HOSTS ||
  import.meta.env.NEXT_PUBLIC_APPROVED_MEETING_HOSTS ||
  ''
)
  .split(',')
  .map(h => h.trim().toLowerCase())
  .filter(h => /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(h) && h.length <= 253)
  .slice(0, 20)

export const selectStyles = {
  menuPortal: base => ({ ...base, zIndex: 3000 }),
  menu: base => ({
    ...base,
    zIndex: 3000,
    borderRadius: 'var(--sch-radius-sm, 0.65rem)',
    overflow: 'hidden',
    border: '1px solid var(--sch-border, #E5DED4)',
    boxShadow: 'var(--sch-shadow-lg, 0 10px 40px rgba(34,72,62,.14))',
    marginTop: 4,
    backgroundColor: 'var(--sch-surface, #FFFDFC)'
  }),
  menuList: base => ({ ...base, padding: 4, backgroundColor: 'var(--sch-surface, #FFFDFC)', maxHeight: 260 }),
  control: (base, state) => ({
    ...base,
    minHeight: 38,
    borderRadius: 'var(--sch-radius-sm, 0.65rem)',
    borderColor: state.selectProps.hasError
      ? 'var(--sch-error, #E53E3E)'
      : state.isFocused
        ? 'var(--sch-action-border, #E8A98D)'
        : 'var(--sch-border-strong, #D8CFC5)',
    boxShadow: state.isFocused ? '0 0 0 0.2rem rgba(37,99,235,.12)' : 'none',
    backgroundColor: state.isDisabled ? 'var(--sch-tertiary, #F1EAE1)' : 'var(--sch-surface, #FFFDFC)',
    opacity: state.isDisabled ? 0.6 : 1,
    fontSize: '0.875rem',
    cursor: state.isDisabled ? 'not-allowed' : 'default',
    '&:hover': { borderColor: 'var(--sch-action-border, #E8A98D)' }
  }),
  singleValue: base => ({ ...base, color: 'var(--sch-text, #163F38)' }),
  placeholder: base => ({ ...base, color: 'var(--sch-muted, #66756F)', fontSize: '0.875rem' }),
  option: (base, state) => ({
    ...base,
    backgroundColor: state.isSelected
      ? 'var(--sch-brand, #D6531B)'
      : state.isFocused
        ? 'var(--sch-brand-soft, #E3F1EC)'
        : 'transparent',
    color: state.isSelected ? '#fff' : 'var(--sch-text, #163F38)',
    fontSize: '0.875rem',
    padding: '8px 12px',
    borderRadius: 4,
    cursor: 'pointer'
  }),
  input: base => ({ ...base, color: 'var(--sch-text, #163F38)' }),
  indicatorSeparator: base => ({ ...base, backgroundColor: 'var(--sch-border, #E5DED4)' }),
  dropdownIndicator: base => ({ ...base, color: 'var(--sch-muted, #66756F)' }),
  clearIndicator: base => ({ ...base, color: 'var(--sch-muted, #66756F)' }),
  valueContainer: base => ({ ...base, padding: '0 12px' }),
  noOptionsMessage: base => ({ ...base, color: 'var(--sch-muted, #66756F)', backgroundColor: 'var(--sch-surface, #FFFDFC)' })
}
