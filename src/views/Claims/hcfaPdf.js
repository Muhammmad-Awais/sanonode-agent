/**
 * hcfaPdf.js — editable CMS-1500 (HCFA) PDF for one claim, built with pdf-lib.
 *
 *   const blob = await buildHcfaPdf(values, { providers, facilities, payers, practice })
 *   downloadBlob(blob, `claim-${values.id}-hcfa.pdf`)
 *
 * No template file is needed: the form grid is DRAWN (box outlines + captions)
 * and every box gets a real AcroForm field (text / checkbox) pre-filled from the
 * claim, so the file stays editable in Acrobat, Preview, Chrome, Edge…
 * Claims with more than 6 service lines spill onto extra pages (lines only).
 *
 * `pdf-lib` is MIT licensed — `npm i pdf-lib`.
 */
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import { formatDate } from './claimsHelpers'

/* Letter, 1 pt = 1/72 in. Coordinates below are in points from the TOP-left
   (we flip for pdf-lib). Layout follows the CMS-1500 02/12 proportions closely
   enough for review / editing; it is NOT the red OCR stock payers scan. */
const PAGE_W = 612
const PAGE_H = 792
const M = 22 // outer margin
const RED = rgb(0.72, 0.16, 0.14)
const INK = rgb(0.08, 0.08, 0.08)
const GREY = rgb(0.45, 0.45, 0.45)
const FIELD_BG = rgb(0.985, 0.97, 0.94)

const text = v => (v === null || v === undefined ? '' : String(v).trim())
const money = v => { const n = Number(v); return Number.isFinite(n) && n !== 0 ? n.toFixed(2) : (n === 0 && v !== '' && v !== null && v !== undefined ? '0.00' : '') }
const dateMMDDYY = v => { if (!v) return ''; const d = new Date(String(v).length <= 10 ? `${v}T00:00:00` : v); if (Number.isNaN(d.getTime())) return text(v); const p = n => String(n).padStart(2, '0'); return `${p(d.getMonth() + 1)} ${p(d.getDate())} ${d.getFullYear()}` }
const sexCode = v => (/^f/i.test(text(v)) ? 'F' : /^m/i.test(text(v)) ? 'M' : '')
const splitName = full => { const s = text(full); if (!s) return { last: '', first: '', mi: '' }; if (s.includes(',')) { const [l, r = ''] = s.split(','); const [f = '', m = ''] = r.trim().split(/\s+/); return { last: l.trim(), first: f, mi: m.slice(0, 1) } } const parts = s.split(/\s+/); return { last: parts.length > 1 ? parts[parts.length - 1] : '', first: parts[0] || '', mi: parts.length > 2 ? parts[1].slice(0, 1) : '' } }
const cms1500Name = full => { const n = splitName(full); return [n.last, n.first, n.mi].filter(Boolean).join(', ') }

/** Resolve display name from a `{id,name}` / `{value,label}` list. */
const lookupLabel = (list, id) => { const key = String(id ?? ''); if (!key || key === '0') return ''; const hit = (list || []).find(item => String(item.id ?? item.value) === key); return text(hit?.name ?? hit?.label) }

/**
 * Map form values → one flat record of CMS-1500 boxes.
 * Anything we do not know is left '' (still an editable field on the PDF).
 */
