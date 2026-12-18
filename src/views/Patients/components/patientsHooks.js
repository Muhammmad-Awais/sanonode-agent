/**
 * patientsHooks.js — every Patients-module hook, inside the module.
 * ============================================================================
 * ROUND 8: har tab aur har button ka data layer yahin hai. Sab hooks wohi
 * `patientsApi` call karte hain (jo swagger ke endpoints par chalta hai), is liye
 * Network tab mein har click ki request nazar aati hai.
 *
 *   round 33/34 wale hooks (search, detail, insurance, authorization, eligibility)
 *   bilkul waise hi hain — sirf signature barqarar rakhne ke liye.
 *
 *   naye hooks (round 8) — tab-wise:
 *     Notes        usePatientClinicalNotes, useNoteActions
 *     Documents    usePatientDocuments, useDocumentActions
 *     Appointments usePatientAppointments, useAppointmentActions, useSchedulerMeta
 *     Messages     usePatientMessages, useSendPatientMessage, usePatientChats
 *     Medications  usePatientMedications, useMedicationActions, usePatientAllergies
 *     Clinical     usePatientProblems, usePatientVitals, usePatientImmunizations,
 *                  useClinicalActions, usePatientTimeline
 *     Misc         usePatientAuditHistory, usePatientConsents, usePortalInvite,
 *                  usePatientDisplayFields, usePatientDuplicateCheck
 *
 * Har mutation ke baad related query invalidate hoti hai, is liye UI khud refresh
 * hota hai — user ko page reload nahi karna parta.
 * ============================================================================
 */

import { useCallback, useMemo, useRef, useState } from 'react'
import { keepPreviousData, useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'

import { queryKeys } from '../../../query/queryKeys'
import { patientsApi } from '../patientsApi'
import { currentPracticeId } from '../currentPractice'
import { normalizeAuthorizationRecord } from '../insuranceHelpers'
import { normalizeAuthorizationList } from '../insuranceConstants'

/* ── shared keys (round 8) ──────────────────────────────────────────────── */
const K = {
  notes: (patientId, noteType) => ['patients', 'notes', String(patientId || 0), noteType || 'all'],
  documents: (patientId, filter) => ['patients', 'documents', String(patientId || 0), filter || {}],
  appointments: (patientId, filter) => ['patients', 'appointments', String(patientId || 0), filter || {}],
  messages: (patientId) => ['patients', 'messages', String(patientId || 0)],
  chats: () => ['patients', 'chats'],
  medications: (patientId, status) => ['patients', 'medications', String(patientId || 0), status || 'all'],
  allergies: (patientId) => ['patients', 'allergies', String(patientId || 0)],
  problems: (patientId) => ['patients', 'problems', String(patientId || 0)],
  vitals: (patientId) => ['patients', 'vitals', String(patientId || 0)],
  immunizations: (patientId) => ['patients', 'immunizations', String(patientId || 0)],
  timeline: (patientId) => ['patients', 'timeline', String(patientId || 0)],
  audit: (patientId) => ['patients', 'audit', String(patientId || 0)],
  consents: (patientId) => ['patients', 'consents', String(patientId || 0)],
  displayFields: () => ['patients', 'displayFields'],
  appointmentTypes: () => ['patients', 'appointmentTypes']
}

const hasId = id => Number(id) > 0

/* Stable references — `query.data ?? EMPTY_LIST` har render naya array deta hai, jisse
   useEffect/useMemo loops bante hain. */
const EMPTY_LIST = Object.freeze([])
const EMPTY_OBJECT = Object.freeze({})

/* ── round 33 surface, unchanged behaviour ───────────────────────────────── */

export function usePatientSearch(criteria) {
  const query = useQuery({
    queryKey: queryKeys.patients.search(criteria),
    queryFn: ({ signal }) => patientsApi.searchPatients(criteria, signal),
    placeholderData: keepPreviousData,
    staleTime: 30_000
  })

  return {
    rows: query.data ?? EMPTY_LIST,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    isFetched: query.isFetched,
    error: query.error,
    refetch: query.refetch
  }
}

export function useProviders(practiceId = 0, enabled = true) {
  const owner = Number(practiceId) || currentPracticeId()
  const query = useQuery({
    queryKey: [...queryKeys.patients.providers(), String(owner)],
    queryFn: ({ signal }) => patientsApi.getProviders(owner, signal),
    enabled: Boolean(enabled)
  })

  return {
    providers: query.error ? [] : (query.data ?? EMPTY_LIST),
    isLoading: Boolean(enabled) && query.isLoading,
    isFetching: Boolean(enabled) && query.isFetching,
    error: query.error,
    refetch: query.refetch
  }
}

export function usePatientRecord(id) {
  const idOk = hasId(id)
  const query = useQuery({
    queryKey: queryKeys.patients.detail(id),
    queryFn: ({ signal }) => patientsApi.getPatientById(id, signal),
    enabled: idOk,
    staleTime: 0,
    gcTime: 5 * 60_000
  })

  return {
    record: query.data ?? null,
    isLoading: idOk && query.isLoading,
    error: query.error
  }
}

export function useSavePatient() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: payload => patientsApi.savePatient(payload),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.patients.all })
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
    refetchOnReconnect: false
  })

  return {
    records: query.error ? [] : (query.data ?? EMPTY_LIST),
    isLoading: enabled && query.isLoading,
    isFetching: enabled && query.isFetching,
    isSuccess: enabled && query.isSuccess && !query.error,
    dataUpdatedAt: query.dataUpdatedAt,
    error: query.error,
    refetch: query.refetch
  }
}

