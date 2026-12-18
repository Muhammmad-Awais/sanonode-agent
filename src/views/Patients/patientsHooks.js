/**
 * patientsHooks.js — every Patients-module hook, inside the module.
 * ============================================================================
 * WHY THIS FILE EXISTS
 *
 *   Up to round 33 the hooks lived in `src/query/hooks/usePatients.js`, a shared
 *   file that four screens import. Round 34 added four hooks to it, and keeping
 *   that one file in sync across machines turned out to be the fragile part of
 *   the whole delivery: a stale copy on one side produces
 *
 *       The requested module '/src/query/hooks/usePatients.js'
 *       does not provide an export named 'useCheckPatientEligibility'
 *
 *   which is a deployment accident, not a code bug — and it blocks the screen
 *   from rendering at all.
 *
 * WHAT CHANGED (round 34, second pass)
 *
 *   Every hook the Patients screen needs now lives here, in the module, and is
 *   imported from `'../patientsHooks'`. Nothing in `src/views/Patients/` imports
 *   `src/query/hooks/usePatients.js` any more.
 *
 *   The shared file is untouched and keeps working for every other screen that
 *   already uses it. If your team later wants one home for these, delete this
 *   file and point `InsuranceForm` / `PatientFilters` / `index.jsx` back at
 *   `'../../../query/hooks/usePatients'` — the function names and signatures are
 *   identical, so nothing else has to change.
 *
 *   This follows AGENT_PROMPT §2 the way the rest of the round does: no copy of
 *   a *shared component* is created, and no shared file is forked. These are this
 *   module's own data hooks, and the shared `queryKeys` / `patientsApi` /
 *   `@tanstack/react-query` layer they call is unchanged.
 *
 * ELIGIBILITY (round 34, task 6) IS NOT HERE ON PURPOSE
 *
 *   The Eligibility accordion is UI-only for now: it has no API, no payload and
 *   no cached answer, so there is no eligibility hook at all. When the real
 *   service is wired up, add `useCheckPatientEligibility` back beside
 *   `useSavePatientAuthorization` below.
 *
 * FILES THIS REPLACES (all now unnecessary for the Patients screen)
 *
 *   src/query/hooks/usePatients.js        (no change needed in your tree)
 * ============================================================================
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { keepPreviousData, useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'

import { queryKeys } from '../../query/queryKeys'
import { patientsApi } from './patientsApi'
import { authStorage } from '../../services/authStorage'
import { currentPracticeId } from './currentPractice'
import { normalizeAuthorizationRecord } from './insuranceHelpers'
import { normalizeAuthorizationList } from './insuranceConstants'

/* ── round 33 surface, unchanged behaviour ───────────────────────────────── */

export function usePatientSearch(criteria) {
  const query = useQuery({
    queryKey: queryKeys.patients.search(criteria),
    queryFn: ({ signal }) => patientsApi.searchPatients(criteria, signal),

    placeholderData: keepPreviousData,

    staleTime: 30_000,
  })

  return {
    rows: query.data ?? [],
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isFetched: query.isFetched,
    error: query.error,
    refetch: query.refetch,
  }
}

export function useProviders(practiceId = 0, enabled = true) {
  /* Callers that do not name a practice get the signed-in one. Sending 0 asked
     the API for "no practice", which is why the list came back empty. */
  const owner = Number(practiceId) || currentPracticeId()
  const query = useQuery({
    queryKey: [...queryKeys.patients.providers(), String(owner)],
    queryFn: ({ signal }) => patientsApi.getProviders(owner, signal),
    enabled: Boolean(enabled),
  })

  return {
    providers: query.error ? [] : (query.data ?? []),
    isLoading: Boolean(enabled) && query.isLoading,
    isFetching: Boolean(enabled) && query.isFetching,
    error: query.error,
    refetch: query.refetch,
  }
}

export function usePatientRecord(id) {
  const hasId = id !== null && id !== undefined && id !== 0 && id !== ''

  const query = useQuery({
    queryKey: queryKeys.patients.detail(id),
    queryFn: ({ signal }) => patientsApi.getPatientById(id, signal),
    enabled: hasId,

    staleTime: 0,

    gcTime: 5 * 60_000,
  })

  return {

    record: query.data ?? null,
    isLoading: hasId && query.isLoading,
    error: query.error,
  }
}

/* ── Summary tab: POST /Patient/GetPatientSummary ───────────────────────────
   Wohi pattern jo usePatientRecord ka hai: id na ho to call hi nahi hoti.
   `summary` = server ka response jaisa hai (koi mapping/invent nahi).
   Agar error aaye to query error return hoti hai (crash nahi) — tab ka UI
   "Summary load nahi hui" dikhata hai aur Refresh dobara koshish karta hai. */
/* Summary ka query key **local** hai: `src/query/queryKeys.js` app ke shared tree
   ki file hai (usme `patients.summary` nahi hai), is liye us par depend nahi karte —
   warna "queryKeys.patients.summary is not a function" aata hai. Naam wohi rakha
   hai jo baqi keys ka pattern hai: ['patients', 'summary', id]. */
const patientSummaryKey = patientId => ['patients', 'summary', String(patientId)]