export function hcfaRecordFrom(values, { providers = [], facilities = [], payers = [], practice = null } = {}) {
  const v = values || {}
  const payer = (payers || []).find(p => String(p.id ?? p.value) === String(v.insuranceId)) || null
  const payerName = text(v.insuranceName) || text(payer?.label ?? payer?.name)
  const insuredIsPatient = !v.insuredIsOther
  const patientName = text(v.patientname ?? v.name ?? v.patient?.name)
  const insuredName = insuredIsPatient ? patientName : [v.insuredLastName, v.insuredFirstName].filter(Boolean).join(', ')
  const dx = Array.from({ length: 12 }, (_, i) => text(v[`diagnosiscode${i + 1}`]))
  const lines = (v.procedure || []).filter(p => !p.inActive).map(p => ({
    from: dateMMDDYY(p.dos1 || v.dateofservice),
    to: dateMMDDYY(p.dos2 || p.dos1 || v.dateofservice),
    pos: text(p.placeOfService) || text(v.placeofservice),
    emg: p.emg ? 'Y' : '',
    cpt: text(p.code),
    mods: [p.modifier1, p.modifier2, p.modifier3, p.modifier4].map(text),
    ptr: [p.point1, p.point2, p.point3, p.point4].map(text).filter(Boolean).map(n => 'ABCDEFGHIJKL'[Number(n) - 1] || n).join(''),
    charges: money(p.charges),
    units: text(p.units) || '1',
    epsdt: text(p.epsdt),
    npi: text(p.renderingProviderNpi)
  }))
  const totalCharges = lines.reduce((s, l) => s + (Number(l.charges) || 0), 0)
  const renderingName = lookupLabel(providers, v.renderingproviderId) || lookupLabel(providers, v.providerId)
  const billingName = lookupLabel(providers, v.providerId)
  const facilityName = lookupLabel(facilities, v.locationId || v.facilityId)
  const referringName = text(v.referringphysician) || lookupLabel(providers, v.referringproviderId)

  return {
    payerName, payerAddress: text(payer?.address),
    insuranceType: text(v.payerType),
    insuredId: text(v.policyNumber),
    patientName: cms1500Name(patientName),
    patientDob: dateMMDDYY(v.dob ?? v.patient?.dob),
    patientSex: sexCode(v.sex ?? v.patient?.sex),
    insuredName: cms1500Name(insuredName),
    patientAddress: text(v.address), patientCity: text(v.city), patientState: text(v.state), patientZip: text(v.zip), patientPhone: text(v.phone),
    relationship: text(v.relationshipToInsured) || '18',
    insuredAddress: insuredIsPatient ? text(v.address) : '', insuredCity: insuredIsPatient ? text(v.city) : '', insuredState: insuredIsPatient ? text(v.state) : '', insuredZip: insuredIsPatient ? text(v.zip) : '',
    insuredGroup: text(v.groupNumber),
    insuredDob: insuredIsPatient ? dateMMDDYY(v.dob ?? v.patient?.dob) : dateMMDDYY(v.insuredDob),
    insuredSex: insuredIsPatient ? sexCode(v.sex ?? v.patient?.sex) : sexCode(v.insuredSex),
    insurancePlanName: text(v.planName),
    otherInsuredName: Number(v.secondaryIns?.insuranceId) > 0 ? text(v.secondaryIns.insuredIsOther ? [v.secondaryIns.insuredLastName, v.secondaryIns.insuredFirstName].filter(Boolean).join(', ') : patientName) : '',
    otherInsuredPolicy: text(v.secondaryIns?.policyNumber),
    otherInsurancePlan: text(v.secondaryIns?.insuranceName || v.secondaryIns?.planName),
    hasOtherPlan: Number(v.secondaryIns?.insuranceId) > 0,
    conditionEmployment: Boolean(v.conditionEmployment), conditionAuto: Boolean(v.conditionAutoAccident), autoState: text(v.autoAccidentState), conditionOther: Boolean(v.conditionOther),
    claimCodes: text(v.claimCodes),
    patientSigned: v.patientSignatureOnFile !== false, insuredSigned: v.insuredSignatureOnFile !== false,
    currentIllnessDate: dateMMDDYY(v.currentIllnessDate), currentIllnessQual: text(v.currentIllnessQualifier),
    otherDate: dateMMDDYY(v.otherDate), otherDateQual: text(v.otherDateQualifier),
    unableFrom: dateMMDDYY(v.fromdate), unableTo: dateMMDDYY(v.todate),
    referringQual: text(v.referringQualifier), referringName, referringNpi: text(v.referringNpi),
    hospFrom: dateMMDDYY(v.hospitalizedFrom), hospTo: dateMMDDYY(v.throughdate),
    additionalInfo: text(v.e_claimnote),
    outsideLab: Boolean(v.outsideLab), outsideLabCharges: money(v.outsideLabCharges),
    dx, icdInd: '0',
    resubmissionCode: text(v.submit_rea), originalRef: text(v.claim_code),
    priorAuth: text(v.prior_auth),
    lines,
    federalTaxId: text(practice?.taxId ?? practice?.ein), taxIdType: text(practice?.taxId ?? practice?.ein) ? 'EIN' : '',
    patientAccount: text(v.patientAccountNumber) || (v.patientId ? String(v.patientId) : ''),
    acceptAssignment: v.acceptassignment !== false,
    totalCharge: money(totalCharges || v.totalCharges),
    amountPaid: money(v.amountPaid || v.copay_due),
    physicianSignature: billingName, signatureDate: dateMMDDYY(new Date().toISOString().slice(0, 10)),
    facilityName, facilityAddress: '', facilityNpi: '',
    billingName: text(practice?.name) || billingName, billingAddress: text(practice?.address), billingPhone: text(practice?.phone), billingNpi: text(practice?.npi), billingOther: '',
    renderingNpi: ''
  }
}

