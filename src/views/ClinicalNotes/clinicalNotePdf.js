import { jsPDF } from 'jspdf'
import { dejavuSansBase64, dejavuSansRanges } from './pdf-fonts/dejavuSans.js'

// Read the print tree rather than the live controls. FormBuilder has already
// resolved conditional visibility, repeats, calculated answers and table cells.
// The tree remains in the browser; only the finished PDF Blob is uploaded.

function supportsCharacter(code) {
  if (code > 0xffff) return false
  let low = 0
  let high = dejavuSansRanges.length - 1
  while (low <= high) {
    const middle = (low + high) >> 1
    const [first, last] = dejavuSansRanges[middle]
    if (code < first) high = middle - 1
    else if (code > last) low = middle + 1
    else return true
  }
  return false
}

function validateText(text) {
  for (const char of text) {
    const code = char.codePointAt(0)
    if (char === '\n' || char === '\r' || char === '\t') continue
    // jsPDF's simple text layout cannot guarantee shaping, searchability or
    // logical order for complex/RTL scripts. Fail rather than alter a note.
    if ((code >= 0x0590 && code <= 0x08ff) || (code >= 0x0900 && code <= 0x0fff) ||
        (code >= 0x1000 && code <= 0x109f) || (code >= 0xfb1d && code <= 0xfdff) ||
        (code >= 0xfe70 && code <= 0xfeff) || (code >= 0x200b && code <= 0x200f) ||
        (code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069)) {
      throw new Error('This PDF exporter cannot reliably render or preserve this writing system. PDF was not uploaded; use Print or a compatible PDF renderer.')
    }
    if (!supportsCharacter(code)) {
      // Never silently replace clinical text with missing glyphs.
      throw new Error(`This PDF font cannot display a character (U+${code.toString(16).toUpperCase()}). PDF was not uploaded. Use Print or replace the unsupported character.`)
    }
  }
}