export function usePatientSummary(id, active = true) {
  const hasId = id !== null && id !== undefined && id !== 0 && id !== ''
  const patientId = Number(id) || 0

  const query = useQuery({
    queryKey: patientSummaryKey(patientId),
    queryFn: ({ signal }) => patientsApi.getPatientSummary(patientId, signal),
    /* Sirf tab jab Summary tab khula ho — bekaar network call nahi. */
    enabled: Boolean(active) && hasId && patientId > 0,

    staleTime: 0,
    gcTime: 5 * 60_000,
  })

  return {
    summary: query.error ? null : (query.data?.raw ?? null),
    isLoading: Boolean(active) && hasId && query.isLoading,
    isFetching: query.isFetching,
    error: query.error,
    refetch: query.refetch
  }
}

export function useSavePatient() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (payload) => patientsApi.savePatient(payload),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.patients.all }),
  })
}

export function usePatientInsuranceByType(patientId, type, active = true) {
  const enabled = Boolean(active && Number(patientId) > 0 && ['Primary', 'Secondary', 'Other'].includes(type))
  const query = useQuery({
    queryKey: queryKeys.patients.insuranceByType(patientId, type),
    queryFn: ({ signal }) => patientsApi.getPatientInsuranceByType(patientId, type, signal),
    enabled,

    staleTime: 0,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })

  return {
    records: query.error ? [] : (query.data ?? []),
    isLoading: enabled && query.isLoading,
    isFetching: enabled && query.isFetching,
    isSuccess: enabled && query.isSuccess && !query.error,
    dataUpdatedAt: query.dataUpdatedAt,
    error: query.error,
    refetch: query.refetch,
  }
}

export function usePatientInsurancePlans(active = true) {
  const query = useQuery({
    queryKey: queryKeys.patients.insurancePlans(),
    queryFn: ({ signal }) => patientsApi.getInsurancePlans(signal),
    enabled: Boolean(active),
    staleTime: 5 * 60_000,
  })

  return {
    plans: query.error ? [] : (query.data ?? []),
    isLoading: Boolean(active) && query.isLoading,
    isFetching: Boolean(active) && query.isFetching,
    error: query.error,
    refetch: query.refetch,
  }
}

export function useSavePatientInsurance(patientId, type) {
  const queryClient = useQueryClient()
  const key = queryKeys.patients.insuranceByType(patientId, type)
  const refreshRef = useRef(null)
  const mutation = useMutation({
    mutationFn: (payload) => patientsApi.savePatientInsurance(payload),
    retry: 0,
    /* A saved insurance record is published to the cache the moment the save
       answers. The form adopts the record from here, so the Authorization button
       and every other section turn on immediately — the list refresh below only
       replaces it with the server's fuller copy. */
    onSuccess: (saved, payload) => {
      const id = Number(saved?.id ?? saved?.data?.id ?? saved?.result?.id ?? saved?.patientInsuranceId) || 0
      if (id) {
        const stored = (() => {
          const current = queryClient.getQueryData(key)
          const list = Array.isArray(current) ? current : []
          const row = { ...payload, id }
          return list.map(item => (Number(item?.id) === id ? { ...item, ...row } : item))
            .concat(list.some(item => Number(item?.id) === id) ? [] : [row])
        })()
        queryClient.setQueryData(key, stored)
      }
      refreshRef.current = queryClient.invalidateQueries({ queryKey: key, exact: true })
      return refreshRef.current
    },
    onError: (error) => (error?.outcomeUnknown || error?.status >= 500)
      ? queryClient.invalidateQueries({ queryKey: key, exact: true })
      : undefined,
  })
  return {
    ...mutation,
    waitForRefresh: () => refreshRef.current || Promise.resolve(),
    getRefreshState: () => queryClient.getQueryState(key),
  }
}

/* ── round 34 · task 5 — authorizations save on their own endpoint ───────── */

export function useSavePatientAuthorization(patientId, type) {
  const queryClient = useQueryClient()
  const authKey = patientId && type ? queryKeys.patients.authorization(patientId, type) : null
  const insuranceKey = queryKeys.patients.insuranceByType(patientId, type)
  const mutation = useMutation({
    mutationFn: ({ values, patientInsuranceId }) =>
      patientsApi.savePatientAuthorization(values, patientInsuranceId),
    retry: 0,
    onSuccess: () => {
      /* The authorization editor lives inside the insurance record, so both the
         authorization key and the insurance detail are refreshed. */
      queryClient.invalidateQueries({ queryKey: insuranceKey, exact: true })
      if (authKey) queryClient.invalidateQueries({ queryKey: authKey })
    },
    onError: (error) => {
      if (error?.outcomeUnknown || error?.status >= 500) {
        queryClient.invalidateQueries({ queryKey: insuranceKey, exact: true })
        if (authKey) queryClient.invalidateQueries({ queryKey: authKey })
      }
    },
  })
  return mutation
}