/* ---------------------------------------------------------------------------- */
/* drawing                                                                      */
/* ---------------------------------------------------------------------------- */

class Sheet {
  constructor(doc, page, fonts, form, prefix) {
    this.doc = doc; this.page = page; this.fonts = fonts; this.form = form; this.prefix = prefix; this.n = 0
  }
  y(top) { return PAGE_H - top }
  box(x, top, w, h, { caption = '', color = RED } = {}) {
    this.page.drawRectangle({ x, y: this.y(top + h), width: w, height: h, borderColor: color, borderWidth: 0.6 })
    if (caption) this.page.drawText(caption, { x: x + 2, y: this.y(top + 7), size: 4.6, font: this.fonts.bold, color })
  }
  label(x, top, str, { size = 4.6, color = RED, bold = true } = {}) {
    this.page.drawText(str, { x, y: this.y(top), size, font: bold ? this.fonts.bold : this.fonts.regular, color })
  }
  textField(name, value, x, top, w, h, { size = 8, align = 0, multiline = false } = {}) {
    const field = this.form.createTextField(`${this.prefix}${name}`)
    if (multiline) field.enableMultiline()
    field.setAlignment(align)
    field.addToPage(this.page, { x, y: this.y(top + h), width: w, height: h, borderWidth: 0, backgroundColor: FIELD_BG, textColor: INK, font: this.fonts.regular })
    field.setFontSize(size) // needs the widget's /DA → after addToPage
    field.setText(value || '')
    return field
  }
  check(name, on, x, top, size = 7) {
    const field = this.form.createCheckBox(`${this.prefix}${name}`)
    field.addToPage(this.page, { x, y: this.y(top + size), width: size, height: size, borderColor: RED, borderWidth: 0.6, backgroundColor: rgb(1, 1, 1) })
    if (on) field.check()
    return field
  }
  /** caption + editable field in one go (field below the caption row). */
  cell(name, value, caption, x, top, w, h, opts = {}) {
    this.box(x, top, w, h, { caption })
    this.textField(name, value, x + 1, top + 8, w - 2, Math.max(8, h - 9), opts)
  }
}

function drawHeader(s, r, pageNo, pages) {
  s.label(M, 18, 'HEALTH INSURANCE CLAIM FORM', { size: 9 })
  s.label(M, 27, 'APPROVED BY NATIONAL UNIFORM CLAIM COMMITTEE (NUCC) 02/12', { size: 4.6, bold: false })
  s.label(PAGE_W - M - 120, 18, 'CARRIER', { size: 5 })
  s.textField('payer', [r.payerName, r.payerAddress].filter(Boolean).join('\n'), PAGE_W - M - 230, 22, 230, 30, { size: 8, multiline: true })
  if (pages > 1) s.label(PAGE_W / 2 - 20, 27, `Page ${pageNo} of ${pages}`, { size: 5, color: GREY, bold: false })
}