export function usePatientInsurancePlans(active = true) {
  const query = useQuery({
    queryKey: queryKeys.patients.insurancePlans(),
    queryFn: ({ signal }) => patientsApi.getInsurancePlans(signal),
    enabled: Boolean(active),
    staleTime: 5 * 60_000
  })

  return {
    plans: query.error ? [] : (query.data ?? EMPTY_LIST),
    isLoading: Boolean(active) && query.isLoading,
    isFetching: Boolean(active) && query.isFetching,
    error: query.error,
    refetch: query.refetch
  }
}

export function useSavePatientInsurance(patientId, type) {
  const queryClient = useQueryClient()
  const key = queryKeys.patients.insuranceByType(patientId, type)
  const refreshRef = useRef(null)
  const mutation = useMutation({
    mutationFn: payload => patientsApi.savePatientInsurance(payload),
    retry: 0,
    onSuccess: (saved, payload) => {
      const id = Number(saved?.id ?? saved?.data?.id ?? saved?.result?.id ?? saved?.patientInsuranceId) || 0
      if (id) {
        const stored = (() => {
          const current = queryClient.getQueryData(key)
          const list = Array.isArray(current) ? current : []
          const row = { ...payload, id }
          return list
            .map(item => (Number(item?.id) === id ? { ...item, ...row } : item))
            .concat(list.some(item => Number(item?.id) === id) ? [] : [row])
        })()
        queryClient.setQueryData(key, stored)
      }
      refreshRef.current = queryClient.invalidateQueries({ queryKey: key, exact: true })
      return refreshRef.current
    },
    onError: error =>
      error?.outcomeUnknown || error?.status >= 500
        ? queryClient.invalidateQueries({ queryKey: key, exact: true })
        : undefined
  })
  return {
    ...mutation,
    waitForRefresh: () => refreshRef.current || Promise.resolve(),
    getRefreshState: () => queryClient.getQueryState(key)
  }
}

export function useSavePatientAuthorization(patientId, type) {
  const queryClient = useQueryClient()
  const authKey = patientId && type ? queryKeys.patients.authorization(patientId, type) : null
  const insuranceKey = queryKeys.patients.insuranceByType(patientId, type)
  const mutation = useMutation({
    mutationFn: ({ values, patientInsuranceId }) => patientsApi.savePatientAuthorization(values, patientInsuranceId),
    retry: 0,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: insuranceKey, exact: true })
      if (authKey) queryClient.invalidateQueries({ queryKey: authKey })
    },
    onError: error => {
      if (error?.outcomeUnknown || error?.status >= 500) {
        queryClient.invalidateQueries({ queryKey: insuranceKey, exact: true })
        if (authKey) queryClient.invalidateQueries({ queryKey: authKey })
      }
    }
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

