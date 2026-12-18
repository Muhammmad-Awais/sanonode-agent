/**
 * queryKeys.js — every cache key in the app, in one place.
 * ============================================================================
 * COPY TO:  src/query/queryKeys.js
 *
 * This is the ONE version. It is the union of the three copies that were in
 * circulation, so every hook and every screen works against it unchanged:
 *
 *     yours          insurance, patients, scheduler, practices,
 *                    users, dashboard, providers, modules
 *     inzimam's      insurance, patients (+ insuranceByType, insurancePlans),
 *                    scheduler, practices, dashboard
 *     asd's          insurance, patients, scheduler, practices, dashboard,
 *                    providers, modules
 *
 * Nothing was renamed and nothing was dropped — only added. If a call site
 * somewhere already uses a key from any of the three files, it resolves here.
 *
 * WHY THE CRASH HAPPENED
 *   `queryKeys.patients?.insuranceByType(...)` throws
 *   "queryKeys.patients.insuranceByType is not a function"
 *   because `?.` guards the thing to its LEFT. `patients` exists in every copy,
 *   so optional chaining steps right through it, and then `.insuranceByType` is
 *   `undefined`, and calling `undefined` throws. The `?.` has to sit on the
 *   method: `queryKeys.patients.insuranceByType?.(...)`. Better still: have the
 *   key, so no `?.` is needed anywhere. That is what this file does — all 8
 *   modules and all 33 factories below are present in a single object.
 *
 * THE SHAPE
 *   Keys are arrays, and the first element is the module name. That is what
 *   lets a mutation say `invalidateQueries({ queryKey: queryKeys.insurance.all })`
 *   and catch every insurance query at once — list, detail, and anything added
 *   later that starts with the same prefix. Keep that invariant if you add one:
 *   `[module, literal, ...parameters]`, always strings, never objects first.
 *
 * BOTH EXPORTS ARE KEPT
 *   Every hook in the app imports it by name — `import { queryKeys } from
 *   '../queryKeys'` — so the named export must stay. `default` stays too for
 *   any `import queryKeys from ...` that may exist.
 * ============================================================================
 */

/**
 * ROUND 34 — two factories added for the Patients module, nothing else touched:
 *
 *   patients.authorization(patientId, type)
 *       Round 34 split the authorization write out of AddPatientInsurance into
 *       its own AddUpdatePatientAuthorization endpoint, so authorizations are
 *       now read as their own list, per patient + coverage type — same shape as
 *       insuranceByType, for the same reason (Primary, Secondary and Other are
 *       three separate records on one form).
 *
 *   patients.eligibility(patientId, type)
 *       The Eligibility panel is per patient + coverage type too, and it is
 *       synthetic today; when GetPatientEligibility goes live the cached answer
 *       is invalidated by this prefix.
 */

/** Stable, order-independent string for a filters object: `a=1&b=2`. */
function normalizeFilterKey(filters) {
  return Object.keys(filters)
    .filter((key) => filters[key] !== '' && filters[key] !== null && filters[key] !== undefined && filters[key] !== 'all')
    .sort()
    .map((key) => `${key}=${String(filters[key])}`)
    .join('&')
}