function drawTop(s, r) {
  const L = M, half = (PAGE_W - 2 * M) * 0.62, R = L + half, rw = PAGE_W - M - R
  let top = 58
  /* 1 / 1a */
  s.box(L, top, half, 22, { caption: '1. MEDICARE  MEDICAID  TRICARE  CHAMPVA  GROUP HEALTH PLAN  FECA BLK LUNG  OTHER' })
  const types = ['MB', 'MC', 'CH', 'VA', 'CI', 'FI', 'ZZ']
  types.forEach((code, i) => s.check(`b1_${code}`, r.insuranceType === code || (code === 'CI' && ['BL', 'HM', 'CI'].includes(r.insuranceType)), L + 6 + i * (half / 7), top + 11))
  s.cell('b1a', r.insuredId, "1a. INSURED'S I.D. NUMBER", R, top, rw, 22)
  top += 22
  /* 2 / 3 / 4 */
  s.cell('b2', r.patientName, "2. PATIENT'S NAME (Last, First, MI)", L, top, half * 0.55, 22)
  s.box(L + half * 0.55, top, half * 0.45, 22, { caption: "3. PATIENT'S BIRTH DATE          SEX" })
  s.textField('b3_dob', r.patientDob, L + half * 0.55 + 2, top + 8, half * 0.25, 12)
  s.label(L + half * 0.82, top + 15, 'M', { size: 5 }); s.check('b3_m', r.patientSex === 'M', L + half * 0.85, top + 9)
  s.label(L + half * 0.92, top + 15, 'F', { size: 5 }); s.check('b3_f', r.patientSex === 'F', L + half * 0.95 - 2, top + 9)
  s.cell('b4', r.insuredName, "4. INSURED'S NAME (Last, First, MI)", R, top, rw, 22)
  top += 22
  /* 5 / 6 / 7 */
  s.cell('b5_addr', r.patientAddress, "5. PATIENT'S ADDRESS (No., Street)", L, top, half * 0.55, 22)
  s.box(L + half * 0.55, top, half * 0.45, 22, { caption: '6. PATIENT RELATIONSHIP TO INSURED' })
  ;[['18', 'Self'], ['01', 'Spouse'], ['19', 'Child'], ['G8', 'Other']].forEach(([code, lab], i) => { const x = L + half * 0.56 + i * (half * 0.11); s.label(x, top + 18, lab, { size: 4.6 }); s.check(`b6_${code}`, r.relationship === code, x + 18, top + 10) })
  s.cell('b7_addr', r.insuredAddress, "7. INSURED'S ADDRESS (No., Street)", R, top, rw, 22)
  top += 22
  s.cell('b5_city', r.patientCity, 'CITY', L, top, half * 0.42, 18); s.cell('b5_state', r.patientState, 'STATE', L + half * 0.42, top, half * 0.13, 18)
  s.cell('b8', '', '8. RESERVED FOR NUCC USE', L + half * 0.55, top, half * 0.45, 36)
  s.cell('b7_city', r.insuredCity, 'CITY', R, top, rw * 0.8, 18); s.cell('b7_state', r.insuredState, 'STATE', R + rw * 0.8, top, rw * 0.2, 18)
  top += 18
  s.cell('b5_zip', r.patientZip, 'ZIP CODE', L, top, half * 0.25, 18); s.cell('b5_phone', r.patientPhone, 'TELEPHONE (Include Area Code)', L + half * 0.25, top, half * 0.3, 18)
  s.cell('b7_zip', r.insuredZip, 'ZIP CODE', R, top, rw * 0.45, 18); s.cell('b7_phone', '', 'TELEPHONE (Include Area Code)', R + rw * 0.45, top, rw * 0.55, 18)
  top += 18
  /* 9 / 10 / 11 */
  s.cell('b9', r.otherInsuredName, "9. OTHER INSURED'S NAME (Last, First, MI)", L, top, half * 0.55, 18)
  s.box(L + half * 0.55, top, half * 0.45, 72, { caption: "10. IS PATIENT'S CONDITION RELATED TO:" })
  ;[['a. EMPLOYMENT? (Current or Previous)', 'b10a', r.conditionEmployment], ['b. AUTO ACCIDENT?            PLACE (State)', 'b10b', r.conditionAuto], ['c. OTHER ACCIDENT?', 'b10c', r.conditionOther]].forEach(([lab, name, on], i) => {
    const y = top + 18 + i * 16
    s.label(L + half * 0.56, y, lab, { size: 4.6 })
    s.label(L + half * 0.72, y + 8, 'YES', { size: 4.6 }); s.check(`${name}_y`, on, L + half * 0.76, y + 2)
    s.label(L + half * 0.84, y + 8, 'NO', { size: 4.6 }); s.check(`${name}_n`, !on, L + half * 0.875, y + 2)
    if (name === 'b10b') s.textField('b10b_state', r.autoState, L + half * 0.93, y + 1, half * 0.06, 9, { size: 7 })
  })
  s.label(L + half * 0.56, top + 66, '10d. CLAIM CODES (Designated by NUCC)', { size: 4.6 }); s.textField('b10d', r.claimCodes, L + half * 0.72, top + 58, half * 0.27, 10)
  s.cell('b11', r.insuredGroup, "11. INSURED'S POLICY GROUP OR FECA NUMBER", R, top, rw, 18)
  top += 18
  s.cell('b9a', r.otherInsuredPolicy, "a. OTHER INSURED'S POLICY OR GROUP NUMBER", L, top, half * 0.55, 18)
  s.box(R, top, rw, 18, { caption: "a. INSURED'S DATE OF BIRTH                                   SEX" })
  s.textField('b11a_dob', r.insuredDob, R + 2, top + 8, rw * 0.45, 9); s.label(R + rw * 0.62, top + 15, 'M', { size: 5 }); s.check('b11a_m', r.insuredSex === 'M', R + rw * 0.67, top + 8); s.label(R + rw * 0.82, top + 15, 'F', { size: 5 }); s.check('b11a_f', r.insuredSex === 'F', R + rw * 0.87, top + 8)
  top += 18
  s.cell('b9b', '', 'b. RESERVED FOR NUCC USE', L, top, half * 0.55, 18)
  s.cell('b11b', '', 'b. OTHER CLAIM ID (Designated by NUCC)', R, top, rw, 18)
  top += 18
  s.cell('b9c', '', 'c. RESERVED FOR NUCC USE', L, top, half * 0.55, 18)
  s.cell('b11c', r.insurancePlanName, 'c. INSURANCE PLAN NAME OR PROGRAM NAME', R, top, rw, 18)
  top += 18
  s.cell('b9d', r.otherInsurancePlan, 'd. INSURANCE PLAN NAME OR PROGRAM NAME', L, top, half * 0.55, 18)
  s.box(R, top, rw, 18, { caption: 'd. IS THERE ANOTHER HEALTH BENEFIT PLAN?' })
  s.label(R + 4, top + 15, 'YES', { size: 4.6 }); s.check('b11d_y', r.hasOtherPlan, R + 16, top + 8); s.label(R + 30, top + 15, 'NO', { size: 4.6 }); s.check('b11d_n', !r.hasOtherPlan, R + 40, top + 8)
  s.label(R + 52, top + 15, 'If yes, complete items 9, 9a, and 9d.', { size: 4.2, bold: false })
  top += 18
  /* 12 / 13 */
  s.box(L, top, half, 28, { caption: "12. PATIENT'S OR AUTHORIZED PERSON'S SIGNATURE  I authorize the release of any medical or other information necessary to process this claim." })
  s.label(L + 4, top + 24, 'SIGNED', { size: 4.6 }); s.textField('b12_signed', r.patientSigned ? 'Signature on File' : '', L + 26, top + 14, half * 0.55, 11); s.label(L + half * 0.66, top + 24, 'DATE', { size: 4.6 }); s.textField('b12_date', r.patientSigned ? r.signatureDate : '', L + half * 0.73, top + 14, half * 0.26, 11)
  s.box(R, top, rw, 28, { caption: "13. INSURED'S OR AUTHORIZED PERSON'S SIGNATURE  I authorize payment of medical benefits to the undersigned physician or supplier." })
  s.label(R + 4, top + 24, 'SIGNED', { size: 4.6 }); s.textField('b13_signed', r.insuredSigned ? 'Signature on File' : '', R + 26, top + 14, rw - 30, 11)
  top += 28
  /* 14 / 15 / 16 */
  const t3 = half / 2
  s.box(L, top, t3, 18, { caption: '14. DATE OF CURRENT ILLNESS, INJURY, or PREGNANCY (LMP)    QUAL.' }); s.textField('b14_date', r.currentIllnessDate, L + 2, top + 8, t3 * 0.55, 9); s.textField('b14_qual', r.currentIllnessQual, L + t3 * 0.7, top + 8, t3 * 0.25, 9)
  s.box(L + t3, top, t3, 18, { caption: '15. OTHER DATE          QUAL.' }); s.textField('b15_qual', r.otherDateQual, L + t3 + 2, top + 8, t3 * 0.25, 9); s.textField('b15_date', r.otherDate, L + t3 + t3 * 0.35, top + 8, t3 * 0.6, 9)
  s.box(R, top, rw, 18, { caption: '16. DATES PATIENT UNABLE TO WORK IN CURRENT OCCUPATION   FROM                    TO' }); s.textField('b16_from', r.unableFrom, R + 2, top + 8, rw * 0.45, 9); s.textField('b16_to', r.unableTo, R + rw * 0.52, top + 8, rw * 0.45, 9)
  top += 18
  /* 17 / 18 */
  s.box(L, top, half, 18, { caption: '17. NAME OF REFERRING PROVIDER OR OTHER SOURCE                                         17a.                      17b. NPI' })
  s.textField('b17_qual', r.referringQual, L + 2, top + 8, 18, 9, { size: 7 }); s.textField('b17_name', r.referringName, L + 22, top + 8, half * 0.5, 9); s.textField('b17a', '', L + half * 0.56, top + 8, half * 0.17, 9); s.textField('b17b', r.referringNpi, L + half * 0.78, top + 8, half * 0.21, 9)
  s.box(R, top, rw, 18, { caption: '18. HOSPITALIZATION DATES RELATED TO CURRENT SERVICES   FROM                    TO' }); s.textField('b18_from', r.hospFrom, R + 2, top + 8, rw * 0.45, 9); s.textField('b18_to', r.hospTo, R + rw * 0.52, top + 8, rw * 0.45, 9)
  top += 18
  /* 19 / 20 */
  s.cell('b19', r.additionalInfo, '19. ADDITIONAL CLAIM INFORMATION (Designated by NUCC)', L, top, half, 18)
  s.box(R, top, rw, 18, { caption: '20. OUTSIDE LAB?                        $ CHARGES' }); s.label(R + 4, top + 15, 'YES', { size: 4.6 }); s.check('b20_y', r.outsideLab, R + 16, top + 8); s.label(R + 30, top + 15, 'NO', { size: 4.6 }); s.check('b20_n', !r.outsideLab, R + 40, top + 8); s.textField('b20_charges', r.outsideLabCharges, R + rw * 0.55, top + 8, rw * 0.42, 9, { align: 2 })
  top += 18
  /* 21 / 22 / 23 */
  s.box(L, top, half, 40, { caption: '21. DIAGNOSIS OR NATURE OF ILLNESS OR INJURY  Relate A-L to service line below (24E)        ICD Ind.' })
  s.textField('b21_ind', r.icdInd, L + half - 22, top + 1, 14, 8, { size: 7, align: 1 })
  for (let i = 0; i < 12; i++) {
    const col = i % 4, row = Math.floor(i / 4)
    const x = L + 4 + col * (half / 4), y = top + 12 + row * 9
    s.label(x, y + 6, `${'ABCDEFGHIJKL'[i]}.`, { size: 5 })
    s.textField(`b21_${'ABCDEFGHIJKL'[i]}`, r.dx[i], x + 9, y - 1, half / 4 - 14, 8, { size: 7 })
  }
  s.box(R, top, rw, 20, { caption: '22. RESUBMISSION CODE          ORIGINAL REF. NO.' }); s.textField('b22_code', r.resubmissionCode, R + 2, top + 9, rw * 0.3, 9); s.textField('b22_ref', r.originalRef, R + rw * 0.36, top + 9, rw * 0.62, 9)
  s.cell('b23', r.priorAuth, '23. PRIOR AUTHORIZATION NUMBER', R, top + 20, rw, 20)
  top += 40
  return top
}

