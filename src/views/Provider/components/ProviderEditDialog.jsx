import { useEffect, useMemo, useRef, useState } from 'react'
import { ConfirmDialog, Dialog } from '/src/components/sn'
import { useAuth } from '/src/context/AuthContext'
import { usePracticeOptions, useProvider, useSaveProvider } from '/src/query/hooks/useProviders'
import { notify } from '/src/utils/notifications'
import { responseLooksLikeError } from '../providerApi'
import { DEFAULTS, FORM_SECTIONS, currentPracticeIdFromUser, denormalize, mapPracticeOptions, normalizeIncoming, validate } from '../providerFormModel'
import ProviderForm from './ProviderForm'
import '../provider.css'

/**
 * ProviderEditDialog — edit ONE provider from anywhere in the app.
 *
 *   <ProviderEditDialog providerId={45} reason="…" onSaved={() => …} onClose={() => …} />
 *
 * Self-contained: loads the record (`useProvider`), owns the form state,
 * validates + saves with the same model the Providers page uses, and calls
 * `onSaved(savedForm)` after a successful save. `reason` (optional) is shown
 * as a banner at the top — e.g. the batch error that brought the user here.
 * `focusSection` opens that accordion section first (e.g. 'identifiers' for
 * the Provider Type / NPI fields).
 */
export default function ProviderEditDialog({ providerId, reason = '', focusSection = 'identifiers', onSaved, onClose }) {
  const { user } = useAuth()
  const currentPracticeId = currentPracticeIdFromUser(user)
  const id = Number(providerId) || 0

  const [form, setForm] = useState({ ...DEFAULTS })
  const [initialForm, setInitialForm] = useState({ ...DEFAULTS })
  const [errors, setErrors] = useState({})
  const [banner, setBanner] = useState(reason ? { tone: 'warn', text: reason } : null)
  const [openSections, setOpenSections] = useState({ identity: true, [focusSection]: true })
  const [submitAttempt, setSubmitAttempt] = useState(0)
  const [confirm, setConfirm] = useState(null)

  const { data: detailRes, isLoading: detailLoading, error: detailError } = useProvider(id, { enabled: id > 0 })
  const { practices: rawPractices = [], isLoading: practicesLoading, isError: practicesError } = usePracticeOptions()
  const saveMutation = useSaveProvider()

  useEffect(() => {
    if (!detailRes) return
    const raw = detailRes.normalized ?? detailRes.raw ?? detailRes
    const next = normalizeIncoming(raw)
    setForm(next)
    setInitialForm(next)
  }, [detailRes])

  const practiceOptions = useMemo(() => {
    const options = mapPracticeOptions(rawPractices)
    const currentId = String(currentPracticeId || '')
    if (currentId && !options.some(option => String(option.value) === currentId)) options.unshift({ value: currentId, label: user?.practiceName || `Practice #${currentId}` })
    return options
  }, [rawPractices, currentPracticeId, user?.practiceName])

  const dirty = useMemo(() => JSON.stringify(form) !== JSON.stringify(initialForm), [form, initialForm])
  const formDisabled = saveMutation.isPending || detailLoading || !detailRes || Boolean(detailError)

  const handleChange = (name, value) => {
    setForm(previous => ({ ...previous, [name]: value }))
    setErrors(previous => { if (!previous[name]) return previous; const next = { ...previous }; delete next[name]; return next })
  }

  const askClose = () => {
    if (confirm || saveMutation.isPending) return
    if (!dirty) return onClose?.()
    setConfirm({ title: 'Discard changes?', text: 'You have unsaved changes. Closing will lose them.', confirmLabel: 'Discard', tone: 'warn', onConfirm: () => { setConfirm(null); onClose?.() } })
  }

  const handleSubmit = () => {
    if (formDisabled) return
    const found = validate(form)
    setErrors(found)
    setSubmitAttempt(n => n + 1)
    if (Object.keys(found).length) return
    setBanner(null)
    saveMutation.mutate(denormalize(form), {
      onSuccess: response => {
        const businessError = responseLooksLikeError(response)
        if (businessError) { setBanner({ tone: 'error', text: businessError }); notify.error(businessError); return }
        notify.success(response?.message || response?.Message || 'Provider updated.')
        onSaved?.(form)
      },
      onError: error => {
        const message = error?.serverMessage || error?.response?.data?.message || error?.message || 'Save failed. Please try again.'
        setBanner({ tone: 'error', text: message })
        notify.error(message)
      }
    })
  }

  /* focus the first invalid control after a failed submit */
  const handledAttempt = useRef(0)
  useEffect(() => {
    if (!submitAttempt || handledAttempt.current === submitAttempt || !Object.keys(errors).length) return
    handledAttempt.current = submitAttempt
    for (const section of FORM_SECTIONS) {
      const first = section.fields.find(field => errors[field.name])
      if (first) {
        setOpenSections(previous => ({ ...previous, [section.key]: true }))
        requestAnimationFrame(() => document.getElementById(`prov-field-${first.name}`)?.focus())
        return
      }
    }
  }, [submitAttempt, errors])

  const title = form.firstName || form.lastName ? `Edit provider — ${[form.firstName, form.lastName].filter(Boolean).join(' ')}` : 'Edit provider'

  return (
    <>
      <Dialog title={title} onClose={askClose} busy={saveMutation.isPending || !!confirm} size="xl" panelClassName="sn-dialog__panel--provider" labelledBy="prov-edit-dialog-title">
        <ProviderForm
          mode="edit"
          editId={id}
          sections={FORM_SECTIONS}
          form={form}
          errors={errors}
          openSections={openSections}
          onToggleSection={(key, isOpen) => setOpenSections(previous => ({ ...previous, [key]: !isOpen }))}
          onChange={handleChange}
          onSubmit={handleSubmit}
          onCancel={askClose}
          onReset={() => { setForm(initialForm); setErrors({}) }}
          banner={banner}
          dirty={dirty}
          saving={saveMutation.isPending}
          disabled={formDisabled}
          detailLoading={detailLoading}
          detailError={detailError}
          practiceOptions={practiceOptions}
          practicesLoading={practicesLoading}
          practicesError={practicesError}
        />
      </Dialog>
      {confirm ? <ConfirmDialog {...confirm} onCancel={() => setConfirm(null)} /> : null}
    </>
  )
}