export const queryKeys = {
  insurance: {
    /** Prefix for everything Insurance owns. */
    all: ['insurance'],
    /**
     * The list, keyed by the applied search. `filters` is the page's applied
     * filter object (not the draft the user is still typing), so there is one
     * cache entry per *submitted* search — never one per keystroke. Omit it for
     * the unfiltered list; the key is then exactly what it was before.
     */
    list: (filters) => {
      const applied = filters ? normalizeFilterKey(filters) : ''
      return applied ? ['insurance', 'list', applied] : ['insurance', 'list']
    },
    /** One record. The id is part of the key, so records never collide. */
    detail: (id) => ['insurance', 'detail', String(id ?? '')],
  },

  patients: {
    all: ['patients'],
    /**
     * The search takes criteria, so the criteria belong in the key. Two screens
     * searching for two different names are two cache entries, and going back to
     * an earlier search is instant.
     *
     * Only the six fields the endpoint actually uses go in, so a stray extra
     * property in the form state cannot fork the cache.
     */
    search: (criteria = {}) => [
      'patients',
      'search',
      {
        id: String(criteria.id ?? ''),
        firstName: String(criteria.firstName ?? ''),
        lastName: String(criteria.lastName ?? ''),
        dateOfBirth: String(criteria.dateOfBirth ?? ''),
        providerId: String(criteria.providerId ?? ''),
        status: String(criteria.status ?? ''),
      },
    ],
    detail: (id) => ['patients', 'detail', String(id ?? '')],
    providers: () => ['patients', 'providers'],
    /**
     * Both inputs shape the patient-insurance request; neither goes in the URL.
     *
     * Primary, Secondary and Other are three separate records on the same form,
     * so the coverage type has to be part of the key or switching tabs would
     * serve Primary's rows to the Secondary editor.
     *
     * THIS IS THE KEY THAT WAS MISSING and caused
     * "queryKeys.patients?.insuranceByType is not a function".
     */
    insuranceByType: (patientId, type) => [
      'patients',
      'patient-insurance',
      String(patientId ?? ''),
      String(type ?? ''),
    ],
    /** The plan catalog is independent of patient and coverage type. */
    insurancePlans: () => ['patients', 'insurance-plans'],
    /** ROUND 34 — one authorization list per patient + coverage type. */
    authorization: (patientId, type) => [
      'patients',
      'patient-authorization',
      String(patientId ?? ''),
      String(type ?? ''),
    ],
    /** ROUND 34 — the eligibility answer, per patient + coverage type. */
    eligibility: (patientId, type) => [
      'patients',
      'patient-eligibility',
      String(patientId ?? ''),
      String(type ?? ''),
    ],
  },

  scheduler: {
    all: ['scheduler'],
    providers: (practiceId) => ['scheduler', 'providers', String(practiceId ?? '')],
    patients: (providerId) => ['scheduler', 'patients', String(providerId ?? '')],
    schedule: (providerId, dayOfWeek) => ['scheduler', 'schedule', String(providerId ?? ''), String(dayOfWeek ?? '')],
    appointments: (filters = {}) => [
      'scheduler',
      'appointments',
      {
        practiceId: String(filters.practiceId ?? ''),
        providerId: String(filters.providerId ?? ''),
        startDate: String(filters.startDate ?? ''),
        endDate: String(filters.endDate ?? ''),
      },
    ],
    detail: (id) => ['scheduler', 'detail', String(id ?? '')],
  },

  /**
   * Practice — the tenant itself.
   *
   * `all` is used by the switch flow: a switch invalidates EVERYTHING, not just
   * practices, because every other module's cached rows were answered under the
   * previous practice's claims.
   */
  practices: {
    all: ['practices'],
    /** Keyed by the search, so a new name / status / id is a new request. */
    list: (criteria = {}) => [
      'practices',
      'list',
      {
        name: String(criteria.name ?? '').trim().toLowerCase(),
        id: String(criteria.id ?? '').trim(),
        inactive: String(criteria.inactive ?? 'active'),
      },
    ],
    detail: (id) => ['practices', 'detail', String(id ?? '')],
    /** The switcher's own cheap view of the list (id + name + status). */
    options: () => ['practices', 'options'],
  },

  /**
   * Users — the account list, one account, its practice links, and the two
   * lookups the Practice tab needs.
   *
   * `all` is the prefix every mutation invalidates: saving a user changes the
   * list, the record AND that user's practice links, and deactivating one
   * changes the practice tab too. One prefix keeps the three in step.
   */
  users: {
    all: ['users'],
    /**
     * Filters are part of the key, like the patient search, and only the four
     * fields the endpoint reads go in — a stray property in the form state
     * cannot fork the cache.
     */
    list: (filters = {}) => [
      'users',
      'list',
      {
        fullName: String(filters.fullName ?? ''),
        practiceName: String(filters.practiceName ?? ''),
        userName: String(filters.userName ?? ''),
        showInactive: filters.showInactive === true,
        pageNumber: Number(filters.pageNumber) || 1,
        pageSize: Number(filters.pageSize) || 10,
      },
    ],
    detail: (id) => ['users', 'detail', String(id ?? '')],
    practices: (userId) => ['users', 'practices', String(userId ?? '')],
    roles: (practiceId) => ['users', 'roles', String(practiceId ?? '')],
    providers: (practiceId) => ['users', 'providers', String(practiceId ?? '')],
  },

  /**
   * Claims — the search (keyed by the applied filters), one claim, and the
   * lookups the form needs. Lookups are keyed under `claims` so saving a
   * claim never invalidates them (they are prefixed `claims/lookup`).
   */
  claims: {
    all: ['claims'],
    search: (filters = {}) => [
      'claims',
      'search',
      {
        patientName: String(filters.patientName ?? ''),
        payerName: String(filters.payerName ?? ''),
        fromDate: String(filters.fromDate ?? ''),
        toDate: String(filters.toDate ?? ''),
        status: String(filters.status ?? ''),
        claimNumber: String(filters.claimNumber ?? ''),
        providerId: String(filters.providerId ?? ''),
        aging: String(filters.aging ?? ''),
        scrubStatus: String(filters.scrubStatus ?? ''),
        assignedToUserId: String(filters.assignedToUserId ?? ''),
        insuranceId: String(filters.insuranceId ?? ''),
        dosFrom: String(filters.dosFrom ?? ''),
        dosTo: String(filters.dosTo ?? ''),
        pos: String(filters.pos ?? ''),
        pageNumber: Number(filters.pageNumber) || 1,
        pageSize: Number(filters.pageSize) || 10,
        sortBy: String(filters.sortBy ?? ''),
        sortDir: String(filters.sortDir ?? ''),
        allClaims: filters.allClaims === true,
      },
    ],
    detail: (id) => ['claims', 'detail', String(id ?? '')],
    lookup: (name) => ['claims-lookup', String(name ?? '')],
    patientHits: (term) => ['claims-lookup', 'patients', String(term ?? '')],
    primaryInsurance: (patientId) => ['claims-lookup', 'primary-insurance', String(patientId ?? '')],
  },

  diagnosis: {
    all: ['diagnosis'],
    list: (filters = {}) => [
      'diagnosis',
      'list',
      {
        code: String(filters.code ?? '').trim().toUpperCase(),
        description: String(filters.description ?? '').trim(),
        patientId: Number(filters.patientId) || 0,
      },
    ],
    detail: (id) => ['diagnosis', 'detail', String(id ?? '')],
  },

  procedures: {
    all: ['procedures'],
    list: () => ['procedures', 'list'],
    detail: (id) => ['procedures', 'detail', String(id ?? '')],
  },
  dashboard: {
    all: ['dashboard'],
    /* The overview takes a range, so a range is a cache entry of its own. */
    overview: (range) => ['dashboard', 'overview', String(range ?? '')],
  },
  referring: {
    all: ['referring'],
    list: (filters) => (filters ? ['referring', 'list', filters] : ['referring', 'list']),
    detail: (id) => ['referring', 'detail', String(id ?? '')],
  },
  /**
   * Providers — the module-level provider list (distinct from
   * `patients.providers` and `users.providers`, which are dropdown sources for
   * those two screens and therefore keyed by their own parent). Do not merge
   * them: three different endpoints, three different caches.
   */
  providers: {
    all: ['providers'],
    list: () => ['providers', 'list'],
    detail: (id) => ['providers', 'detail', String(id ?? '')],
  },

  /**
   * Modules — the rights tree. `roles` is keyed by the *effective* practice id
   * because the tree changes when the practice switcher moves.
   */
  modules: {
    all: ['modules'],
    tree: () => ['modules', 'tree'],
    practices: () => ['modules', 'practices'],
    roles: (effectivePracticeId) => ['modules', 'roles', String(effectivePracticeId ?? '')],
    roleModules: (roleId) => ['modules', 'roleModules', String(roleId ?? '')],
    rights: (roleId, practiceId) => ['modules', 'rights', String(roleId ?? ''), ...(practiceId !== undefined ? [String(practiceId)] : [])],
  },
}