export function useDeletePatientAuthorization(patientId, type) {
  const queryClient = useQueryClient()
  const authKey = patientId && type ? queryKeys.patients.authorization(patientId, type) : null
  const insuranceKey = queryKeys.patients.insuranceByType(patientId, type)
  return useMutation({
    mutationFn: authorizationId => patientsApi.deletePatientAuthorization(authorizationId),
    retry: 0,
    onSuccess: () => {
      /* The row is gone on the server, so every cached shape of it is dropped. */
      if (authKey) queryClient.removeQueries({ queryKey: authKey })
      queryClient.invalidateQueries({ queryKey: insuranceKey, exact: true })
    },
    onError: error => {
      if (error?.outcomeUnknown || error?.status >= 500) {
        if (authKey) queryClient.removeQueries({ queryKey: authKey })
        queryClient.invalidateQueries({ queryKey: insuranceKey, exact: true })
      }
    }
  })
}

/* ── round 34 — read each authorization back by its own id ────────────────
 *
 * AddUpdatePatientAuthorization is a write, and getPatientInsuranceByid returns the
 * authorization array embedded in the insurance record. GetPatientAuthorizationById
 * is the only call that returns ONE authorization as the server holds it, so the
 * editor re-reads every stored row once the insurance record is in.
 *
 * Its result is deliberately NOT written into the form — the row already came from
 * the insurance record in the same shape. It is fetched and cached, so a field the
 * write list does not carry shows up as a warning instead of silently rewriting
 * what the user is typing.
 */
/** Every authorization that belongs to one insurance record.
 *
 *  The insurance record's own id is the input, and it always exists once the
 *  insurance is saved — so the ids never have to be guessed, seeded or remembered. */
export function usePatientAuthorizationList(patientInsuranceId, enabled = true) {
  const owner = Number(patientInsuranceId) || 0
  const query = useQuery({
    queryKey: [...queryKeys.patients.authorization(owner, 'list'), 'byInsurance'],
    queryFn: async ({ signal }) =>
      normalizeAuthorizationList(await patientsApi.getPatientAuthorizationsByInsuranceId(owner, signal)),
    enabled: Boolean(enabled && owner > 0),
    retry: 0,
  })

  return {
    records: query.error ? [] : (query.data ?? []),
    isLoading: Boolean(enabled && owner > 0) && query.isLoading,
    isFetching: Boolean(enabled && owner > 0) && query.isFetching,
    error: query.error,
    refetch: query.refetch,
  }
}

/** Reads one authorization in full by its id — for a single row that needs the
 *  server's own copy (for example right after an edit). Optional: the list above
 *  already carries every stored row. */
export function usePatientAuthorizationRead(authorizationId, enabled = true) {
  const id = Number(authorizationId) || 0
  const query = useQuery({
    queryKey: [...queryKeys.patients.authorization(0, 'record'), 'byId', id],
    queryFn: async ({ signal }) =>
      normalizeAuthorizationRecord(await patientsApi.getPatientAuthorizationById(id, signal)),
    enabled: Boolean(enabled && id > 0),
    retry: 0,
  })
  return { record: query.data ?? null, isLoading: Boolean(enabled && id > 0) && query.isLoading, error: query.error }
}

/* ── round 34 · task 6 — eligibility (real service) ────────────────────────
 *
 *   usePatientEligibilityList(patientId, enabled)
 *        GetEligibilitybyId { pId }  → every stored eligibility record for the
 *        patient. The panel shows the newest one.
 *
 *   useEligibilityBenefits(patientEligibilityId)
 *        getEligibilityAndBenefitsById { patientEligibilityId } → that record
 *        with its `patientBenefits[]`.
 */
export function useSendEligibilityRequest(patientId) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: payload => patientsApi.sendEligibilityRequest(payload),
    retry: 0,
    onSuccess: () => {
      /* The check writes a result, so the list and every benefit read are stale. */
      queryClient.invalidateQueries({ queryKey: queryKeys.patients.eligibility(Number(patientId) || 0, 'list') })
      queryClient.invalidateQueries({ queryKey: queryKeys.patients.eligibility(0, 'detail') })
    }
  })
}

export function usePatientEligibilityList(patientId, enabled = true) {
  const id = Number(patientId) || 0
  const query = useQuery({
    queryKey: [...queryKeys.patients.eligibility(id, 'list'), 'list'],
    queryFn: ({ signal }) => patientsApi.getPatientEligibility(id, signal),
    enabled: Boolean(enabled && id > 0),
    staleTime: 30_000,
    retry: 0,
  })
  return {
    records: query.data ?? [],
    isLoading: Boolean(enabled && id > 0) && query.isLoading,
    isFetching: query.isFetching,
    error: query.error,
    refetch: query.refetch,
  }
}

export function useEligibilityBenefits(patientEligibilityId) {
  const id = Number(patientEligibilityId) || 0
  const query = useQuery({
    queryKey: [...queryKeys.patients.eligibility(0, 'detail'), 'record', id],
    queryFn: ({ signal }) => patientsApi.getEligibilityAndBenefits(id, signal),
    enabled: id > 0,
    staleTime: 30_000,
    retry: 0,
  })
  return {
    record: query.data ?? null,
    benefits: Array.isArray(query.data?.patientBenefits) ? query.data.patientBenefits : [],
    isLoading: id > 0 && query.isLoading,
    error: query.error,
  }
}


