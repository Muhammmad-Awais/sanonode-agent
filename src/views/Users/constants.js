export const ENDPOINTS = Object.freeze({
  list: '/Users/getUsers',
  byId: '/Users/getUserById',
  // ONE endpoint saves both verbs: it reads `id` (absent/0 = create) and does the
  // rest server-side. `update` stays as an alias so nothing that still asks for
  // it can fall back to the old, differently-behaved route.
  register: '/Users/userRegistration',
  update: '/Users/userRegistration',
  remove: '/Users/deleteUser',
  // POST { id, inActive } — activate / deactivate ONLY (delete stays separate)
  activation: '/Users/userActivation',
  userPractices: '/UserPractices/getUserPractices',
  addUserPractice: '/UserPractices/addUserPractices',
  // POST { practiceId } — the roles configured for one practice
  practiceRoles: '/Module/Roles',
  providers: '/Providers/getProviders',
  // POST { inactive, name, pageNumber, pageSize } — the practice select in the
  // Practice access tab. No pagination there, so one page of 100 is asked for.
  practiceList: '/Practice/getPracticeList'
})

export const LIMITS = Object.freeze({
  NAME_MIN: 2,
  NAME_MAX: 120,
  USERNAME_MIN: 3,
  USERNAME_MAX: 40,
  PASSWORD_MIN: 8,
  PASSWORD_MAX: 128,
  EMAIL_MAX: 254,
  PHONE_DIGITS: 10,
  ADDRESS_MAX: 200,
  CITY_MAX: 60,
  ZIP_MAX: 5,
  ZIP_PATTERN: /^\d{5}(-\d{4})?$/
})

/** Sorting is deliberately limited to these three columns, as in Practice. */
export const SORTABLE_COLUMNS = Object.freeze(['id', 'fullName', 'status'])

/**
 * The table's columns, in the order Practice and Patients list theirs: the id,
 * the primary cell, then the identifying fields. Location and the raw contact
 * digits are left out — they were almost always empty and made the row wide.
 */
export const LIST_COLUMNS = Object.freeze([
  { key: 'id', label: 'ID' },
  { key: 'name', label: 'User' },
  { key: 'practiceName', label: 'Practice' },
  { key: 'userName', label: 'User Name' },
  { key: 'email', label: 'Email' },
  { key: 'contactNo', label: 'Contact' },
  { key: 'role', label: 'Role' },
  { key: 'status', label: 'Status' }
])

export const PAGE_SIZES = Object.freeze([10, 25, 50, 100])

const options = (...values) => Object.freeze(values.map(value => ({ value, label: String(value) })))

export const OPTIONS = Object.freeze({
  gender: options('Female', 'Male', 'Other', 'Undisclosed'),
  userType: options('Admin', 'Doctor', 'Nurse', 'Staff', 'Billing', 'ReadOnly'),
  state: Object.freeze(
    [
      ['AL', 'Alabama'], ['AK', 'Alaska'], ['AZ', 'Arizona'], ['AR', 'Arkansas'], ['CA', 'California'],
      ['CO', 'Colorado'], ['CT', 'Connecticut'], ['DE', 'Delaware'], ['DC', 'District of Columbia'],
      ['FL', 'Florida'], ['GA', 'Georgia'], ['HI', 'Hawaii'], ['ID', 'Idaho'], ['IL', 'Illinois'],
      ['IN', 'Indiana'], ['IA', 'Iowa'], ['KS', 'Kansas'], ['KY', 'Kentucky'], ['LA', 'Louisiana'],
      ['ME', 'Maine'], ['MD', 'Maryland'], ['MA', 'Massachusetts'], ['MI', 'Michigan'], ['MN', 'Minnesota'],
      ['MS', 'Mississippi'], ['MO', 'Missouri'], ['MT', 'Montana'], ['NE', 'Nebraska'], ['NV', 'Nevada'],
      ['NH', 'New Hampshire'], ['NJ', 'New Jersey'], ['NM', 'New Mexico'], ['NY', 'New York'],
      ['NC', 'North Carolina'], ['ND', 'North Dakota'], ['OH', 'Ohio'], ['OK', 'Oklahoma'], ['OR', 'Oregon'],
      ['PA', 'Pennsylvania'], ['RI', 'Rhode Island'], ['SC', 'South Carolina'], ['SD', 'South Dakota'],
      ['TN', 'Tennessee'], ['TX', 'Texas'], ['UT', 'Utah'], ['VT', 'Vermont'], ['VA', 'Virginia'],
      ['WA', 'Washington'], ['WV', 'West Virginia'], ['WI', 'Wisconsin'], ['WY', 'Wyoming']
    ].map(([value, label]) => ({ value, label }))
  )
})

