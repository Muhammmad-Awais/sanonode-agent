import { Alert, Dialog, Icon } from '../../../components/sn'

/**
 * Batch details — what `/Batches/generateBatchFromPatientIds` returned.
 * Either a list of per-patient messages, or a single string (the file path),
 * which can then be uploaded to the clearinghouse or downloaded.
 */
/** Errors that point at the billing provider → offer a "Fix provider" shortcut. */
export const errorNeedsProviderFix = message => /provider/i.test(String(message || ''))

export default function BatchDialog({ open, result, error = '', fixProviders = [], onFixProvider, busy, onUpload, onDownload, onClose }) {
  if (!open) return null
  const items = Array.isArray(result) ? result : null
  const path = typeof result === 'string' ? result : ''
  const isEdi = /^\s*ISA\*/.test(path)
  const edi = isEdi ? summarizeEdi(path) : null

  return (
    <Dialog title={error ? 'Batch not generated' : 'Batch details'} onClose={onClose} busy={busy} size="md" labelledBy="clm-batch-title">
      <div className="sn-dialog__body">
        {error ? (
          <>
            <Alert tone="error">{error}</Alert>
            {errorNeedsProviderFix(error) && fixProviders.length ? (
              <div className="clm-batch__fix">
                <p className="readonly-note">
                  {fixProviders.length === 1
                    ? <>The selected claim{fixProviders[0].claimIds.length === 1 ? '' : 's'} bill under <b>{fixProviders[0].name}</b>. Open the provider, mark it as a <b>Billing</b> provider (Professional Identifier → Provider Type), save, then generate the batch again.</>
                    : <>The selected claims bill under {fixProviders.length} different providers. Fix each one, then generate the batch again.</>}
                </p>
                <div className="clm-batch__fixlist">
                  {fixProviders.map(provider => (
                    <button key={provider.id} type="button" className="btn btn-primary d-flex align-items-center gap-2" onClick={() => onFixProvider?.(provider)} disabled={busy}>
                      <Icon icon="edit" size={14} /> Fix {fixProviders.length === 1 ? 'provider' : provider.name}
                      {fixProviders.length > 1 ? <small className="opacity-75">· {provider.claimIds.length} claim{provider.claimIds.length === 1 ? '' : 's'}</small> : null}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <p className="readonly-note">The server refused the batch. Fix the claim(s) and try again — nothing was generated.</p>
            )}
          </>
        ) : items ? (
          items.length ? (
            <ul className="clm-batch">
              {items.map((item, index) => {
                const message = String(item?.message || '').replace(/^P_D_I\s*!!\s*/i, '')
                const missing = /missing/i.test(message)
                return (
                  <li key={index} className={`clm-batch__item${missing ? ' clm-batch__item--missing' : ''}`}>
                    <div className="clm-batch__name">{item?.patient_Name || item?.patientName || 'Unknown patient'}</div>
                    <div className="clm-batch__meta">
                      Patient ID: <b>{item?.patientID ?? item?.patientId ?? 'N/A'}</b>
                      {item?.claimID ?? item?.claimId ? (
                        <>
                          {' · '}Claim ID: <b>{item.claimID ?? item.claimId}</b>
                        </>
                      ) : null}
                    </div>
                    <div className={`clm-batch__message${missing ? ' clm-batch__message--missing' : ''}`}>{message || '—'}</div>
                  </li>
                )
              })}
            </ul>
          ) : (
            <Alert tone="info">The batch was generated but the server returned no details.</Alert>
          )
        ) : isEdi ? (
          <>
            <Alert tone="ok">837P batch generated{edi.claims ? ` — ${edi.claims} claim${edi.claims === 1 ? '' : 's'}` : ''}{edi.control ? ` · control # ${edi.control}` : ''}.</Alert>
            <details className="clm-batch__raw">
              <summary>View file content</summary>
              <pre>{path.replace(/~/g, '~\n')}</pre>
            </details>
          </>
        ) : path ? (
          <>
            <Alert tone="ok">Batch file generated.</Alert>
            <p className="clm-batch__path">{path}</p>
          </>
        ) : (
          <Alert tone="info">The batch was generated.</Alert>
        )}
      </div>
      <footer className="sn-dialog__foot">
        {error || isEdi ? null : <button type="button" className="btn btn-outline-light d-flex align-items-center gap-2" onClick={onUpload} disabled={busy || !path}>
          <Icon icon="UploadCloud" size={15} />
          Upload
        </button>}
        {isEdi ? <button type="button" className="btn btn-outline-light d-flex align-items-center gap-2" onClick={() => navigator.clipboard?.writeText(path)} disabled={busy}>Copy</button> : null}
        {error ? null : <button type="button" className="btn btn-outline-light d-flex align-items-center gap-2" onClick={onDownload} disabled={busy || !path}>
          <Icon icon="Download" size={15} />
          Download
        </button>}
        <button type="button" className="btn btn-primary" onClick={onClose} disabled={busy}>
          Close
        </button>
      </footer>
    </Dialog>
  )
}

/* Pull the headline facts out of an X12 837 string (ISA / GS / ST / CLM). */
function summarizeEdi(content) {
  const segments = content.split('~').map(s => s.trim()).filter(Boolean)
  const seg = id => segments.find(s => s.startsWith(`${id}*`))
  const isa = (seg('ISA') || '').split('*')
  const gs = (seg('GS') || '').split('*')
  const rawDate = gs[4] || ''
  const date = /^\d{8}$/.test(rawDate) ? `${rawDate.slice(4, 6)}/${rawDate.slice(6, 8)}/${rawDate.slice(0, 4)}` : ''
  return {
    sender: (isa[6] || '').trim(), receiver: (isa[8] || '').trim(), control: (isa[13] || '').trim(),
    date, segments: segments.length, claims: segments.filter(s => s.startsWith('CLM*')).length
  }
}