/* ─────────────────────────────────────────────────────────────────────────────
   ROUND 8 — tabs ke data hooks (Notes / Documents / Appointments / Messages /
   Medications / Clinical + audit history).

   Design ka koi taalluq nahi: ye sirf wohi kaam karte hain jo pehle tab ke andar
   `useState([])` kar raha tha — ab API se aata hai. Har hook wohi shakl deta hai
   jo tab ka JSX pehle se expect karta hai, is liye markup nahi badla.
   ───────────────────────────────────────────────────────────────────────────── */

const EMPTY_LIST = Object.freeze([])
const toPatientId = patientId => Number(patientId) > 0

/* Notes — read FormBuilder se, actions Patient/notes/{id}/{action} se. */
/* Form templates (note editor ka formId/versionId GUID picker). */
export function useClinicalNoteForms(enabled = true) {
  const query = useQuery({
    queryKey: ['patients', 'noteForms'],
    queryFn: ({ signal }) => patientsApi.getClinicalNoteForms({}, signal),
    enabled: Boolean(enabled),
    staleTime: 5 * 60_000
  })
  return { forms: query.data ?? EMPTY_LIST, isLoading: query.isLoading, error: query.error, refetch: query.refetch }
}

/* User list (POST /Users/getUsers) — "Add Note" dialog ke Users dropdown ke liye.
   Wahi normalization jo providers ka hai (id + name), aur failure par khaali list:
   dropdown khaali dikhe, screen crash na ho. */
export function usePatientUserOptions(enabled = true, practiceName = '', practiceLoading = false, userId = 0, practiceId = 0, practiceRows = null) {
  /* Contract §2: Assigned To ki list `POST /Users/patientAssignmentUsers` se
     (session practice ke active members). Practice id / naam body mein nahi jata.
     Purane arguments (practiceName/practiceId/practiceRows) sirf call-sites ki
     compatibility ke liye hain — inki koi request body nahi banti. */
  const query = useQuery({
    queryKey: ['patients', 'assignmentUsers'],
    queryFn: ({ signal }) => patientsApi.getPatientAssignmentUsers({}, signal),
    enabled: Boolean(enabled),
    staleTime: 5 * 60_000
  })
  const users = query.error ? [] : (query.data ?? EMPTY_LIST)
  return {
    users,
    isLoading: Boolean(enabled) && (Boolean(practiceLoading) || query.isLoading),
    error: query.error,
    refetch: query.refetch,
    debug: null,
    practiceName: String(practiceName || ''),
    practiceId: Number(practiceId) || 0
  }
}

export function useSignedInProfile(enabled = true) {
  const local = signedInProfileFromStorage()
  const query = useQuery({
    queryKey: ['patients', 'signedInProfile'],
    queryFn: ({ signal }) => patientsApi.getSignedInProfile(signal),
    enabled: Boolean(enabled && !local.id),
    staleTime: 30 * 60_000,
    retry: 0
  })
  const remote = query.error ? null : query.data
  const profile = local.id ? local : (remote || { id: 0, fullName: '', userName: '', userType: '', defaultPracticeId: 0, roleId: 0 })
  return {
    profile,
    userId: Number(profile.id) || 0,
    /* Order (currentPractice.js): JWT claim → profile ka defaultPracticeId →
       caller ki value. Profile yahan /auth/me se bhi aa sakta hai. */
    practiceId: currentPracticeId(Number(profile.defaultPracticeId) || 0),
    isLoading: !local.id && Boolean(enabled) && query.isLoading
  }
}

/* `authStorage` mein jo hai wohi — kuch invent nahi. */
function signedInProfileFromStorage() {
  try {
    const user = authStorage?.getUser?.()
    const id = Number(user?.id ?? user?.userId) || 0
    return {
      id: id > 0 ? id : 0,
      fullName: String(user?.fullName || user?.name || ''),
      userName: String(user?.userName || ''),
      userType: String(user?.userType || ''),
      defaultPracticeId: Number(user?.defaultPracticeId ?? user?.practiceId) || 0,
      roleId: Number(user?.roleId) || 0
    }
  } catch {
    return { id: 0, fullName: '', userName: '', userType: '', defaultPracticeId: 0, roleId: 0 }
  }
}

/* Signed-in practice — sirf session se (JWT claim / profile ka defaultPracticeId).
   Koi fallback nahi: jo value hai wohi jati hai. Naam sirf is liye chahiye ke
   `Users/getUsers` practice NAAM se filter karta hai — wo UserPractices se aata hai. */
export function useSessionPractice(enabled = true, userId = 0, profilePracticeId = 0) {
  const practiceId = currentPracticeId(Number(profilePracticeId) || 0)
  const owner = Number(userId) || 0
  const query = useQuery({
    queryKey: ['patients', 'sessionPracticeName', String(practiceId), String(owner)],
    queryFn: ({ signal }) => patientsApi.getUserPractices(signal, owner),
    enabled: Boolean(enabled && practiceId > 0 && owner > 0),
    staleTime: 10 * 60_000,
    retry: 0
  })
  const rows = Array.isArray(query.data) ? query.data : []
  const current = rows.find(row => Number(row?.practiceId) === practiceId)
  const practiceName = String(current?.practiceName || '')
  return {
    practiceId,
    practiceName,
    /* Round 49: practices response ki poori rows — Assigned To ki list isi se
       banti hai (user ki id/userName/roleName/providerName). */
    rows,
    current: current || null,
    userId: owner,
    /* practiceId mojood hai magar user nahi → request ruki hui hai, is liye
       UI par "loading" (jhoota "could not be resolved" nahi). */
    isLoading: Boolean(enabled) && practiceId > 0 && (owner <= 0 || query.isLoading)
  }
}

