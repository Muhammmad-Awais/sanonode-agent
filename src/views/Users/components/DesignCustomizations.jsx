import { useEffect, useMemo, useState } from 'react'

import { Alert, ColorField, ConfirmDialog, Icon, Pill } from '../../../components/sn'
import { themeApi } from '../../../theme/themeApi'
import { useTheme } from '../../../theme/ThemeProvider'
import { DEFAULT_THEME, PRESETS, TOKENS, TOKEN_GROUPS, contrastText, isDefaultTheme, sameTheme, sanitizeTheme, themeWarnings } from '../../../theme/themeTokens'

/**
 * "Design Customizations" tab of the user dialog.
 *
 * Edits the colour theme OF THE USER BEING EDITED (`userId`) — every account
 * has its own. Like the Practice access tab it saves on its own button, not
 * with the details form.
 *
 *   Preview   paints the draft over the whole app in real time (nothing saved)
 *   Save      stores it for this user; if that is you, the app keeps it
 *   Reset     back to the SanoNode palette (asks first)
 *
 * Closing the dialog / leaving the tab stops any preview.
 */
export default function DesignCustomizations({ userId, userName, onNotify, onError }) {
  const live = useTheme()
  const mine = Number(userId) > 0 && Number(userId) === Number(live.userId)

  const [saved, setSaved] = useState(DEFAULT_THEME)
  const [draft, setDraft] = useState(DEFAULT_THEME)
  const loading = false
  const [saving, setSaving] = useState(false)
  const [resetAsk, setResetAsk] = useState(false)
  const [banner, setBanner] = useState(null)

  /* This user's current theme. There is no read endpoint: for the signed-in
     user it is what the login response delivered (held by ThemeProvider);
     for any other user the form starts from the defaults. */
  const [rowId, setRowId] = useState(0)
  useEffect(() => {
    if (!(Number(userId) > 0)) return
    const theme = mine ? sanitizeTheme(live.saved || DEFAULT_THEME) : sanitizeTheme(DEFAULT_THEME)
    setSaved(theme)
    setDraft(theme)
    setRowId(mine ? live.rowId || 0 : 0)
    setBanner(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, mine])

  /* live preview follows the draft; leaving stops it */
  useEffect(() => {
    if (live.isPreviewing) live.startPreview(draft)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft])
  useEffect(() => () => live.stopPreview(), []) // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = !sameTheme(draft, saved)
  const warnings = useMemo(() => themeWarnings(draft), [draft])
  const presetId = PRESETS.find(preset => sameTheme({ colors: preset.colors }, draft))?.id || ''
  const c = draft.colors
  const busy = saving || loading

  const setColor = (key, value) => setDraft(current => ({ ...current, colors: { ...current.colors, [key]: value } }))
  const pickPreset = preset => setDraft({ version: 1, colors: { ...preset.colors } })
  /* Live preview / apply only ever touch the SIGNED-IN user's screen. Another
     user's colours are saved for them and shown in the sample card only. */
  const togglePreview = () => {
    if (!mine) return
    if (live.isPreviewing) live.stopPreview()
    else live.startPreview(draft)
  }

  const persist = async theme => {
    setSaving(true)
    setBanner(null)
    try {
      /* Apply what the SERVER returned, not what we sent. */
      const result = await themeApi.saveUserTheme(userId, sanitizeTheme(theme), { rowId })
      setSaved(result.theme)
      setDraft(result.theme)
      setRowId(result.rowId || rowId)
      live.stopPreview()
      if (mine) live.themeSavedFor(userId, result.theme, result.rowId) // never re-skin the app with someone else's theme
      return true
    } catch (error) {
      const text = error?.message || 'The colours could not be saved.'
      setBanner({ tone: 'error', text })
      onError?.({ title: 'Theme not saved', message: text })
      return false
    } finally {
      setSaving(false)
    }
  }
  const save = async () => {
    if (await persist(draft)) onNotify?.('success', 'Colours saved', mine ? 'Your theme is applied.' : `${userName || 'This user'} will see these colours after signing in.`)
  }
  const confirmReset = async () => {
    setResetAsk(false)
    if (await persist(DEFAULT_THEME)) onNotify?.('success', 'Theme reset', 'Back to the SanoNode palette.')
  }

  if (!(Number(userId) > 0)) {
    return <Alert tone="warn">Create the user first — colours are stored against the saved account.</Alert>
  }

  return (
    <div className="usr-design">
      <div className="usr-design__editor">
        <div className="usr-design__intro">
          <p className="sn-card__hint mb-0">
            Colours for <strong>{userName || 'this user'}</strong>
            {mine ? ' (you)' : ''}. Preview shows them on the whole app right now; Save keeps them for this account only.
          </p>
          <div className="d-flex gap-2 align-items-center">
            {live.isPreviewing ? <Pill tone="warn">Previewing</Pill> : null}
            {dirty && !live.isPreviewing ? <Pill tone="warn">Unsaved</Pill> : null}
          </div>
        </div>

        {banner ? <Alert tone={banner.tone}>{banner.text}</Alert> : null}

        {loading ? (
          <div className="sn-skeleton" role="status" aria-live="polite">
            <span className="visually-hidden">Loading colours…</span>
            {[0, 1, 2].map(index => (
              <span key={index} className="sn-skeleton__row" aria-hidden="true" />
            ))}
          </div>
        ) : (
          <>
            <div className="usr-design__presets" role="group" aria-label="Presets">
              <span className="sn-field__label">Start from</span>
              <div className="usr-design__preset-row">
                {PRESETS.map(preset => (
                  <button key={preset.id} type="button" className={`usr-preset${presetId === preset.id ? ' usr-preset--on' : ''}`} onClick={() => pickPreset(preset)} disabled={busy} aria-pressed={presetId === preset.id}>
                    <span className="usr-preset__dots" aria-hidden="true">
                      <i style={{ background: preset.colors.primary }} />
                      <i style={{ background: preset.colors.sidebar }} />
                      <i style={{ background: preset.colors.accent }} />
                    </span>
                    {preset.name}
                  </button>
                ))}
              </div>
            </div>

            {TOKEN_GROUPS.map(group => (
              <fieldset key={group} className="usr-design__group">
                <legend className="usr-design__legend">{group}</legend>
                <div className="usr-design__grid">
                  {TOKENS.filter(token => token.group === group).map(token => (
                    <ColorField key={token.key} id={`usr-theme-${token.key}`} label={token.label} hint={token.hint} value={c[token.key]} defaultValue={DEFAULT_THEME.colors[token.key]} onChange={value => setColor(token.key, value)} disabled={busy} />
                  ))}
                </div>
              </fieldset>
            ))}

            {warnings.length ? (
              <Alert tone="warn">
                <ul className="mb-0 ps-3">
                  {warnings.map(text => (
                    <li key={text}>{text}</li>
                  ))}
                </ul>
              </Alert>
            ) : null}
          </>
        )}

        <div className="usr-design__foot">
          {mine ? (
            <button type="button" className={`btn ${live.isPreviewing ? 'btn-primary' : 'btn-outline-light'} d-flex align-items-center gap-2`} onClick={togglePreview} disabled={busy} aria-pressed={live.isPreviewing}>
              <Icon icon={live.isPreviewing ? 'eyeOff' : 'eye'} size={15} />
              {live.isPreviewing ? 'Stop preview' : 'Preview'}
            </button>
          ) : (
            <span className="sn-card__hint mb-0">Saved for {userName || 'this user'} only — your own screen stays as it is.</span>
          )}
          <div className="ms-auto d-flex gap-2">
            <button type="button" className="btn btn-outline-light" onClick={() => setResetAsk(true)} disabled={busy || (isDefaultTheme(draft) && isDefaultTheme(saved))}>
              Reset to default
            </button>
            <button type="button" className="btn btn-outline-light" onClick={() => setDraft(saved)} disabled={busy || !dirty}>
              Discard
            </button>
            <button type="button" className="btn btn-primary d-flex align-items-center gap-2" onClick={save} disabled={busy || !dirty}>
              {saving ? <span className="spinner-border spinner-border-sm" role="status" aria-hidden="true" /> : <Icon icon="save" size={15} />}
              {saving ? 'Saving…' : 'Save colours'}
            </button>
          </div>
        </div>
      </div>

      {/* ---- sample painted from the draft (independent of Preview) ---- */}
      <aside className="usr-design__sample" aria-label="Sample of the selected colours">
        <div className="usr-sample" style={{ background: c.page, color: c.text, borderColor: c.border }}>
          <div className="usr-sample__side" style={{ background: c.sidebar, color: c.sidebarText }}>
            <span className="usr-sample__brand">SanoNode</span>
            <span className="usr-sample__item" style={{ background: c.accent, color: c.secondary }}>
              Patients
            </span>
            <span className="usr-sample__item">Claims</span>
            <span className="usr-sample__item" style={{ background: c.sidebarHover }}>
              Users
            </span>
          </div>
          <div className="usr-sample__main">
            <div className="usr-sample__bar" style={{ background: c.card, borderColor: c.border }}>
              <strong>Patients</strong>
              <span className="usr-sample__btn" style={{ background: c.primary, color: contrastText(c.primary) }}>
                + New patient
              </span>
            </div>
            <div className="usr-sample__card" style={{ background: c.card, borderColor: c.border }}>
              <div className="usr-sample__label" style={{ color: c.textMuted }}>
                Last name
              </div>
              <div className="usr-sample__input" style={{ borderColor: c.border }} />
              <div className="usr-sample__actions">
                <span className="usr-sample__btn usr-sample__btn--ghost" style={{ color: c.primary, borderColor: c.primary }}>
                  Clear
                </span>
                <span className="usr-sample__btn" style={{ background: c.primary, color: contrastText(c.primary) }}>
                  Search
                </span>
                <span className="usr-sample__btn" style={{ background: c.primaryHover, color: contrastText(c.primaryHover) }}>
                  Hover
                </span>
              </div>
            </div>
            <div className="usr-sample__card" style={{ background: c.card, borderColor: c.border }}>
              <div className="usr-sample__row" style={{ borderColor: c.border }}>
                <span style={{ color: c.primary, fontWeight: 600 }}>1024</span>
                <span>Sample row</span>
                <span className="usr-sample__badge" style={{ background: c.accent, color: c.secondary }}>
                  Active
                </span>
              </div>
              <div className="usr-sample__row" style={{ borderColor: c.border }}>
                <span style={{ color: c.primary, fontWeight: 600 }}>1025</span>
                <span style={{ color: c.textMuted }}>Another row</span>
                <span className="usr-sample__badge" style={{ background: c.accent, color: c.secondary }}>
                  Active
                </span>
              </div>
            </div>
          </div>
        </div>
        <p className="usr-design__sample-note">
          This sample follows every edit. <strong>Preview</strong> shows the colours on the real screens.
        </p>
      </aside>

      <ConfirmDialog
        open={resetAsk}
        title="Reset to the default theme?"
        text={`${userName || 'This user'}'s saved colours will be replaced by the SanoNode palette.`}
        confirmLabel="Reset"
        cancelLabel="Keep them"
        tone="warn"
        onConfirm={confirmReset}
        onCancel={() => setResetAsk(false)}
        idPrefix="usr-theme-reset"
      />
    </div>
  )
}