export function usePatientAuthorizationList(patientInsuranceId, enabled = true) {
  const owner = Number(patientInsuranceId) || 0
  const query = useQuery({
    queryKey: [...queryKeys.patients.authorization(owner, 'list'), 'byInsurance'],
    queryFn: async ({ signal }) =>
      normalizeAuthorizationList(await patientsApi.getPatientAuthorizationsByInsuranceId(owner, signal)),
    enabled: Boolean(enabled && owner > 0),
    retry: 0
  })

  return {
    records: query.error ? [] : (query.data ?? EMPTY_LIST),
    isLoading: Boolean(enabled && owner > 0) && query.isLoading,
    isFetching: Boolean(enabled && owner > 0) && query.isFetching,
    error: query.error,
    refetch: query.refetch
  }
}

export function usePatientAuthorizationRead(authorizationId, enabled = true) {
  const id = Number(authorizationId) || 0
  const query = useQuery({
    queryKey: [...queryKeys.patients.authorization(0, 'record'), 'byId', id],
    queryFn: async ({ signal }) =>
      normalizeAuthorizationRecord(await patientsApi.getPatientAuthorizationById(id, signal)),
    enabled: Boolean(enabled && id > 0),
    retry: 0
  })
  return { record: query.data ?? null, isLoading: Boolean(enabled && id > 0) && query.isLoading, error: query.error }
}

export function useSendEligibilityRequest(patientId) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: payload => patientsApi.sendEligibilityRequest(payload),
    retry: 0,
    onSuccess: () => {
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
    retry: 0
  })
  return {
    records: query.data ?? EMPTY_LIST,
    isLoading: Boolean(enabled && id > 0) && query.isLoading,
    isFetching: query.isFetching,
    error: query.error,
    refetch: query.refetch
  }
}

export function useEligibilityBenefits(patientEligibilityId) {
  const id = Number(patientEligibilityId) || 0
  const query = useQuery({
    queryKey: [...queryKeys.patients.eligibility(0, 'detail'), 'record', id],
    queryFn: ({ signal }) => patientsApi.getEligibilityAndBenefits(id, signal),
    enabled: id > 0,
    staleTime: 30_000,
    retry: 0
  })
  return {
    record: query.data ?? null,
    benefits: Array.isArray(query.data?.patientBenefits) ? query.data.patientBenefits : [],
    isLoading: id > 0 && query.isLoading,
    error: query.error
  }
}

/* ══════════════════════════════════════════════════════════════════════════
   ROUND 8 — Notes
   ══════════════════════════════════════════════════════════════════════════ */

/** POST /FormBuilder/GetPatientClinicalNotes — noteType = care_plan | doctor_visit | … */
export function usePatientClinicalNotes(patientId, { noteType = '', pageSize = 50 } = {}, enabled = true) {
  const id = Number(patientId) || 0
  const query = useQuery({
    queryKey: K.notes(id, noteType),
    queryFn: ({ signal }) => patientsApi.getPatientClinicalNotes(id, { noteType, pageSize }, signal),
    enabled: Boolean(enabled && id > 0),
    staleTime: 15_000,
    retry: 0
  })

  return {
    notes: query.data ?? EMPTY_LIST,
    isLoading: Boolean(enabled && id > 0) && query.isLoading,
    isFetching: query.isFetching,
    error: query.error,
    refetch: query.refetch
  }
}

/** Notes ke actions: sign / cosign / pin / addendum — har ek apna endpoint */
export function useNoteActions(patientId) {
  const queryClient = useQueryClient()
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['patients', 'notes', String(patientId || 0)] })

  const sign = useMutation({
    mutationFn: ({ noteId, expectedRevision, expectedResponseHash }) =>
      patientsApi.signPatientNote(patientId, noteId, { expectedRevision, expectedResponseHash }),
    retry: 0,
    onSuccess: refresh
  })
  const cosign = useMutation({
    mutationFn: ({ noteId, expectedRevision, expectedResponseHash }) =>
      patientsApi.cosignPatientNote(patientId, noteId, { expectedRevision, expectedResponseHash }),
    retry: 0,
    onSuccess: refresh
  })
  const pin = useMutation({
    mutationFn: ({ noteId, pinned, expectedRevision }) =>
      patientsApi.pinPatientNote(patientId, noteId, { pinned, expectedRevision }),
    retry: 0,
    onSuccess: refresh
  })
  const addendum = useMutation({
    mutationFn: ({ noteId, text, expectedRevision }) =>
      patientsApi.addPatientNoteAddendum(patientId, noteId, { text, expectedRevision }),
    retry: 0,
    onSuccess: refresh
  })

  return { sign, cosign, pin, addendum, refresh }
}