/* Referring providers (POST /Providers/getReferringProvidersList) — patient form
   ke "Referring Provider" dropdown ke liye. Practice scoped; failure par khaali
   list (dropdown khaali dikhe, form crash na ho). */
export function useReferringProviders(practiceId = 0, enabled = true) {
  /* Contract §1: dropdown ko practice ID nahi chahiye (server session se scoped).
     Purana `practiceId` argument sirf compatibility ke liye rakha hai. */
  const query = useQuery({
    queryKey: ['patients', 'referringProviders'],
    queryFn: ({ signal }) => patientsApi.getReferringProviders(0, {}, signal),
    enabled: Boolean(enabled),
    staleTime: 5 * 60_000
  })
  const providers = query.error ? [] : (query.data ?? EMPTY_LIST)
  return {
    referringProviders: providers,
    isLoading: Boolean(enabled) && query.isLoading,
    error: query.error,
    refetch: query.refetch
  }
}

/* Insurance coverage record + version — GET /PatientInsurance/{id}/coverage.
   Read-only strip ke liye; `version` isi se aati hai jo coverage save mein
   expectedVersion banti hai. */
export function useInsuranceCoverage(patientInsuranceId, enabled = true) {
  const owner = Number(patientInsuranceId) || 0
  const query = useQuery({
    queryKey: ['patients', 'insuranceCoverage', owner],
    queryFn: ({ signal }) => patientsApi.getInsuranceCoverage(owner, signal),
    enabled: Boolean(enabled && owner > 0),
    staleTime: 0,
    retry: 0
  })
  const raw = query.error ? null : (query.data ?? null)
  /* Envelope-tolerant: record seedha, ya {data}/{result} ke andar. */
  const record = (() => {
    let value = raw
    for (let depth = 0; depth < 3; depth += 1) {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return null
      if ('version' in value || 'patientInsuranceId' in value || 'coverageProfile' in value) return value
      value = value.data ?? value.result ?? null
    }
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null
  })()
  return {
    coverage: record,
    version: record?.version != null ? String(record.version) : '',
    isLoading: Boolean(enabled && owner > 0) && query.isLoading,
    error: query.error,
    refetch: query.refetch
  }
}

/* Card image upload / cancel — dono mutations, kyunki har call ek naya write
   hai (idempotencyKey har call par naya). */
export function useUploadInsuranceCardImages(patientInsuranceId) {
  const queryClient = useQueryClient()
  const mutation = useMutation({
    mutationFn: ({ files, expectedVersion }) =>
      patientsApi.uploadInsuranceCardImages(patientInsuranceId, files, { expectedVersion }),
    retry: 0,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['patients', 'insuranceCoverage', Number(patientInsuranceId) || 0] })
  })
  return mutation
}

export function useCancelInsuranceCardUpload(patientInsuranceId) {
  const mutation = useMutation({
    mutationFn: payload => patientsApi.cancelInsuranceCardUpload(patientInsuranceId, payload),
    retry: 0
  })
  return mutation
}

/* Coverage extras ka save — versioned + idempotent. */
export function useSaveInsuranceCoverage(patientInsuranceId) {
  const queryClient = useQueryClient()
  const mutation = useMutation({
    mutationFn: ({ changes, expectedVersion }) =>
      patientsApi.saveInsuranceCoverage(patientInsuranceId, changes, { expectedVersion }),
    retry: 0,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['patients', 'insuranceCoverage', Number(patientInsuranceId) || 0] })
  })
  return mutation
}

/* Patient ke ICD-10 diagnoses — GET /Diagnosis/GetDiagnosisbypatientId (note ke
   diagnosis picker ke liye). */
export function usePatientDiagnoses(patientId, enabled = true) {
  const id = Number(patientId) || 0
  const query = useQuery({
    queryKey: ['patients', 'diagnoses', id],
    queryFn: ({ signal }) => patientsApi.getPatientDiagnoses(id, signal),
    enabled: Boolean(enabled && id > 0),
    staleTime: 60_000
  })
  return {
    diagnoses: query.error ? EMPTY_LIST : (query.data ?? EMPTY_LIST),
    isLoading: Boolean(enabled) && query.isLoading,
    error: query.error,
    refetch: query.refetch
  }
}

/* Patient ke goals — POST /Goals/GetWorkspace (note ka goal picker). */
export function usePatientGoalWorkspace(patientId, enabled = true) {
  const id = Number(patientId) || 0
  const query = useQuery({
    queryKey: ['patients', 'goalsWorkspace', id],
    queryFn: ({ signal }) => patientsApi.getGoalsWorkspace(id, signal),
    enabled: Boolean(enabled && id > 0),
    staleTime: 60_000
  })
  const data = query.error ? null : query.data
  return {
    goals: data?.goals ?? EMPTY_LIST,
    /* goals[] khaali ho to template groups ke goals (note ke goal picker ka fallback). */
    templateGoals: data?.templateGoals ?? EMPTY_LIST,
    isLoading: Boolean(enabled) && query.isLoading,
    error: query.error,
    refetch: query.refetch
  }
}