/**
 * ---------------------------------------------------------------------------
 * OPTIONAL safety net — nothing in the app imports this; it is here so that a
 * key added by one person and used by another stops being a crash.
 *
 *   import { safeQueryKeys as queryKeys } from '../queryKeys'
 *
 * Reading a factory that does not exist returns a factory that still produces a
 * well-formed key (`['module', 'theNameYouTyped', ...args]`) instead of
 * `undefined`, so React Query fetches and caches under a private key rather
 * than the screen dying with "… is not a function".
 *
 * It is a net, not a licence: a typo now fails quietly instead of loudly. Use
 * the real `queryKeys` in normal code; reach for this only if you cannot get
 * everyone onto the merged file at once.
 * ---------------------------------------------------------------------------
 */
const RESERVED = new Set([
  'then', 'toJSON', 'constructor', 'inspect', '$$typeof', 'nodeType',
  '__esModule', 'hasOwnProperty', 'valueOf', 'toString', 'prototype',
])

const guardModule = (moduleName, moduleObject) =>
  new Proxy(moduleObject ?? {}, {
    get(target, prop) {
      if (typeof prop === 'symbol' || RESERVED.has(prop) || prop in target) {
        return target[prop]
      }
      return (...args) => [moduleName, String(prop), ...args]
    },
  })

export const safeQueryKeys = new Proxy(queryKeys, {
  get(target, prop) {
    if (typeof prop === 'symbol' || RESERVED.has(prop)) {
      return target[prop]
    }
    if (prop in target) {
      /* ROUND 34 fix: a module that DOES exist was returned raw, so a misspelt
         factory inside it (`safeQueryKeys.patients.insuranceByTypo`) still threw
         "is not a function" — the exact crash this net exists to prevent. Known
         modules go through the same guard. Arrays (`all`) are prefix keys, not
         namespaces, so they are returned untouched. */
      const value = target[prop]
      return value && typeof value === 'object' && !Array.isArray(value) ? guardModule(String(prop), value) : value
    }
    return guardModule(String(prop), {})
  },
})

export default queryKeys