/* ══════════════════════════════════════════════════════════════════════════
   ROUND 8 — Documents
   ══════════════════════════════════════════════════════════════════════════ */

export function usePatientDocuments(patientId, { category = 'all', includeHistory = false, pageSize = 50 } = {}, enabled = true) {
  const id = Number(patientId) || 0
  const filter = { category, includeHistory, pageSize }
  const query = useQuery({
    queryKey: K.documents(id, filter),
    queryFn: ({ signal }) => patientsApi.getPatientDocuments(id, filter, signal),
    enabled: Boolean(enabled && id > 0),
    staleTime: 10_000,
    retry: 0
  })

  return {
    documents: query.data ?? EMPTY_LIST,
    isLoading: Boolean(enabled && id > 0) && query.isLoading,
    isFetching: query.isFetching,
    error: query.error,
    refetch: query.refetch
  }
}

export function useDocumentActions(patientId) {
  const queryClient = useQueryClient()
  const refresh = useCallback(
    () => queryClient.invalidateQueries({ queryKey: ['patients', 'documents', String(patientId || 0)] }),
    [queryClient, patientId]
  )

  const upload = useMutation({
    mutationFn: ({ file, category, folder, linkedTo, expiryDate }) => {
      const formData = new FormData()
      formData.append('file', file)
      formData.append('category', category || 'other')
      if (folder) formData.append('folder', folder)
      if (linkedTo) formData.append('linkedTo', linkedTo)
      if (expiryDate) formData.append('expiryDate', expiryDate)
      return patientsApi.uploadPatientDocument(patientId, formData)
    },
    retry: 0,
    onSuccess: refresh
  })

  const esign = useMutation({
    mutationFn: ({ documentId, expectedVersion }) => patientsApi.esignPatientDocument(patientId, documentId, { expectedVersion }),
    retry: 0,
    onSuccess: refresh
  })

  const share = useMutation({
    mutationFn: ({ documentId, expectedVersion, expiresInHours }) =>
      patientsApi.sharePatientDocument(patientId, documentId, { expectedVersion, expiresInHours }),
    retry: 0
  })

  const remove = useMutation({
    mutationFn: ({ documentId, expectedVersion }) => patientsApi.deletePatientDocument(patientId, documentId, { expectedVersion }),
    retry: 0,
    onSuccess: refresh
  })

  const annotate = useMutation({
    mutationFn: ({ documentId, expectedVersion, annotations }) =>
      patientsApi.saveDocumentAnnotations(patientId, documentId, { expectedVersion, annotations }),
    retry: 0,
    onSuccess: refresh
  })

  return { upload, esign, share, remove, annotate, refresh }
}

/* ══════════════════════════════════════════════════════════════════════════
   ROUND 8 — Appointments
   ══════════════════════════════════════════════════════════════════════════ */

export function usePatientAppointments(patientId, { status = 'all', pageSize = 50 } = {}, enabled = true) {
  const id = Number(patientId) || 0
  const filter = { status, pageSize }
  const query = useQuery({
    queryKey: K.appointments(id, filter),
    queryFn: ({ signal }) => patientsApi.getPatientAppointments(id, filter, signal),
    enabled: Boolean(enabled && id > 0),
    staleTime: 10_000,
    retry: 0
  })

  return {
    appointments: query.data ?? EMPTY_LIST,
    isLoading: Boolean(enabled && id > 0) && query.isLoading,
    isFetching: query.isFetching,
    error: query.error,
    refetch: query.refetch
  }
}