/* Merge Tool ka patient search — **sirf jab user khud kahe** (Enter / Search
   button). Koi auto/debounce search nahi, minimum 3 characters.

   Yahan jaan boojh kar react-query use NAHI kiya: app ke react-query setup mein
   do versions mix ho rahe thay aur naya `useQuery` "observer.getOptimisticResult
   is not a function" throw kar raha tha. Seedha api call + AbortController se
   ye error khatam, aur behaviour bilkul wohi rehta hai (manual search, dedupe,
   stale response ignore). */
/* Merge Tool ki patient search ab alag module mein hai (react-query ke baghair).
   Yahan se sirf re-export — purane imports (agar koi ho) tootein nahi. */
export { usePatientMergeSearch } from './patientMergeSearch'

export function usePatientNotes(patientId, noteType = 'all', enabled = true) {
  const query = useQuery({
    queryKey: ['patients', 'notes', patientId, noteType],
    queryFn: ({ signal }) => patientsApi.getPatientClinicalNotes(patientId, { noteType: noteType === 'all' ? '' : noteType, page: 1, pageSize: 100 }, signal),
    enabled: Boolean(enabled && toPatientId(patientId)),
    staleTime: 0
  })

  return {
    notes: query.data ?? EMPTY_LIST,
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch
  }
}

/* Ek saved note ka poora record + us ka form/version definition — sirf tab
   fetch hota hai jab preview khola jaye (`enabled`). Patient ke notes read-only
   hain, is liye yahan koi mutation nahi. */
export function useClinicalNotePreview(note, enabled = true) {
  const responseId = note?.responseId ?? note?.id ?? null
  const formId = note?.formId ?? note?.form?.formId ?? null
  const versionId = note?.versionId ?? note?.form?.versionId ?? null
  const ready = Boolean(enabled && (responseId || formId))
  const query = useQuery({
    queryKey: ['patients', 'note-preview', responseId, formId, versionId],
    queryFn: async ({ signal }) => {
      /* 1) Note ka record (answers ke liye). Ye fail ho jaye to preview band na
         karein — form definition phir bhi list row ke formId/versionId se
         mangwa kar dikha sakte hain. Pehle yahan throw hone se GetForm kabhi
         call hi nahi hoti thi. */
      let record = null
      let detailError = null
      if (responseId) {
        try {
          record = await patientsApi.getPatientClinicalNoteDetail(responseId, signal)
        } catch (error) {
          if (error?.name === 'AbortError') throw error
          detailError = error
        }
      }

      /* 2) Form definition — hamesha (list row ya record, jo mile). */
      const ownerFormId = record?.formId ?? formId
      const ownerVersionId = record?.versionId ?? versionId
      if (!ownerFormId) throw new Error('This note does not name the form it was written on.')
      const form = await patientsApi.getClinicalNoteFormDetail(ownerFormId, ownerVersionId, signal)
      return { record, form, detailError }
    },
    enabled: ready,
    staleTime: 30_000,
    retry: 0
  })
  return {
    record: query.data?.record ?? null,
    form: query.data?.form ?? null,
    /* GetClinicalNote ki nakaami (agar hui) — sirf isi ko dikhana, poore preview
       ko fail nahi karna. */
    detailError: query.data?.detailError ?? null,
    isLoading: ready && query.isLoading,
    error: query.error,
    refetch: query.refetch
  }
}

export function usePatientNoteActions(patientId) {
  const queryClient = useQueryClient()
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['patients', 'notes', patientId] })

  const sign = useMutation({
    mutationFn: ({ noteId, payload }) => patientsApi.signPatientNote(patientId, noteId, payload),
    onSuccess: invalidate
  })
  const cosign = useMutation({
    mutationFn: ({ noteId, payload }) => patientsApi.cosignPatientNote(patientId, noteId, payload),
    onSuccess: invalidate
  })
  const pin = useMutation({
    mutationFn: ({ noteId, payload }) => patientsApi.pinPatientNote(patientId, noteId, payload),
    onSuccess: invalidate
  })
  const addendum = useMutation({
    mutationFn: ({ noteId, payload }) => patientsApi.addPatientNoteAddendum(patientId, noteId, payload),
    onSuccess: invalidate
  })

  return { sign, cosign, pin, addendum }
}

/* Documents */
export function usePatientDocuments(patientId, { category = 'all', enabled = true } = {}) {
  const query = useQuery({
    queryKey: ['patients', 'documents', patientId, category],
    queryFn: ({ signal }) => patientsApi.getPatientDocuments(patientId, { category, includeHistory: false, page: 1, pageSize: 50 }, signal),
    enabled: Boolean(enabled && toPatientId(patientId)),
    staleTime: 0
  })

  /* Handoff §5: response `{ items, page, pageSize, total }` — items hi documents hain.
     `category` ab server ko query param ke saath jata hai (request() ne query support
     liya hai); neeche wala filter sirf backup hai agar server category ignore kare. */
  const all = query.data?.items || query.data?.rows || (Array.isArray(query.data) ? query.data : EMPTY_LIST)
  const documents = category && category !== 'all'
    ? all.filter(doc => String(doc?.category || '').toLowerCase() === String(category).toLowerCase())
    : all

  return {
    documents,
    total: Number(query.data?.total ?? documents.length) || 0,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    error: query.error,
    refetch: query.refetch
  }
}