const COLS = [
  /* [caption, width-fraction] — box 24 A..J */
  ['24. A. DATE(S) OF SERVICE   From            To', 0.19], ['B. POS', 0.055], ['C. EMG', 0.035], ['D. PROCEDURES, SERVICES, OR SUPPLIES   CPT/HCPCS      MODIFIER', 0.265],
  ['E. DX PTR', 0.07], ['F. $ CHARGES', 0.1], ['G. UNITS', 0.05], ['H. EPSDT', 0.045], ['I. QUAL', 0.04], ['J. RENDERING PROVIDER ID. #', 0.15]
]

function drawLines(s, r, top, lines, offset) {
  const W = PAGE_W - 2 * M
  let x = M
  s.box(M, top, W, 10)
  const xs = COLS.map(([, f]) => { const start = x; x += f * W; return [start, f * W] })
  COLS.forEach(([cap], i) => { s.page.drawLine({ start: { x: xs[i][0], y: s.y(top) }, end: { x: xs[i][0], y: s.y(top + 10 + 6 * 18) }, thickness: 0.6, color: RED }); s.label(xs[i][0] + 2, top + 7, cap, { size: 4.2 }) })
  top += 10
  for (let i = 0; i < 6; i++) {
    const line = lines[i] || null, n = offset + i + 1, y = top + i * 18
    s.page.drawLine({ start: { x: M, y: s.y(y + 18) }, end: { x: M + W, y: s.y(y + 18) }, thickness: 0.6, color: RED })
    s.label(M - 7, y + 12, String(n), { size: 5, color: GREY })
    const f = (name, value, col, part = 0, parts = 1, opts = {}) => { const [cx, cw] = xs[col]; const pw = cw / parts; s.textField(`l${n}_${name}`, value, cx + 1 + part * pw, y + 4, pw - 2, 11, { size: 7, ...opts }) }
    f('from', line?.from || '', 0, 0, 2); f('to', line?.to || '', 0, 1, 2)
    f('pos', line?.pos || '', 1, 0, 1, { align: 1 }); f('emg', line?.emg || '', 2, 0, 1, { align: 1 })
    const [dx0, dw] = xs[3]; s.textField(`l${n}_cpt`, line?.cpt || '', dx0 + 1, y + 4, dw * 0.34, 11, { size: 7 })
    for (let m = 0; m < 4; m++) s.textField(`l${n}_mod${m + 1}`, line?.mods?.[m] || '', dx0 + dw * 0.36 + m * dw * 0.16, y + 4, dw * 0.15, 11, { size: 7, align: 1 })
    f('ptr', line?.ptr || '', 4, 0, 1, { align: 1 }); f('charges', line?.charges || '', 5, 0, 1, { align: 2 }); f('units', line?.units || '', 6, 0, 1, { align: 1 }); f('epsdt', line?.epsdt || '', 7, 0, 1, { align: 1 })
    f('qual', line ? 'NPI' : '', 8, 0, 1, { size: 6, align: 1 }); f('npi', line?.npi || '', 9)
  }
  return top + 6 * 18
}