export function useAppointmentActions(patientId) {
  const queryClient = useQueryClient()
  const refresh = useCallback(
    () => queryClient.invalidateQueries({ queryKey: ['patients', 'appointments', String(patientId || 0)] }),
    [queryClient, patientId]
  )

  const book = useMutation({
    mutationFn: payload => patientsApi.bookPatientAppointment(patientId, payload),
    retry: 0,
    onSuccess: refresh
  })
  const recurring = useMutation({
    mutationFn: payload => patientsApi.createRecurringAppointments({ ...payload, patientId }),
    retry: 0,
    onSuccess: refresh
  })
  const cancel = useMutation({
    mutationFn: ({ appointmentId, expectedVersion, reason }) =>
      patientsApi.cancelPatientAppointment(patientId, appointmentId, { expectedVersion, reason }),
    retry: 0,
    onSuccess: refresh
  })
  const noShow = useMutation({
    mutationFn: ({ appointmentId, expectedVersion, reason }) =>
      patientsApi.noShowPatientAppointment(patientId, appointmentId, { expectedVersion, reason }),
    retry: 0,
    onSuccess: refresh
  })
  const copay = useMutation({
    mutationFn: ({ appointmentId, expectedVersion, collected, reason }) =>
      patientsApi.copayPatientAppointment(patientId, appointmentId, { expectedVersion, collected, reason }),
    retry: 0,
    onSuccess: refresh
  })
  const waitlist = useMutation({
    mutationFn: payload => patientsApi.addToWaitlist({ ...payload, patientId }),
    retry: 0
  })

  return { book, recurring, cancel, noShow, copay, waitlist, refresh }
}

/** GET /Scheduler/appointment-types — book form ka dropdown (API se) */
export function useAppointmentTypes(enabled = true) {
  const query = useQuery({
    queryKey: K.appointmentTypes(),
    queryFn: ({ signal }) => patientsApi.getAppointmentTypes(signal),
    enabled: Boolean(enabled),
    staleTime: 5 * 60_000,
    retry: 0
  })
  return { types: query.error ? [] : (query.data ?? EMPTY_LIST), isLoading: query.isLoading, error: query.error }
}

/* ══════════════════════════════════════════════════════════════════════════
   ROUND 8 — Messages
   ══════════════════════════════════════════════════════════════════════════ */

export function usePatientMessages(patientId, { pageSize = 50 } = {}, enabled = true) {
  const id = Number(patientId) || 0
  const query = useQuery({
    queryKey: K.messages(id),
    queryFn: ({ signal }) => patientsApi.getPatientMessages(id, { pageSize }, signal),
    enabled: Boolean(enabled && id > 0),
    staleTime: 10_000,
    retry: 0
  })
  return {
    messages: query.data ?? EMPTY_LIST,
    isLoading: Boolean(enabled && id > 0) && query.isLoading,
    isFetching: query.isFetching,
    error: query.error,
    refetch: query.refetch
  }
}

export function useSendPatientMessage(patientId) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: payload => patientsApi.sendPatientMessage(patientId, payload),
    retry: 0,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['patients', 'messages', String(patientId || 0)] })
  })
}

/** GET /Messages/GetPatientChats — practice ke patient threads */
export function usePatientChats(enabled = true) {
  const query = useQuery({
    queryKey: K.chats(),
    queryFn: ({ signal }) => patientsApi.getPatientChats(signal),
    enabled: Boolean(enabled),
    staleTime: 30_000,
    retry: 0
  })
  return { chats: query.error ? [] : (query.data ?? EMPTY_LIST), isLoading: query.isLoading, error: query.error }
}

/* ══════════════════════════════════════════════════════════════════════════
   ROUND 8 — Medications & allergies
   ══════════════════════════════════════════════════════════════════════════ */

export function usePatientMedications(patientId, { status = 'all', pageSize = 100 } = {}, enabled = true) {
  const id = Number(patientId) || 0
  const query = useQuery({
    queryKey: K.medications(id, status),
    queryFn: ({ signal }) => patientsApi.getPatientMedications(id, { status, pageSize }, signal),
    enabled: Boolean(enabled && id > 0),
    staleTime: 10_000,
    retry: 0
  })
  return {
    medications: query.data ?? EMPTY_LIST,
    isLoading: Boolean(enabled && id > 0) && query.isLoading,
    isFetching: query.isFetching,
    error: query.error,
    refetch: query.refetch
  }
}

export function usePatientAllergies(patientId, enabled = true) {
  const id = Number(patientId) || 0
  const query = useQuery({
    queryKey: K.allergies(id),
    queryFn: ({ signal }) => patientsApi.getPatientAllergies(id, signal),
    enabled: Boolean(enabled && id > 0),
    staleTime: 10_000,
    retry: 0
  })
  return {
    allergies: query.data ?? EMPTY_LIST,
    isLoading: Boolean(enabled && id > 0) && query.isLoading,
    error: query.error,
    refetch: query.refetch
  }
}