export function usePatientDocumentActions(patientId) {
  const queryClient = useQueryClient()
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['patients', 'documents', patientId] })

  const upload = useMutation({
    mutationFn: formData => patientsApi.uploadPatientDocument(patientId, formData),
    onSuccess: invalidate
  })
  const esign = useMutation({
    mutationFn: ({ documentId, payload }) => patientsApi.esignPatientDocument(patientId, documentId, payload),
    onSuccess: invalidate
  })
  const share = useMutation({
    mutationFn: ({ documentId, payload }) => patientsApi.sharePatientDocument(patientId, documentId, payload)
  })
  const annotate = useMutation({
    mutationFn: ({ documentId, payload }) => patientsApi.saveDocumentAnnotations(patientId, documentId, payload),
    onSuccess: invalidate
  })
  const remove = useMutation({
    mutationFn: ({ documentId, payload }) => patientsApi.deletePatientDocument(patientId, documentId, payload),
    onSuccess: invalidate
  })

  return { upload, esign, share, annotate, remove }
}

/* Appointments */
export function usePatientAppointments(patientId, { status = 'all', enabled = true } = {}) {
  const query = useQuery({
    queryKey: ['patients', 'appointments', patientId, status],
    queryFn: ({ signal }) => patientsApi.getPatientAppointments(patientId, { status, page: 1, pageSize: 100 }, signal),
    enabled: Boolean(enabled && toPatientId(patientId)),
    staleTime: 0
  })

  return {
    appointments: query.data?.items || query.data?.rows || (Array.isArray(query.data) ? query.data : EMPTY_LIST),
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch
  }
}

export function usePatientAppointmentActions(patientId) {
  const queryClient = useQueryClient()
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['patients', 'appointments', patientId] })

  return {
    book: useMutation({ mutationFn: payload => patientsApi.bookPatientAppointment(patientId, payload), onSuccess: invalidate }),
    cancel: useMutation({ mutationFn: ({ appointmentId, payload }) => patientsApi.cancelPatientAppointment(patientId, appointmentId, payload), onSuccess: invalidate }),
    noShow: useMutation({ mutationFn: ({ appointmentId, payload }) => patientsApi.noShowPatientAppointment(patientId, appointmentId, payload), onSuccess: invalidate }),
    copay: useMutation({ mutationFn: ({ appointmentId, payload }) => patientsApi.copayPatientAppointment(patientId, appointmentId, payload), onSuccess: invalidate })
  }
}

export function useAppointmentTypes(enabled = true) {
  const query = useQuery({
    queryKey: ['patients', 'appointmentTypes'],
    queryFn: ({ signal }) => patientsApi.getAppointmentTypes(signal),
    enabled,
    staleTime: 5 * 60_000
  })

  return { types: query.data?.items || (Array.isArray(query.data) ? query.data : EMPTY_LIST), isLoading: query.isLoading }
}

/* Messages */
export function usePatientMessages(patientId, enabled = true) {
  const query = useQuery({
    queryKey: ['patients', 'messages', patientId],
    queryFn: ({ signal }) => patientsApi.getPatientMessages(patientId, { page: 1, pageSize: 100 }, signal),
    enabled: Boolean(enabled && toPatientId(patientId)),
    staleTime: 0
  })

  return {
    messages: query.data?.items || query.data?.rows || (Array.isArray(query.data) ? query.data : EMPTY_LIST),
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch
  }
}

export function useSendPatientMessage(patientId) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: payload => patientsApi.sendPatientMessage(patientId, payload),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['patients', 'messages', patientId] })
  })
}

/* Medications + allergies */
export function usePatientMedications(patientId, { status = 'all', enabled = true } = {}) {
  const query = useQuery({
    queryKey: ['patients', 'medications', patientId, status],
    queryFn: ({ signal }) => patientsApi.getPatientMedications(patientId, { status, page: 1, pageSize: 200 }, signal),
    enabled: Boolean(enabled && toPatientId(patientId)),
    staleTime: 0
  })

  return {
    medications: query.data?.items || query.data?.rows || (Array.isArray(query.data) ? query.data : EMPTY_LIST),
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch
  }
}

export function usePatientAllergies(patientId, enabled = true) {
  const query = useQuery({
    queryKey: ['patients', 'allergies', patientId],
    queryFn: ({ signal }) => patientsApi.getPatientAllergies(patientId, signal),
    enabled: Boolean(enabled && toPatientId(patientId)),
    staleTime: 0
  })

  return {
    allergies: query.data?.items || (Array.isArray(query.data) ? query.data : EMPTY_LIST),
    isLoading: query.isLoading,
    error: query.error,
    refetch: query.refetch
  }
}