const field = (name, label, type = 'text', extra = {}) => ({ name, label, type, ...extra })

/**
 * The form's fields, in reading order.
 *
 * Deliberately no `help:` text anywhere: a hint under a field is noise once the
 * label and the placeholder already say what is wanted, so the space under each
 * control is reserved for a real error and nothing else. `mask` is the only
 * extra a field needs — formatting and the digit cap come from
 * `components/sn/masks.js`.
 */
/**
 * Default Practice — the one field on this screen whose options are not a
 * constant. It lists the user's OWN practice links, fetched per user from
 * POST /UserPractices/getUserPractices, so it is declared by name only and the
 * dialog fetches what it needs:
 *
 *     { practiceName } - ({ roleName })      e.g.  Jamal Test - (Doctor)
 *
 * Picking one sets BOTH `defaultPracticeId` and `roleId`, which is exactly the
 * pair the API wants back. It sits where "Role type" used to be: the practice
 * link already answers "which practice, in which role".
 */
export const DEFAULT_PRACTICE_FIELD = Object.freeze({
  name: 'defaultPracticeId',
  label: 'Default Practice',
  placeholder: 'Select a default practice'
})

/**
 * `userType` is deliberately NOT a field any more. It is still carried through
 * the form state and re-sent untouched (see usersHelpers.buildUserPayload), so
 * hiding it cannot blank a value the record already had.
 */
export const IDENTITY_FIELDS = Object.freeze([
  // Full name: letters, spaces, apostrophes, dots and hyphens only — digits are
  // refused as they are typed (shape) and rejected again on save (errors.js).
  field('fullName', 'Full Name', 'text', {
    required: true,
    maxLength: LIMITS.NAME_MAX,
    placeholder: 'Enter Full Name',
    shape: /^[A-Za-z\s'.-]*$/,
    blockedHint: 'Names take letters only — no numbers or symbols.'
  }),
  // User name: letters and numbers (plus . _ -), no spaces.
  field('userName', 'User Name', 'text', {
    required: true,
    maxLength: LIMITS.USERNAME_MAX,
    placeholder: 'Enter User Name',
    autoComplete: 'off',
    shape: /^[A-Za-z0-9._-]*$/,
    blockedHint: 'User names take letters, numbers, dots, dashes and underscores — no spaces.'
  }),
  // Email is optional; when given it must be well-formed.
  field('email', 'Email Address', 'email', { required: true, maxLength: LIMITS.EMAIL_MAX, placeholder: 'Enter Email Address' }),
field('contactNo', 'Contact Number', 'tel', { mask: 'phone', placeholder: '(412) 555-0142' }),
  field('gender', 'Gender', 'select', { options: OPTIONS.gender, placeholder: 'Select a gender' })
])

export const ADDRESS_FIELDS = Object.freeze([
  field('address', 'Street Address', 'text', { maxLength: LIMITS.ADDRESS_MAX }),
  field('city', 'City', 'text', { maxLength: LIMITS.CITY_MAX }),
  field('state', 'State', 'select', { options: OPTIONS.state, placeholder: 'Select a state' }),
field('zipCode', 'ZIP Code', 'text', { maxLength: LIMITS.ZIP_MAX, mask: 'zip5', placeholder: '43215' })
])

export const ACCESS_FIELDS = Object.freeze([
  field('password', 'Password', 'password', { maxLength: LIMITS.PASSWORD_MAX }),
  field('confirmPassword', 'Confirm Password', 'password', { maxLength: LIMITS.PASSWORD_MAX })
])

export const EMPTY_FILTERS = Object.freeze({
  fullName: '',
  practiceName: '',
  userName: '',
  showInactive: false
})

export const EMPTY_USER = Object.freeze({
  id: 0,
  fullName: '',
  userName: '',
  email: '',
  contactNo: '',
  userType: '',
  gender: '',
  address: '',
  city: '',
  state: '',
  zipCode: '',
  password: '',
  confirmPassword: '',
  active: true,
  roleId: 0,
  defaultPracticeId: 0,
  providerId: 0
})

export const EMPTY_LINK = Object.freeze({
  practiceId: '',
  roleId: '',
  providerId: ''
})