export function useMedicationActions(patientId) {
  const queryClient = useQueryClient()
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['patients', 'medications', String(patientId || 0)] })
    queryClient.invalidateQueries({ queryKey: K.allergies(patientId) })
  }
  const save = useMutation({
    mutationFn: payload => patientsApi.savePatientMedication(patientId, payload),
    retry: 0,
    onSuccess: refresh
  })
  const discontinue = useMutation({
    mutationFn: ({ medId, expectedVersion, reason, endDate }) =>
      patientsApi.discontinuePatientMedication(patientId, medId, { expectedVersion, reason, endDate }),
    retry: 0,
    onSuccess: refresh
  })
  const reconcile = useMutation({
    mutationFn: payload => patientsApi.reconcilePatientMedications(patientId, payload),
    retry: 0,
    onSuccess: refresh
  })
  const saveAllergy = useMutation({
    mutationFn: payload => patientsApi.savePatientAllergy(patientId, payload),
    retry: 0,
    onSuccess: refresh
  })
  return { save, discontinue, reconcile, saveAllergy, refresh }
}

/* ══════════════════════════════════════════════════════════════════════════
   ROUND 8 — Clinical & history
   ══════════════════════════════════════════════════════════════════════════ */

const clinicalQuery = (patientId, key, fetcher, enabled = true) => {
  const id = Number(patientId) || 0
  // eslint-disable-next-line react-hooks/rules-of-hooks
  return useQuery({
    queryKey: key(id),
    queryFn: ({ signal }) => fetcher(id, signal),
    enabled: Boolean(enabled && id > 0),
    staleTime: 10_000,
    retry: 0
  })
}

export function usePatientProblems(patientId, enabled = true) {
  const query = clinicalQuery(patientId, K.problems, (id, signal) => patientsApi.getPatientProblems(id, {}, signal), enabled)
  return { problems: query.data ?? EMPTY_LIST, isLoading: query.isLoading, error: query.error, refetch: query.refetch }
}

export function usePatientVitals(patientId, enabled = true) {
  const query = clinicalQuery(patientId, K.vitals, (id, signal) => patientsApi.getPatientVitals(id, {}, signal), enabled)
  return { vitals: query.data ?? EMPTY_LIST, isLoading: query.isLoading, error: query.error, refetch: query.refetch }
}

export function usePatientImmunizations(patientId, enabled = true) {
  const query = clinicalQuery(patientId, K.immunizations, (id, signal) => patientsApi.getPatientImmunizations(id, {}, signal), enabled)
  return { immunizations: query.data ?? EMPTY_LIST, isLoading: query.isLoading, error: query.error, refetch: query.refetch }
}

export function usePatientDiagnoses(patientId, enabled = true) {
  const query = clinicalQuery(patientId, key => ['patients', 'diagnoses', String(key)], (id, signal) => patientsApi.getPatientDiagnoses(id, signal), enabled)
  return { diagnoses: query.data ?? EMPTY_LIST, isLoading: query.isLoading, error: query.error, refetch: query.refetch }
}

export function usePatientClaims(patientId, enabled = true) {
  const query = clinicalQuery(patientId, key => ['patients', 'claims', String(key)], (id, signal) => patientsApi.getPatientClaims(id, signal), enabled)
  return { claims: query.data ?? EMPTY_LIST, isLoading: query.isLoading, error: query.error, refetch: query.refetch }
}

export function usePatientTimeline(patientId, enabled = true) {
  const query = clinicalQuery(patientId, K.timeline, (id, signal) => patientsApi.getPatientTimeline(id, signal), enabled)
  return { events: query.data ?? EMPTY_LIST, isLoading: query.isLoading, error: query.error, refetch: query.refetch }
}

export function useClinicalActions(patientId) {
  const queryClient = useQueryClient()
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: K.problems(patientId) })
    queryClient.invalidateQueries({ queryKey: K.vitals(patientId) })
    queryClient.invalidateQueries({ queryKey: K.immunizations(patientId) })
    queryClient.invalidateQueries({ queryKey: K.timeline(patientId) })
  }

  const saveProblem = useMutation({
    mutationFn: payload => patientsApi.savePatientProblem(patientId, payload),
    retry: 0,
    onSuccess: refresh
  })
  const saveVital = useMutation({
    mutationFn: payload => patientsApi.savePatientVital(patientId, payload),
    retry: 0,
    onSuccess: refresh
  })
  const saveImmunization = useMutation({
    mutationFn: payload => patientsApi.savePatientImmunization(patientId, payload),
    retry: 0,
    onSuccess: refresh
  })
  const saveConsents = useMutation({
    mutationFn: payload => patientsApi.savePatientConsents(patientId, payload),
    retry: 0,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: K.consents(patientId) })
  })

  return { saveProblem, saveVital, saveImmunization, saveConsents, refresh }
}