export function usePatientMedicationActions(patientId) {
  const queryClient = useQueryClient()
  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['patients', 'medications', patientId] })
    queryClient.invalidateQueries({ queryKey: ['patients', 'allergies', patientId] })
  }

  return {
    saveMedication: useMutation({ mutationFn: payload => patientsApi.savePatientMedication(patientId, payload), onSuccess: invalidate }),
    discontinue: useMutation({ mutationFn: ({ medId, payload }) => patientsApi.discontinuePatientMedication(patientId, medId, payload), onSuccess: invalidate }),
    reconcile: useMutation({ mutationFn: payload => patientsApi.reconcilePatientMedications(patientId, payload), onSuccess: invalidate }),
    saveAllergy: useMutation({ mutationFn: payload => patientsApi.savePatientAllergy(patientId, payload), onSuccess: invalidate })
  }
}

/* Clinical — problems / vitals / immunizations / consents / timeline / labs / claims */
export function usePatientProblems(patientId, enabled = true) {
  const query = useQuery({
    queryKey: ['patients', 'problems', patientId],
    queryFn: ({ signal }) => patientsApi.getPatientProblems(patientId, { page: 1, pageSize: 100 }, signal),
    enabled: Boolean(enabled && toPatientId(patientId)),
    staleTime: 0
  })
  return { problems: query.data?.items || (Array.isArray(query.data) ? query.data : EMPTY_LIST), isLoading: query.isLoading, error: query.error, refetch: query.refetch }
}

export function usePatientVitals(patientId, enabled = true) {
  const query = useQuery({
    queryKey: ['patients', 'vitals', patientId],
    queryFn: ({ signal }) => patientsApi.getPatientVitals(patientId, { page: 1, pageSize: 100 }, signal),
    enabled: Boolean(enabled && toPatientId(patientId)),
    staleTime: 0
  })
  return { vitals: query.data?.items || (Array.isArray(query.data) ? query.data : EMPTY_LIST), isLoading: query.isLoading, error: query.error, refetch: query.refetch }
}

export function usePatientImmunizations(patientId, enabled = true) {
  const query = useQuery({
    queryKey: ['patients', 'immunizations', patientId],
    queryFn: ({ signal }) => patientsApi.getPatientImmunizations(patientId, { page: 1, pageSize: 100 }, signal),
    enabled: Boolean(enabled && toPatientId(patientId)),
    staleTime: 0
  })
  return { immunizations: query.data?.items || (Array.isArray(query.data) ? query.data : EMPTY_LIST), isLoading: query.isLoading, error: query.error, refetch: query.refetch }
}

export function usePatientConsents(patientId, enabled = true) {
  const query = useQuery({
    queryKey: ['patients', 'consents', patientId],
    queryFn: ({ signal }) => patientsApi.getPatientConsents(patientId, signal),
    enabled: Boolean(enabled && toPatientId(patientId)),
    staleTime: 0
  })
  return { consents: query.data ?? null, isLoading: query.isLoading, error: query.error, refetch: query.refetch }
}

export function usePatientTimeline(patientId, enabled = true) {
  const query = useQuery({
    queryKey: ['patients', 'timeline', patientId],
    queryFn: ({ signal }) => patientsApi.getPatientTimeline(patientId, signal),
    enabled: Boolean(enabled && toPatientId(patientId)),
    staleTime: 0
  })
  return { timeline: query.data?.items || (Array.isArray(query.data) ? query.data : EMPTY_LIST), isLoading: query.isLoading, error: query.error, refetch: query.refetch }
}

export function usePatientClaims(patientId, enabled = true) {
  const query = useQuery({
    queryKey: ['patients', 'claims', patientId],
    queryFn: ({ signal }) => patientsApi.getPatientClaims(patientId, signal),
    enabled: Boolean(enabled && toPatientId(patientId)),
    staleTime: 0
  })
  return { claims: query.data?.items || (Array.isArray(query.data) ? query.data : EMPTY_LIST), isLoading: query.isLoading, error: query.error, refetch: query.refetch }
}

export function usePatientClinicalActions(patientId) {
  const queryClient = useQueryClient()
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['patients'] })

  return {
    saveProblem: useMutation({ mutationFn: payload => patientsApi.savePatientProblem(patientId, payload), onSuccess: invalidate }),
    saveVital: useMutation({ mutationFn: payload => patientsApi.savePatientVital(patientId, payload), onSuccess: invalidate }),
    saveImmunization: useMutation({ mutationFn: payload => patientsApi.savePatientImmunization(patientId, payload), onSuccess: invalidate }),
    saveConsents: useMutation({ mutationFn: payload => patientsApi.savePatientConsents(patientId, payload), onSuccess: invalidate })
  }
}

/* Audit history (General tab ka Change History block) */
export function usePatientAuditHistory(patientId, enabled = true) {
  const query = useQuery({
    queryKey: ['patients', 'audit', patientId],
    queryFn: ({ signal }) => patientsApi.getPatientAuditHistory(patientId, signal),
    enabled: Boolean(enabled && toPatientId(patientId)),
    staleTime: 0
  })
  return { history: query.data?.items || (Array.isArray(query.data) ? query.data : EMPTY_LIST), isLoading: query.isLoading, error: query.error, refetch: query.refetch }
}
