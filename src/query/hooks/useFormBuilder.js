import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { formBuilderApi } from '../../views/FormBuilder/formBuilderApi'
import { queryKeys } from '../queryKeys'

export function useFormBuilderList(filters = {}) {
  const query = useQuery({
    queryKey: queryKeys.formBuilder.list(filters),
    queryFn: ({ signal }) => formBuilderApi.getFormList(filters, signal),
  })

  return {
    forms: query.data?.items ?? [],
    total: query.data?.total ?? 0,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    error: query.error,
    refetch: query.refetch,
  }
}

export function useFormBuilderDetail(formId, versionId = '') {
  const enabled = Boolean(formId)
  const query = useQuery({
    queryKey: queryKeys.formBuilder.detail(formId, versionId),
    queryFn: ({ signal }) => formBuilderApi.getForm({ formId, versionId }, signal),
    enabled,
  })

  return {
    form: query.data ?? null,
    isLoading: enabled && query.isLoading,
    isFetching: enabled && query.isFetching,
    error: query.error,
    refetch: query.refetch,
  }
}

export function useFormBuilderResponseSearch(formId, versionId = '', filters = {}) {
  const enabled = Boolean(formId && String(filters.fieldKey ?? '').trim())
  const query = useQuery({
    queryKey: queryKeys.formBuilder.responses(formId, versionId, filters),
    queryFn: ({ signal }) => formBuilderApi.searchResponses({ formId, versionId, ...filters }, signal),
    enabled,
  })

  return {
    responses: query.data?.items ?? [],
    total: query.data?.total ?? 0,
    isLoading: enabled && query.isLoading,
    error: query.error,
  }
}

function useFormMutation(mutationFn) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.formBuilder.all }),
  })
}

export function useCreateForm() {
  return useFormMutation(({ form, signal }) => formBuilderApi.createForm(form, signal))
}

export function useSaveFormDraft() {
  return useFormMutation(({ form, signal }) => formBuilderApi.saveDraft(form, signal))
}

export function usePublishForm() {
  return useFormMutation(({ form, signal }) => formBuilderApi.publishForm(form, signal))
}

export function useSetFormStatus() {
  return useFormMutation(({ form, status, signal }) => formBuilderApi.setFormStatus(form, status, signal))
}

export function useDuplicateForm() {
  return useFormMutation(({ formId, versionId, newName, signal }) =>
    formBuilderApi.duplicateForm({ formId, versionId, newName }, signal)
  )
}

export function useSubmitFormResponse() {
  return useFormMutation(({ payload, signal }) => formBuilderApi.submitFormResponse(payload, signal))
}
