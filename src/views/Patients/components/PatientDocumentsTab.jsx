import { useMemo, useState } from 'react'

import { patientsApi } from '../patientsApi'
import { usePatientDocumentActions, usePatientDocuments } from '../patientsHooks'
import { describeApiOutcome, notifyPatient } from './patientToasts'

const DOC_CATEGORIES = [
  { value: 'lab', label: 'Lab' },
  { value: 'referral', label: 'Referral' },
  { value: 'consent', label: 'Consent' },
  { value: 'id', label: 'ID' },
  { value: 'outside_records', label: 'Outside Records' },
  { value: 'other', label: 'Other' }
]

export default function PatientDocumentsTab({ patientId }) {
  const [category, setCategory] = useState('lab')
  /* Round 55: folder khaali — "General" default invent nahi hota. */
  const [folder, setFolder] = useState('')
  const [linkedTo, setLinkedTo] = useState('')
  const [expiryDate, setExpiryDate] = useState('')
  const [filterCat, setFilterCat] = useState('all')
  const [shareDocId, setShareDocId] = useState(null)
  const [shareExpiry, setShareExpiry] = useState('24h')
  const [annotateDocId, setAnnotateDocId] = useState(null)
  const [annotationText, setAnnotationText] = useState('')
  const [faxInboxOpen, setFaxInboxOpen] = useState(false)
  const [busy, setBusy] = useState('')
  const [shareLinks, setShareLinks] = useState({})
  const [replaceDocId, setReplaceDocId] = useState('')

  /* Documents server se — GET /Patient/{id}/documents */
  const list = usePatientDocuments(patientId, { category: filterCat })
  const actions = usePatientDocumentActions(patientId)

  /* Handoff §5: document `id` integer hai (GUID nahi). Display label `version`
     ("v1.0") dikhane ke liye, aur writes ke liye asli `rowVersion` alag rakhte hain —
     yahi `expectedVersion` banta hai (display version kabhi nahi). */
  const docs = useMemo(() => (list.documents || []).map(doc => {
    const id = Number(doc.id ?? doc.documentId)
    const rowVersion = String(doc.rowVersion ?? doc.rowversion ?? '')
    const versionNumber = doc.versionNumber ?? null
    const displayVersion = doc.version
      ? (String(doc.version).startsWith('v') ? String(doc.version) : `v${doc.version}`)
      : (versionNumber != null ? `v1.${versionNumber}` : '')
    return {
      id: Number.isSafeInteger(id) && id > 0 ? id : null,
      patientId,
      /* Round 55: naam na ho to khaali; "v1.0" default version number bhi nahi. */
      name: doc.name || doc.fileName || '',
      category: doc.category || '',
      folder: doc.folder || '',
      version: displayVersion,
      rowVersion,
      versionNumber,
      linkedTo: doc.linkedTo || '',
      expiryDate: doc.expiryDate || null,
      signed: Boolean(doc.signed || doc.isSigned || doc.esignStatus === 'signed'),
      uploadedAt: (doc.uploadedAt || doc.createdAt || '').slice(0, 10),
      annotation: (doc.annotations || []).map(a => a.text).filter(Boolean).join(' | ')
    }
  }), [list.documents, patientId])

  /* Writes ke liye version: rowVersion pehle, warna kuch nahi — display "v1.0"
     ko expectedVersion banana backend reject karta hai. */
  const versionOf = doc => String(doc?.rowVersion || '')

  /* Sirf PDF / PNG / JPEG, 10 MB tak (Handoff §5). */
  const DOC_ACCEPT = ['application/pdf', 'image/png', 'image/jpeg']
  const DOC_MAX_BYTES = 10 * 1024 * 1024
  const fileProblem = file => {
    const type = String(file?.type || '').toLowerCase()
    if (!DOC_ACCEPT.includes(type)) return 'Only PDF, PNG or JPEG files are allowed.'
    if (Number(file?.size) > DOC_MAX_BYTES) return 'File is larger than the 10 MB limit.'
    return ''
  }

  /* Upload — har file ek POST /Patient/{id}/documents (multipart) */
  const handleUpload = async files => {
    if (!files?.length) return
    if (!(Number(patientId) > 0)) {
      notifyPatient('warning', 'Save the patient first, then upload the document.')
      return
    }
    setBusy('upload')
    let done = 0
    for (const file of Array.from(files)) {
      const problem = fileProblem(file)
      if (problem) {
        notifyPatient('warning', `${file.name}: ${problem}`)
        break
      }
      const formData = new FormData()
      formData.append('file', file)
      formData.append('category', category)
      if (folder.trim()) formData.append('folder', folder.trim())
      if (linkedTo.trim()) formData.append('linkedTo', linkedTo.trim())
      /* expiryDate sirf yyyy-MM-dd (input type=date yahi deta hai) */
      if (expiryDate) formData.append('expiryDate', expiryDate)
      /* Handoff §5: naye upload par idempotency key lazmi; replacement par
         integer replaceDocumentId + us document ka rowVersion. */
      formData.append('idempotencyKey', patientsApi.newIdempotencyKey())
      if (replaceDocId) {
        const target = docs.find(item => item.id === Number(replaceDocId))
        if (!target) {
          notifyPatient('warning', 'The replacement document was not found in the list.')
          break
        }
        formData.append('replaceDocumentId', String(target.id))
        if (target.rowVersion) formData.append('expectedVersion', target.rowVersion)
      }
      try {
        await actions.upload.mutateAsync(formData)
        done += 1
      } catch (error) {
        const outcome = describeApiOutcome(error, { action: 'document upload' })
        notifyPatient(outcome.tone, `${file.name}: ${outcome.text}`, outcome.hint)
        break
      }
    }
    setBusy('')
    if (done) {
      notifyPatient.success(done === 1 ? 'Document uploaded.' : `${done} documents uploaded.`)
      list.refetch()
    }
  }

  /* E-Sign — POST /documents/{documentId}/esign (version ke sath) */
  const toggleSign = async id => {
    if (!id) return
    const doc = docs.find(item => item.id === id)
    if (doc?.signed) return
    setBusy(`esign-${id}`)
    try {
      await actions.esign.mutateAsync({
        documentId: id,
        payload: { expectedVersion: versionOf(doc), idempotencyKey: patientsApi.newIdempotencyKey() }
      })
      notifyPatient.success('Document e-signed.')
    } catch (error) {
      const outcome = describeApiOutcome(error, { action: 'e-sign' })
      notifyPatient(outcome.tone, outcome.text, outcome.hint)
    } finally {
      setBusy('')
    }
  }

  /* Delete — DELETE /documents/{documentId} (body: version + key) */
  const deleteDoc = async id => {
    if (!id) return
    const doc = docs.find(item => item.id === id)
    setBusy(`delete-${id}`)
    try {
      await actions.remove.mutateAsync({
        documentId: id,
        payload: { expectedVersion: versionOf(doc), idempotencyKey: patientsApi.newIdempotencyKey() }
      })
      notifyPatient.success('Document deleted.')
    } catch (error) {
      const outcome = describeApiOutcome(error, { action: 'document delete' })
      notifyPatient(outcome.tone, outcome.text, outcome.hint)
    } finally {
      setBusy('')
    }
  }

  /* Share — POST /documents/{documentId}/share; server ka link hi dikhta hai */
  const createShare = async doc => {
    const id = doc?.id
    if (!id) return
    const hours = shareExpiry === '7d' ? 168 : shareExpiry === '30d' ? 720 : 24
    setBusy(`share-${id}`)
    try {
      const result = await actions.share.mutateAsync({
        documentId: id,
        /* Handoff §5: share par idempotencyKey nahi; expiry 24 / 168 / 720 only. */
        payload: {
          expectedVersion: versionOf(doc),
          expiresInHours: hours
        }
      })
      const link = result?.shareUrl || result?.url || result?.link || ''
      if (link) setShareLinks(prev => ({ ...prev, [id]: link }))
      notifyPatient.success(link ? 'Share link created.' : 'Share request sent.')
    } catch (error) {
      const outcome = describeApiOutcome(error, { action: 'share' })
      notifyPatient(outcome.tone, outcome.text, outcome.hint)
    } finally {
      setBusy('')
    }
  }

  /* Annotate — POST /documents/{documentId}/annotations */
  const saveAnnotation = async doc => {
    const id = doc?.id
    if (!id) return
    if (!annotationText.trim()) {
      notifyPatient.warning('Annotation text likhein.')
      return
    }
    setBusy(`annotate-${id}`)
    try {
      await actions.annotate.mutateAsync({
        documentId: id,
        /* Handoff §5: annotations mein base64/data URL nahi — plain text only. */
        payload: {
          expectedVersion: versionOf(doc),
          idempotencyKey: patientsApi.newIdempotencyKey(),
          annotations: [{ text: annotationText.trim(), createdAt: new Date().toISOString() }]
        }
      })
      setAnnotateDocId(null)
      setAnnotationText('')
      notifyPatient.success('Annotation saved.')
    } catch (error) {
      const outcome = describeApiOutcome(error, { action: 'annotation' })
      notifyPatient(outcome.tone, outcome.text, outcome.hint)
    } finally {
      setBusy('')
    }
  }

  /* Preview — GET /documents/{documentId}/download (blob) */
  const openPreview = async doc => {
    const id = doc?.id
    if (!id) return
    if (doc.previewUrl) {
      window.open(doc.previewUrl, '_blank', 'noopener')
      return
    }
    setBusy(`preview-${id}`)
    try {
      const { blob, fileName } = await patientsApi.downloadPatientDocument(patientId, id)
      const url = URL.createObjectURL(blob)
      window.open(url, '_blank', 'noopener')
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
      if (fileName) notifyPatient.info(`Preview: ${fileName}`)
    } catch (error) {
      const outcome = describeApiOutcome(error, { action: 'preview' })
      notifyPatient(outcome.tone, outcome.text, outcome.hint)
    } finally {
      setBusy('')
    }
  }

  /* Server ab category query param se filter karta hai — ye sirf safety net hai. */
  const visibleDocs = docs.filter(d => filterCat === 'all' || d.category === filterCat)

  return (
    <div className="d-flex flex-column gap-3">
      <div
        className="border rounded-3 p-3 bg-light-subtle"
        onDragOver={e => e.preventDefault()}
        onDrop={e => {
          e.preventDefault()
          handleUpload(e.dataTransfer.files)
        }}
      >
        <div className="row g-2 mb-2">
          <div className="col-md-3">
            <label className="form-label small fw-medium mb-1">Category (OCR / Manual)</label>
            <select className="form-select form-select-sm" value={category} onChange={e => setCategory(e.target.value)}>
              {DOC_CATEGORIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </div>
          <div className="col-md-3">
            <label className="form-label small fw-medium mb-1">Folder</label>
            <input
              type="text"
              className="form-control form-control-sm"
              value={folder}
              onChange={e => setFolder(e.target.value)}
              placeholder="General, Labs, Consents"
            />
          </div>
          <div className="col-md-3">
            <label className="form-label small fw-medium mb-1">Link to Visit / Order / Claim</label>
            <input
              type="text"
              className="form-control form-control-sm"
              value={linkedTo}
              onChange={e => setLinkedTo(e.target.value)}
              placeholder="e.g. Visit #104, Claim #22"
            />
          </div>
          <div className="col-md-3">
            <label className="form-label small fw-medium mb-1">Expiration Date</label>
            <input
              type="date"
              className="form-control form-control-sm"
              value={expiryDate}
              onChange={e => setExpiryDate(e.target.value)}
            />
          </div>
        </div>

        <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 pt-2 border-top">
          <div className="small text-muted">
            Drag &amp; drop files here, or upload / import from scanner &amp; e-fax.
          </div>
          <label className="btn btn-primary btn-sm mb-0" style={{ cursor: 'pointer' }}>
            + Upload / Scan Document
            <input
              type="file"
              multiple
              className="d-none"
              onChange={e => handleUpload(e.target.files)}
            />
          </label>
        </div>
      </div>

      <div className="d-flex align-items-center justify-content-between">
        <div className="d-flex align-items-center gap-2">
          <strong className="small">Documents ({visibleDocs.length})</strong>
          <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => list.refetch()} disabled={list.isFetching}>
            {list.isFetching ? 'Refreshing…' : 'Refresh'}
          </button>
        </div>
        <select
          className="form-select form-select-sm"
          style={{ width: 'auto' }}
          value={filterCat}
          onChange={e => setFilterCat(e.target.value)}
        >
          <option value="all">All Categories</option>
          {DOC_CATEGORIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
        </select>
      </div>

      {list.isLoading ? (
        <div className="text-center text-muted small py-4 border rounded-3">Loading documents…</div>
      ) : list.error ? (
        <div className="text-center text-muted small py-4 border rounded-3">
          {describeApiOutcome(list.error, { action: 'documents' }).text}
        </div>
      ) : visibleDocs.length === 0 ? (
        <div className="text-center text-muted small py-4 border rounded-3">
          No documents uploaded for this patient yet.
        </div>
      ) : (
        <div className="d-flex flex-column gap-2">
          {visibleDocs.map(doc => (
            <div key={doc.id} className="border rounded-3 p-3 d-flex align-items-center justify-content-between flex-wrap gap-2">
              <div>
                <div className="fw-medium small">{doc.name}</div>
                <div className="d-flex flex-wrap gap-1 mt-1">
                  <span className="badge text-bg-secondary">{DOC_CATEGORIES.find(c => c.value === doc.category)?.label}</span>
                  <span className="badge text-bg-light border">{doc.folder}</span>
                  <span className="badge text-bg-light border">{doc.version}</span>
                  {doc.linkedTo && <span className="badge text-bg-info">Linked: {doc.linkedTo}</span>}
                  {doc.expiryDate && <span className="badge text-bg-warning">Exp: {doc.expiryDate}</span>}
                  {doc.signed && <span className="badge text-bg-success">E-Signed</span>}
                  <span className="text-muted small ms-1">{doc.uploadedAt}</span>
                </div>
                {annotateDocId === doc.id && (
                  <div className="mt-2 d-flex flex-column gap-2" style={{ maxWidth: 420 }}>
                    <textarea
                      className="form-control form-control-sm"
                      rows={2}
                      placeholder="Annotation text…"
                      value={annotationText}
                      onChange={e => setAnnotationText(e.target.value)}
                    />
                    <div className="d-flex gap-2">
                      <button type="button" className="btn btn-sm btn-primary" onClick={() => saveAnnotation(doc)} disabled={busy === `annotate-${doc.id}`}>
                        {busy === `annotate-${doc.id}` ? 'Saving…' : 'Save annotation'}
                      </button>
                      <button type="button" className="btn btn-sm btn-outline-secondary" onClick={() => { setAnnotateDocId(null); setAnnotationText('') }}>
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
                {shareDocId === doc.id && (
                  <div className="small text-primary mt-1">
                    <span>Secure share link (expires in</span>
                    <select className="form-select form-select-sm w-auto d-inline-block mx-1" value={shareExpiry} onChange={e => setShareExpiry(e.target.value)}>
                      <option value="24h">24h</option>
                      <option value="7d">7 days</option>
                      <option value="30d">30 days</option>
                    </select>
                    <span>):</span>{' '}
                    {shareLinks[doc.id] ? (
                      <code>{shareLinks[doc.id]}</code>
                    ) : (
                      <>
                        <button type="button" className="btn btn-sm btn-link p-0 text-decoration-none" onClick={() => createShare(doc)} disabled={busy === `share-${doc.id}`}>
                          {busy === `share-${doc.id}` ? 'Creating…' : 'Create link'}
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>

              <div className="d-flex align-items-center gap-1">
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary"
                  onClick={() => openPreview(doc)}
                  disabled={busy === `preview-${doc.id}`}
                >
                  {busy === `preview-${doc.id}` ? '…' : 'Preview'}
                </button>
                <button type="button" className="btn btn-sm btn-outline-success" onClick={() => toggleSign(doc.id)} disabled={doc.signed || busy === `esign-${doc.id}`}>
                  {doc.signed ? 'Signed' : busy === `esign-${doc.id}` ? '…' : 'E-Sign'}
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-outline-primary"
                  onClick={() => { setAnnotateDocId(annotateDocId === doc.id ? null : doc.id); setAnnotationText(doc.annotation || ""); }}
                >
                  Annotate
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary"
                  onClick={() => setShareDocId(shareDocId === doc.id ? null : doc.id)}
                >
                  Share
                </button>
                <button type="button" className="btn btn-sm btn-outline-danger" onClick={() => deleteDoc(doc.id)} disabled={busy === `delete-${doc.id}`}>
                  {busy === `delete-${doc.id}` ? '…' : 'Delete'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