/* ══════════════════════════════════════════════════════════════════════════
   ROUND 8 — misc (audit, consents, portal, display fields, duplicates)
   ══════════════════════════════════════════════════════════════════════════ */

export function usePatientAuditHistory(patientId, { pageSize = 25 } = {}, enabled = true) {
  const id = Number(patientId) || 0
  const query = useQuery({
    queryKey: K.audit(id),
    queryFn: ({ signal }) => patientsApi.getPatientAuditHistory(id, { pageSize }, signal),
    enabled: Boolean(enabled && id > 0),
    staleTime: 30_000,
    retry: 0
  })
  return { history: query.data ?? EMPTY_LIST, isLoading: query.isLoading, error: query.error, refetch: query.refetch }
}

export function usePatientConsents(patientId, enabled = true) {
  const id = Number(patientId) || 0
  const query = useQuery({
    queryKey: K.consents(id),
    queryFn: ({ signal }) => patientsApi.getPatientConsents(id, signal),
    enabled: Boolean(enabled && id > 0),
    staleTime: 30_000,
    retry: 0
  })
  return { consents: query.data ?? EMPTY_OBJECT, isLoading: query.isLoading, error: query.error, refetch: query.refetch }
}

export function usePortalInvite(patientId) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => patientsApi.inviteToPortal(patientId),
    retry: 0,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: K.audit(patientId) })
  })
}

export function usePatientDisplayFields() {
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: K.displayFields(),
    queryFn: ({ signal }) => patientsApi.getPatientDisplayFields(signal),
    staleTime: 5 * 60_000,
    retry: 0
  })
  const save = useMutation({
    mutationFn: fields => patientsApi.savePatientDisplayFields(fields),
    retry: 0,
    onSuccess: (_, fields) => queryClient.setQueryData(K.displayFields(), fields)
  })
  return { fields: query.data ?? EMPTY_LIST, isLoading: query.isLoading, error: query.error, save }
}

/** Duplicate check — debounced field pair ke liye (results tab mein dikhte hain) */
export function usePatientDuplicateCheck() {
  const [query, setQuery] = useState(null)
  const run = useCallback(payload => setQuery(payload), [])
  const result = useQuery({
    queryKey: ['patients', 'duplicates', query],
    queryFn: ({ signal }) => patientsApi.checkPatientDuplicates(query || {}, signal),
    enabled: Boolean(query && query.legalFirstName && query.legalLastName),
    staleTime: 30_000,
    retry: 0
  })
  const clear = useCallback(() => setQuery(null), [])
  return {
    check: run,
    clear,
    duplicates: result.data ?? EMPTY_LIST,
    isLoading: result.isFetching,
    error: result.error
  }
}

/** Ek hi click par kai reads (audit + timeline) — Profile/Overview card ke liye */
export function usePatientOverview(patientId, enabled = true) {
  const id = Number(patientId) || 0
  const [timeline, audit] = useQueries({
    queries: [
      {
        queryKey: K.timeline(id),
        queryFn: ({ signal }) => patientsApi.getPatientTimeline(id, signal),
        enabled: Boolean(enabled && id > 0),
        staleTime: 30_000,
        retry: 0
      },
      {
        queryKey: K.audit(id),
        queryFn: ({ signal }) => patientsApi.getPatientAuditHistory(id, { pageSize: 10 }, signal),
        enabled: Boolean(enabled && id > 0),
        staleTime: 30_000,
        retry: 0
      }
    ]
  })

  return useMemo(
    () => ({
      timeline: timeline.data ?? EMPTY_LIST,
      audit: audit.data ?? EMPTY_LIST,
      isLoading: timeline.isLoading || audit.isLoading,
      errors: [timeline.error, audit.error].filter(Boolean)
    }),
    [timeline.data, timeline.isLoading, timeline.error, audit.data, audit.isLoading, audit.error]
  )
}
