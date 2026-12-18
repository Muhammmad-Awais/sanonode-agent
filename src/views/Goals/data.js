// These are starting points, not clinical targets or medical recommendations.
// Targets, units and deadlines must be individualized by the care team.
export const GOAL_TEMPLATES = [
  { id: 'diabetes', title: 'Diabetes', icon: 'activity', color: 'teal', description: 'Build a measurable goal for diabetes self-management.', category: 'Diabetes', measure: 'Self-management measure', unit: '', intervention: 'Agree on a personalized diabetes management action with the care team.', patientTask: 'Record progress using the agreed measure.' },
  { id: 'hypertension', title: 'Hypertension', icon: 'heart', color: 'rose', description: 'Track a clinician-agreed blood pressure or management goal.', category: 'Hypertension', measure: 'Blood pressure or management measure', unit: '', intervention: 'Agree on monitoring and follow-up with the care team.', patientTask: 'Record readings or activities as agreed.' },
  { id: 'weight', title: 'Weight', icon: 'scale', color: 'amber', description: 'Create a personalized weight or lifestyle goal.', category: 'Weight', measure: 'Weight or lifestyle measure', unit: '', intervention: 'Discuss a sustainable plan with the care team.', patientTask: 'Record the agreed measure at the agreed frequency.' },
  { id: 'smoking', title: 'Smoking cessation', icon: 'spark', color: 'violet', description: 'Plan and track an individualized tobacco cessation goal.', category: 'Smoking cessation', measure: 'Tobacco use measure', unit: '', intervention: 'Discuss cessation support and follow-up options.', patientTask: 'Record tobacco use or progress as agreed.' },
  { id: 'behavioral', title: 'Behavioral health', icon: 'message', color: 'blue', description: 'Document a patient-centered behavioral health goal.', category: 'Behavioral health', measure: 'Patient-selected progress measure', unit: '', intervention: 'Agree on an appropriate support or intervention.', patientTask: 'Track progress and share concerns with the care team.' },
  { id: 'post-surgery', title: 'Post-surgery', icon: 'shield', color: 'mint', description: 'Track a recovery goal and follow-up after a procedure.', category: 'Post-surgery', measure: 'Recovery measure', unit: '', intervention: 'Follow the individualized post-operative care plan.', patientTask: 'Record recovery progress and report concerns as instructed.' },
]

export const GOAL_STATUSES = [
  { value: 'planned', label: 'Planned' },
  { value: 'in-progress', label: 'In progress' },
  { value: 'achieved', label: 'Achieved' },
  { value: 'on-hold', label: 'On hold' },
  { value: 'cancelled', label: 'Cancelled' },
]
export const GOAL_COMPARATORS = [
  { value: 'at-least', label: 'At least' },
  { value: 'at-most', label: 'At most' },
  { value: 'equal', label: 'Exactly' },
]
export const PROGRESS_SOURCES = ['Patient reported', 'Care team', 'Device (manual entry)', 'Caregiver reported', 'Other']
export const today = () => {
  const date = new Date()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}
export const blankGoal = () => ({ patientId: '', patientName: '', title: '', category: '', description: '', measure: '', comparator: 'at-least', target: '', unit: '', baseline: '', deadline: '', problem: '', intervention: '', responsible: '', patientTask: '', caregiverTask: '', status: 'planned' })
export const blankProgress = () => ({ date: today(), value: '', source: 'Patient reported', notes: '' })
export const makeId = () => globalThis.crypto?.randomUUID?.() || `local-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`
export const statusLabel = value => GOAL_STATUSES.find(status => status.value === value)?.label || 'Unknown'
export const comparatorLabel = value => GOAL_COMPARATORS.find(item => item.value === value)?.label || 'Target'
export const dateLabel = value => {
  if (!value) return 'Not set'
  const parts = String(value).match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!parts) return String(value)
  const date = new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]))
  return Number.isNaN(date.getTime()) ? String(value) : new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(date)
}

// Custom templates remain available to Goals within the same loaded app.
// This is not durable storage and must never contain real patient information.
let goalSessionTemplates = []
const goalTemplateSubscribers = new Set()
export const getSessionGoalTemplates = () => goalSessionTemplates
export function subscribeSessionGoalTemplates(callback) {
  goalTemplateSubscribers.add(callback)
  return () => goalTemplateSubscribers.delete(callback)
}
export function setSessionGoalTemplates(next) {
  goalSessionTemplates = typeof next === 'function' ? next(goalSessionTemplates) : next
  goalTemplateSubscribers.forEach(callback => callback(goalSessionTemplates))
}