function drawBottom(s, r, top) {
  const W = PAGE_W - 2 * M, L = M
  const c1 = W * 0.3, c2 = W * 0.18, c3 = W * 0.2
  s.box(L, top, c1, 18, { caption: '25. FEDERAL TAX I.D. NUMBER            SSN   EIN' }); s.textField('b25', r.federalTaxId, L + 2, top + 8, c1 * 0.6, 9); s.check('b25_ssn', r.taxIdType === 'SSN', L + c1 * 0.72, top + 8); s.check('b25_ein', r.taxIdType === 'EIN', L + c1 * 0.86, top + 8)
  s.cell('b26', r.patientAccount, "26. PATIENT'S ACCOUNT NO.", L + c1, top, c2, 18)
  s.box(L + c1 + c2, top, c3, 18, { caption: '27. ACCEPT ASSIGNMENT? (For govt. claims)' }); s.label(L + c1 + c2 + 4, top + 15, 'YES', { size: 4.6 }); s.check('b27_y', r.acceptAssignment, L + c1 + c2 + 16, top + 8); s.label(L + c1 + c2 + 30, top + 15, 'NO', { size: 4.6 }); s.check('b27_n', !r.acceptAssignment, L + c1 + c2 + 40, top + 8)
  const rest = W - c1 - c2 - c3
  s.cell('b28', r.totalCharge, '28. TOTAL CHARGE', L + c1 + c2 + c3, top, rest / 3, 18, { align: 2 })
  s.cell('b29', r.amountPaid, '29. AMOUNT PAID', L + c1 + c2 + c3 + rest / 3, top, rest / 3, 18, { align: 2 })
  s.cell('b30', '', '30. Rsvd for NUCC Use', L + c1 + c2 + c3 + (2 * rest) / 3, top, rest / 3, 18)
  top += 18
  const w3 = W / 3
  s.box(L, top, w3, 40, { caption: '31. SIGNATURE OF PHYSICIAN OR SUPPLIER INCLUDING DEGREES OR CREDENTIALS' })
  s.textField('b31_signed', r.physicianSignature, L + 2, top + 12, w3 - 4, 14, { size: 8 }); s.label(L + 4, top + 36, 'SIGNED', { size: 4.6 }); s.label(L + w3 * 0.6, top + 36, 'DATE', { size: 4.6 }); s.textField('b31_date', r.signatureDate, L + w3 * 0.7, top + 27, w3 * 0.28, 9)
  s.box(L + w3, top, w3, 40, { caption: '32. SERVICE FACILITY LOCATION INFORMATION' })
  s.textField('b32', [r.facilityName, r.facilityAddress].filter(Boolean).join('\n'), L + w3 + 2, top + 8, w3 - 4, 20, { size: 7, multiline: true })
  s.label(L + w3 + 4, top + 36, 'a. NPI', { size: 4.6 }); s.textField('b32a', r.facilityNpi, L + w3 + 22, top + 29, w3 * 0.4, 9); s.label(L + w3 + w3 * 0.55, top + 36, 'b.', { size: 4.6 }); s.textField('b32b', '', L + w3 + w3 * 0.6, top + 29, w3 * 0.37, 9)
  s.box(L + 2 * w3, top, w3, 40, { caption: '33. BILLING PROVIDER INFO & PH #' })
  s.textField('b33_phone', r.billingPhone, L + 2 * w3 + w3 * 0.6, top + 0.5, w3 * 0.39, 8, { size: 6 })
  s.textField('b33', [r.billingName, r.billingAddress].filter(Boolean).join('\n'), L + 2 * w3 + 2, top + 8, w3 - 4, 20, { size: 7, multiline: true })
  s.label(L + 2 * w3 + 4, top + 36, 'a. NPI', { size: 4.6 }); s.textField('b33a', r.billingNpi, L + 2 * w3 + 22, top + 29, w3 * 0.4, 9); s.label(L + 2 * w3 + w3 * 0.55, top + 36, 'b.', { size: 4.6 }); s.textField('b33b', r.billingOther, L + 2 * w3 + w3 * 0.6, top + 29, w3 * 0.37, 9)
  top += 40
  s.label(L, top + 8, 'NUCC Instruction Manual available at: www.nucc.org', { size: 4.6, bold: false })
  s.label(PAGE_W - M - 150, top + 8, 'PLEASE PRINT OR TYPE', { size: 5 })
  s.label(PAGE_W - M - 80, top + 15, 'APPROVED OMB-0938-1197 FORM 1500 (02-12)', { size: 4.2, bold: false })
}