// Generate a selectable-text document from the already-resolved print tree.
// Its structure mirrors the preview (header, patient strip, sections, inputs,
// choice marks and multi-column rows) instead of flattening it into plain text.
// Visual styling is an approximation: print and interactive layouts differ.
function nodeText(node) {
  let text = ''
  const walk = item => {
    if (item.nodeType === 3) { text += item.nodeValue || ''; return }
    if (item.nodeType !== 1 || item.hidden) return
    const tag = item.tagName.toLowerCase()
    if (['script', 'style', 'noscript'].includes(tag) || item.classList.contains('fb-print-choice-mark')) return
    if (tag === 'br') { text += '\n'; return }
    const block = ['p', 'div', 'li', 'tr', 'section'].includes(tag)
    if (block && text && !text.endsWith('\n')) text += '\n'
    Array.from(item.childNodes).forEach(walk)
    if (block && !text.endsWith('\n')) text += '\n'
  }
  walk(node)
  return text.replace(/\r\n?/g, '\n').replace(/[\t\u00a0 ]+/g, ' ').replace(/ *\n */g, '\n').trim()
}
function validImage(node) {
  const src = node.getAttribute('src') || ''
  if (!/^data:image\/(png|jpeg|jpg|webp);base64,/i.test(src)) throw new Error('An image in this clinical note cannot be embedded safely. PDF was not uploaded.')
  return src
}
function validateTree(root) {
  if (!root) throw new Error('The clinical note content is not available for PDF export.')
  const text = nodeText(root)
  if (!text) throw new Error('There is no clinical note content to include in the PDF.')
  validateText(text)
  root.querySelectorAll('img').forEach(validImage)
}
function hasClass(node, name) { return Boolean(node?.classList?.contains(name)) }
function children(node) { return Array.from(node.children || []).filter(child => !child.hidden) }
function renderPdf(root) {
  const pdf = new jsPDF({ orientation:'portrait', unit:'pt', format:'a4', compress:true, putOnlyUsedFonts:true })
  pdf.addFileToVFS('DejaVuSans.ttf', dejavuSansBase64)
  pdf.addFont('DejaVuSans.ttf', 'ClinicalSans', 'normal')
  pdf.setFont('ClinicalSans', 'normal')
  const pageWidth = pdf.internal.pageSize.getWidth(), pageHeight = pdf.internal.pageSize.getHeight()
  const left = 40, top = 42, bottom = pageHeight - 45, width = pageWidth - left * 2
  const navy = [20, 33, 50], muted = [93, 106, 120], border = [221, 211, 203], accent = [223, 134, 58]
  let y = top
  const frames = []
  const color = c => pdf.setTextColor(...c)
  const font = size => { pdf.setFont('ClinicalSans', 'normal'); pdf.setFontSize(size) }
  const drawFrames = end => { pdf.setDrawColor(...border); pdf.setLineWidth(0.65); for (const frame of frames) if (end > frame.start + 1) pdf.roundedRect(frame.x, frame.start, frame.width, end - frame.start, 5, 5, 'S') }
  const newPage = () => {
    drawFrames(bottom)
    pdf.addPage(); y = top
    frames.forEach(frame => { frame.start = y })
    if (frames.length) y += 10
  }
  const ensure = needed => { if (y + needed > bottom) newPage() }
  const linesFor = (text, maxWidth, size) => {
    font(size)
    const paragraphs = String(text ?? '').replace(/\r\n?/g, '\n').split('\n')
    return paragraphs.flatMap(part => part ? pdf.splitTextToSize(part, Math.max(8, maxWidth)) : [''])
  }
  const drawText = (text, x, maxWidth, size = 9, opts = {}) => {
    const lines = linesFor(text, maxWidth, size), leading = opts.leading || size * 1.4
    font(size); color(opts.color || navy)
    for (const line of lines) { ensure(leading); if (line) pdf.text(line, opts.center ? x + maxWidth / 2 : x, y + size, opts.center ? { align:'center' } : undefined); y += leading }
    y += opts.after || 0
  }
  const drawImage = (node, x, maxWidth, maxHeight, centered = false) => {
    const src = validImage(node)
    let image
    try { image = pdf.getImageProperties(src) } catch { throw new Error('An image in this clinical note could not be read. PDF was not uploaded.') }
    if (!image.width || !image.height) throw new Error('An image in this clinical note has invalid dimensions. PDF was not uploaded.')
    const scale = Math.min(maxWidth / image.width, maxHeight / image.height, 1)
    const w = Math.max(1, image.width * scale), h = Math.max(1, image.height * scale)
    ensure(h + 8)
    try { pdf.addImage(src, image.fileType, centered ? x + (maxWidth - w) / 2 : x, y, w, h) }
    catch { throw new Error('An image in this clinical note could not be included in the PDF. PDF was not uploaded.') }
    y += h + 8
  }
  const drawInput = (text, x, w) => {
    // Break very long answers across pages without losing text or cutting lines.
    const lines = linesFor(text || '—', w - 16, 9.5), leading = 13.5
    let index = 0
    while (index < lines.length) {
      ensure(30)
      const capacity = Math.max(1, Math.floor((bottom - y - 12) / leading))
      const count = Math.min(capacity, lines.length - index)
      const h = Math.max(28, count * leading + 12)
      pdf.setDrawColor(...border); pdf.setLineWidth(0.65); pdf.roundedRect(x, y, w, h, 4, 4, 'S')
      font(9.5); color(navy)
      for (let i = 0; i < count; i++) if (lines[index + i]) pdf.text(lines[index + i], x + 8, y + 7 + 9.5 + i * leading)
      y += h + 6; index += count
      if (index < lines.length) newPage()
    }
  }
  const drawChoice = (node, x, w) => {
    const mark = node.querySelector('.fb-print-choice-mark')
    const label = nodeText(node)
    const lines = linesFor(label || ' ', w - 18, 9.5), leading = 14
    for (let i = 0; i < lines.length; i++) {
      ensure(leading + 2)
      if (i === 0) {
        pdf.setDrawColor(118, 130, 140); pdf.setLineWidth(.7)
        if (hasClass(mark, 'fb-print-choice-mark--radio')) pdf.circle(x + 5, y + 7, 4, 'S')
        else pdf.roundedRect(x + 1, y + 3, 8, 8, 1, 1, 'S')
        if (hasClass(mark, 'is-checked')) { pdf.setFillColor(27, 111, 104); if (hasClass(mark, 'fb-print-choice-mark--radio')) pdf.circle(x + 5, y + 7, 2.2, 'F'); else { pdf.setDrawColor(27, 111, 104); pdf.setLineWidth(1.1); pdf.line(x + 2.5, y + 7, x + 4.2, y + 9); pdf.line(x + 4.2, y + 9, x + 7.5, y + 5) } }
      }
      font(9.5); color(navy); if (lines[i]) pdf.text(lines[i], x + 16, y + 10)
      y += leading
    }
    y += 2
  }
  const drawField = (node, x, w) => {
    const parts = children(node)
    if (!parts.length) { const value = nodeText(node); if (value) drawInput(value, x, w); return }
    for (const part of parts) {
      const tag = part.tagName.toLowerCase()
      if (tag === 'strong') { drawText(nodeText(part), x, w, 9.2, { color:navy, after:3 }); continue }
      if (tag === 'img') { drawImage(part, x, Math.min(w, 210), 82); continue }
      if (hasClass(part, 'fb-print-choice')) { drawChoice(part, x, w); continue }
      if (hasClass(part, 'fb-print-choices')) { children(part).forEach(choice => drawChoice(choice, x, w)); continue }
      if (tag === 'small') { drawText(nodeText(part), x, w, 8, { color:muted, after:3 }); continue }
      // The print renderer supplies complete table/repeat text in this node.
      if (part.querySelector('img')) { renderNode(part, x, w); continue }
      const value = nodeText(part)
      if (value || tag === 'div') drawInput(value, x, w)
    }
    y += 2
  }
  const estimateField = (node, w) => {
    let h = 2
    for (const part of children(node)) {
      const tag = part.tagName.toLowerCase()
      if (tag === 'img') return Infinity // render safely in full width when rows include images
      if (tag === 'strong') h += linesFor(nodeText(part), w, 9.2).length * 12.88 + 3
      else if (hasClass(part, 'fb-print-choice')) h += linesFor(nodeText(part) || ' ', w - 18, 9.5).length * 14 + 2
      else if (hasClass(part, 'fb-print-choices')) children(part).forEach(choice => { h += linesFor(nodeText(choice) || ' ', w - 18, 9.5).length * 14 + 2 })
      else if (tag === 'small') h += linesFor(nodeText(part), w, 8).length * 11.2 + 3
      else h += Math.max(28, linesFor(nodeText(part) || '—', w - 16, 9.5).length * 13.5 + 12) + 6
    }
    return h
  }
  const drawRow = (node, x, w) => {
    const cols = children(node), gap = 10
    if (!cols.length) return
    // Respect percentage widths emitted by the editor when available.
    const widths = (node.style?.gridTemplateColumns || '').match(/[\d.]+(?=fr|%)/g)?.map(Number) || []
    const weights = widths.length === cols.length && widths.every(n => n > 0) ? widths : cols.map(() => 1)
    const total = weights.reduce((a,b) => a+b, 0), available = w - gap * (cols.length - 1)
    const columnWidths = weights.map(v => available * v / total)
    const height = Math.max(...cols.map((col, i) => hasClass(col, 'fb-print-field') ? estimateField(col, columnWidths[i]) : Infinity))
    if (!Number.isFinite(height) || height > bottom - top - 20) { cols.forEach(col => renderNode(col, x, w)); return }
    ensure(height + 4)
    const start = y; let xOffset = 0, end = start
    cols.forEach((col,i) => { y = start; drawField(col, x + xOffset, columnWidths[i]); end = Math.max(end,y); xOffset += columnWidths[i] + gap })
    y = end + 4
  }
  const drawPatient = (node, x, w) => {
    const items = children(node), gap = 6
    if (!items.length) return
    const cw = (w - gap * (items.length - 1)) / items.length
    const cards = items.map(item => { const parts = children(item); return { label:nodeText(parts.find(el => el.tagName.toLowerCase() === 'strong') || item), value:nodeText(parts.find(el => el.tagName.toLowerCase() === 'span') || item) } })
    const h = Math.max(...cards.map(card => 18 + linesFor(card.label, cw - 12, 7).length * 10 + linesFor(card.value, cw - 12, 9).length * 13))
    if (h > bottom - top - 20) { cards.forEach(card => { drawText(card.label,x,w,8,{color:muted}); drawInput(card.value,x,w) }); return }
    ensure(h + 10)
    const start = y
    cards.forEach((card,i) => { const cx = x + i * (cw + gap); pdf.setDrawColor(...border); pdf.setFillColor(249,250,250); pdf.roundedRect(cx,start,cw,h,4,4,'FD'); y=start+5; drawText(card.label,cx+6,cw-12,7,{color:muted}); drawText(card.value,cx+6,cw-12,9) })
    y = start + h + 12
  }
  const drawHeader = (node,x,w) => {
    for (const child of children(node)) {
      const tag = child.tagName.toLowerCase()
      if (tag === 'img') { const box = Math.min(w,150); drawImage(child, x + (w - box) / 2, box, 65, true) }
      else if (tag === 'h1') drawText(nodeText(child),x,w,17,{center:true,after:5})
      else if (tag === 'p') drawText(nodeText(child),x,w,9,{center:true,color:muted,after:5})
      else if (hasClass(child,'fb-print-version-date')) {
        for (const meta of children(child)) if (!hasClass(meta,'fb-meta-divider')) { const value = children(meta).length ? children(meta).map(nodeText).filter(Boolean).join(' ') : nodeText(meta); if (value) drawText(value,x,w,8.5,{after:2}) }
      } else if (!hasClass(child,'fb-print-header-accent')) renderNode(child,x,w)
    }
    ensure(12); pdf.setDrawColor(...border); pdf.line(x,y,x+w,y); y += 14
  }
  const renderNode = (node,x,w) => {
    if (!node || node.nodeType !== 1 || node.hidden) return
    const tag = node.tagName.toLowerCase()
    if (['script','style','noscript','hr'].includes(tag)) return
    if (hasClass(node,'fb-print-header')) { drawHeader(node,x,w); return }
    if (hasClass(node,'fb-print-patient-strip')) { drawPatient(node,x,w); return }
    if (hasClass(node,'fb-print-section-label')) { drawText(nodeText(node),x,w,9,{color:muted,after:5}); return }
    if (hasClass(node,'fb-print-row')) { drawRow(node,x,w); return }
    if (hasClass(node,'fb-print-field')) { drawField(node,x,w); return }
    if (hasClass(node,'fb-print-section')) {
      ensure(48); const frame = { x, width:w, start:y }; frames.push(frame); y += 10
      for (const child of children(node)) renderNode(child,x+12,w-24)
      y += 7; pdf.setDrawColor(...border); pdf.setLineWidth(.65); pdf.roundedRect(frame.x,frame.start,frame.width,Math.max(1,y-frame.start),5,5,'S'); frames.pop(); y += 10; return
    }
    if (tag === 'img') { drawImage(node,x,Math.min(w,210),82); return }
    if (['h1','h2','h3','h4','h5','h6'].includes(tag)) { drawText(nodeText(node),x,w,tag==='h1'?16:11,{after:7}); return }
    if (tag === 'p' || tag === 'small' || tag === 'strong') { const text=nodeText(node); if(text) drawText(text,x,w,tag==='small'?8:9,{color:tag==='small'?muted:navy,after:4}); return }
    // Preserve both direct text nodes and nested content in unfamiliar wrappers.
    for (const child of Array.from(node.childNodes || [])) {
      if (child.nodeType === 1) renderNode(child,x,w)
      else if (child.nodeType === 3 && child.nodeValue?.trim()) drawText(child.nodeValue.trim(),x,w,9,{after:3})
    }
  }
  renderNode(root,left,width)
  const pages = pdf.getNumberOfPages()
  for (let page=1; page<=pages; page++) { pdf.setPage(page); font(8); color(muted); pdf.text(`Page ${page} of ${pages}`,pageWidth-left,pageHeight-22,{align:'right'}) }
  const blob=pdf.output('blob')
  if (!(blob instanceof Blob) || blob.type !== 'application/pdf' || blob.size === 0) throw new Error('The clinical note PDF could not be generated.')
  return blob
}

/** Render the resolved clinical-note print tree to a styled, text-based PDF Blob. */
export async function generateClinicalNotePdf(root) {
  validateTree(root)
  return renderPdf(root)
}
export default generateClinicalNotePdf