/**
 * Build the PDF. Returns a Blob (browser) — use `downloadBlob` or open in a tab.
 * @param {object} values  claim form values (ClaimForm shape)
 * @param {object} ctx     { providers, facilities, payers, practice, flatten }
 */
export async function buildHcfaPdf(values, ctx = {}) {
  const r = hcfaRecordFrom(values, ctx)
  const doc = await PDFDocument.create()
  doc.setTitle(`CMS-1500 — Claim ${values?.id || 'new'}`)
  doc.setCreator('SanoNode')
  const fonts = { regular: await doc.embedFont(StandardFonts.Helvetica), bold: await doc.embedFont(StandardFonts.HelveticaBold) }
  const form = doc.getForm()
  const pages = Math.max(1, Math.ceil(r.lines.length / 6))
  for (let p = 0; p < pages; p++) {
    const page = doc.addPage([PAGE_W, PAGE_H])
    const s = new Sheet(doc, page, fonts, form, p === 0 ? '' : `p${p + 1}_`)
    drawHeader(s, r, p + 1, pages)
    const top = drawTop(s, { ...r, totalCharge: p === pages - 1 ? r.totalCharge : '' })
    const after = drawLines(s, r, top, r.lines.slice(p * 6, p * 6 + 6), p * 6)
    drawBottom(s, { ...r, totalCharge: p === pages - 1 ? r.totalCharge : 'CONTINUED' }, after)
  }
  form.updateFieldAppearances(fonts.regular)
  if (ctx.flatten) form.flatten()
  const bytes = await doc.save()
  return typeof Blob === 'undefined' ? bytes : new Blob([bytes], { type: 'application/pdf' })
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = filename; a.rel = 'noopener'
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export const hcfaFileName = values => `claim-${values?.id || 'new'}-cms1500.pdf`
