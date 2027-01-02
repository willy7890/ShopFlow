import type { PaperSize, ReceiptData } from '@/api/types'
import { tzs } from './utils'
import { receiptLineTotal, SHOPFLOW_TAGLINE } from './receipt'

/**
 * Minimal, dependency-free PDF writer for receipts.
 * Works fully offline: ShopFlow branding is drawn with PDF operators and a
 * JPEG business logo (the format produced when a logo is uploaded in
 * Settings) is embedded as a DCTDecode image XObject when present.
 */

const latin1 = (s: string): Uint8Array => {
  const normalized = s
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-')
    .replace(/×/g, 'x').replace(/…/g, '...').replace(/−/g, '-')
  const bytes = new Uint8Array(normalized.length)
  for (let i = 0; i < normalized.length; i++) bytes[i] = normalized.charCodeAt(i) > 255 ? 63 : normalized.charCodeAt(i)
  return bytes
}
const escapePdf = (s: string) => s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
const textBytes = (s: string) => latin1(escapePdf(s))
const approxWidth = (s: string, size: number, bold: boolean) => s.length * size * (bold ? 0.58 : 0.54)

function wrap(s: string, maxWidth: number, size: number, bold = false): string[] {
  const words = s.split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let current = ''
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word
    if (current && approxWidth(candidate, size, bold) > maxWidth) {
      lines.push(current)
      current = word
    } else current = candidate
  }
  if (current) lines.push(current)
  return lines.length ? lines : ['']
}

function jpegDimensions(data: Uint8Array): { width: number; height: number } | null {
  let i = 2
  while (i < data.length - 9) {
    if (data[i] !== 0xff) { i++; continue }
    const marker = data[i + 1]
    if (marker >= 0xc0 && marker <= 0xc3) {
      const height = (data[i + 5] << 8) | data[i + 6]
      const width = (data[i + 7] << 8) | data[i + 8]
      return { width, height }
    }
    const length = (data[i + 2] << 8) | data[i + 3]
    if (!length) break
    i += 2 + length
  }
  return null
}

function decodeJpeg(dataUrl?: string): { bytes: Uint8Array; width: number; height: number } | null {
  if (!dataUrl || !dataUrl.startsWith('data:image/jpeg')) return null
  try {
    const base64 = dataUrl.split(',')[1] ?? ''
    const binary = atob(base64)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    const dims = jpegDimensions(bytes)
    return dims ? { bytes, ...dims } : null
  } catch { return null }
}

type Op =
  | { type: 'text'; page: number; yTop: number; x: number; text: string; font: 'F1' | 'F2'; size: number; color: string }
  | { type: 'line'; page: number; yTop: number; x1: number; x2: number; color: string }
  | { type: 'rect'; page: number; yTop: number; x: number; yBottomFromTop: number; w: number; h: number; fill: string }
  | { type: 'roundRect'; page: number; yTop: number; x: number; w: number; h: number; radius: number; fill: string }
  | { type: 'image'; page: number; yTop: number; x: number; w: number; h: number }

const TEAL = '0.059 0.541 0.596'
const DARK = '0.063 0.157 0.173'
const GRAY = '0.357 0.455 0.471'
const BLACK = '0 0 0'

export function generateReceiptPdf(receipt: ReceiptData, paper: PaperSize): Blob {
  const isA4 = paper === 'A4'
  const pageWidth = isA4 ? 595 : 227
  const pageHeightA4 = 842
  const margin = isA4 ? 48 : 14
  const contentWidth = pageWidth - margin * 2
  const ops: Op[] = []
  let page = 0
  let y = margin // offset from the top of the page

  const newPage = () => { page++; y = margin }
  const ensure = (needed: number) => { if (isA4 && y + needed > pageHeightA4 - margin) newPage() }
  const text = (s: string, x: number, font: 'F1' | 'F2', size: number, color = BLACK, align: 'left' | 'center' | 'right' = 'left') => {
    const w = approxWidth(s, size, font === 'F2')
    const dx = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x
    ops.push({ type: 'text', page, yTop: y, x: dx, text: s, font, size, color })
  }
  const centered = (s: string, font: 'F1' | 'F2', size: number, color = BLACK) => text(s, pageWidth / 2, font, size, color, 'center')
  const row = (left: string, right: string, size = isA4 ? 10 : 8.5, bold = false, color = BLACK) => {
    ensure(16)
    text(left, margin, bold ? 'F2' : 'F1', size, color)
    text(right, pageWidth - margin, bold ? 'F2' : 'F1', size, color, 'right')
    y += size + 5
  }
  const divider = () => { ensure(12); ops.push({ type: 'line', page, yTop: y, x1: margin, x2: pageWidth - margin, color: '0.78 0.83 0.85' }); y += 8 }
  const blank = (h = 6) => { y += h }

  // ---- ShopFlow branding (drawn, so it is present on every receipt) ----
  const logoSize = isA4 ? 34 : 28
  ops.push({ type: 'roundRect', page, yTop: y, x: pageWidth / 2 - 46, w: logoSize, h: logoSize, radius: logoSize * 14 / 64, fill: TEAL })
  text('S', pageWidth / 2 - 46 + logoSize / 2, 'F2', logoSize * 0.62, '1 1 1', 'center')
  // text() recorded the S at current y; nudge baseline a little by adjusting the op just pushed
  const sOp = ops[ops.length - 1]
  if (sOp.type === 'text') sOp.yTop = y + logoSize * 0.78
  text('SHOPFLOW', pageWidth / 2 - 46 + logoSize + 8, 'F2', isA4 ? 17 : 14, TEAL)
  const wordOp = ops[ops.length - 1]
  if (wordOp.type === 'text') wordOp.yTop = y + logoSize * 0.72
  y += logoSize * 0.66
  centered(SHOPFLOW_TAGLINE, 'F1', isA4 ? 9 : 7.5, GRAY)
  y += isA4 ? 16 : 12

  const biz = receipt.business
  const logo = decodeJpeg(biz.logoUrl)
  if (logo) {
    ensure(70)
    const w = isA4 ? 120 : 80
    const h = Math.max(18, Math.min(64, (w * logo.height) / Math.max(logo.width, 1)))
    ops.push({ type: 'image', page, yTop: y, x: pageWidth / 2 - w / 2, w, h })
    y += h + 6
  }
  if (biz.businessName) { centered(biz.businessName, 'F2', isA4 ? 16 : 12, DARK); y += isA4 ? 20 : 16 }
  const bizLines: string[] = []
  if (biz.showAddress && biz.address) bizLines.push(biz.address)
  if (biz.showPhone && biz.phone) bizLines.push(biz.phone)
  if (biz.showEmail && biz.email) bizLines.push(biz.email)
  if (biz.showTinVat && biz.tinVat) bizLines.push(`TIN/VAT: ${biz.tinVat}`)
  for (const line of bizLines) for (const wrapped of wrap(line, contentWidth, isA4 ? 9.5 : 8)) { ensure(13); centered(wrapped, 'F1', isA4 ? 9.5 : 8, GRAY); y += 12 }
  divider()

  // ---- Transaction information ----
  const body = isA4 ? 10.5 : 8.5
  const detail: [string, string][] = [
    ['Receipt No.', receipt.receiptNumber],
    ['Date', receipt.date],
    ...(receipt.time ? [['Time', receipt.time] as [string, string]] : []),
    ...(receipt.cashier ? [['Cashier', receipt.cashier] as [string, string]] : []),
    ['Customer', receipt.customer || 'Walk-in customer'],
    ...(receipt.customerPhone ? [['Phone', receipt.customerPhone] as [string, string]] : []),
    ['Payment', receipt.paymentMethods.map((m) => (m === 'mm' || m === 'mobile_money' ? 'Mobile money' : m === 'cash' ? 'Cash' : m === 'bank' ? 'Bank transfer' : m === 'credit' ? 'Credit' : m)).join(', ')],
    ['Status', receipt.status],
  ]
  for (const [k, v] of detail) row(k, v, body)
  divider()

  // ---- Items ----
  ensure(20)
  if (isA4) {
    const colItem = margin
    const colQty = pageWidth - margin - 210
    const colUnit = pageWidth - margin - 140
    const colTotal = pageWidth - margin
    text('Item', colItem, 'F2', 9, GRAY); text('Qty', colQty, 'F2', 9, GRAY, 'right')
    text('Unit Price', colUnit, 'F2', 9, GRAY, 'right'); text('Total', colTotal, 'F2', 9, GRAY, 'right')
    y += 14
    for (const item of receipt.items) {
      ensure(16)
      const nameLines = wrap(item.name, 250, 10)
      nameLines.forEach((line, idx) => {
        if (idx > 0) { text(line, colItem, 'F1', 10); y += 13 }
        else text(line, colItem, 'F1', 10)
      })
      text(String(item.qty), colQty, 'F1', 10, BLACK, 'right')
      text(tzs(item.price), colUnit, 'F1', 10, BLACK, 'right')
      text(tzs(receiptLineTotal(item)), colTotal, 'F1', 10, BLACK, 'right')
      y += 15
    }
  } else {
    for (const item of receipt.items) {
      ensure(26)
      for (const line of wrap(item.name, contentWidth, 8.5, true)) { text(line, margin, 'F2', 8.5); y += 11 }
      text(`${item.qty} x ${tzs(item.price)}`, margin, 'F1', 8)
      text(tzs(receiptLineTotal(item)), pageWidth - margin, 'F2', 8.5, BLACK, 'right')
      y += 13
    }
  }
  divider()

  // ---- Totals (from the saved transaction) ----
  row('Subtotal', tzs(receipt.subtotal), body)
  if (receipt.discount > 0) row('Discount', `-${tzs(receipt.discount)}`, body)
  if (receipt.tax > 0) row('Tax', tzs(receipt.tax), body)
  row('Grand Total', tzs(receipt.total), isA4 ? 12 : 10, true, DARK)
  row('Amount Paid', tzs(receipt.paid), body)
  if (receipt.due > 0) row('Balance Due', tzs(receipt.due), body, true)
  if (receipt.change > 0) row('Change', tzs(receipt.change), body)
  if (receipt.payments.filter((p) => p.amount > 0).length > 1) {
    blank(2)
    for (const p of receipt.payments.filter((x) => x.amount > 0)) row(p.method === 'mm' ? 'Mobile money' : p.method, tzs(p.amount), 8)
  }
  divider()
  ensure(40)
  for (const line of wrap(biz.footerMessage || 'Thank you for shopping with us!', contentWidth, isA4 ? 10 : 8.5)) { centered(line, 'F1', isA4 ? 10 : 8.5, DARK); y += isA4 ? 14 : 11 }
  blank(4)
  centered('Powered by ShopFlow', 'F1', 7.5, GRAY)
  y += 10
  centered(SHOPFLOW_TAGLINE, 'F1', 7, GRAY)
  y += 12

  // ---- Assemble PDF objects ----
  const pageCount = page + 1
  const pageHeights = Array.from({ length: pageCount }, () => pageHeightA4)
  if (!isA4) {
    pageHeights[0] = Math.max(200, y + margin + 8)
  }
  const firstPageObj = logo ? 6 : 5
  const pageObjId = (i: number) => firstPageObj + i * 2
  const contentObjId = (i: number) => firstPageObj + 1 + i * 2

  const streams: Uint8Array[] = []
  for (let p = 0; p < pageCount; p++) {
    const chunks: Uint8Array[] = []
    const push = (s: string) => chunks.push(latin1(s))
    const h = pageHeights[p]
    const toY = (yTop: number) => h - yTop
    for (const op of ops.filter((o) => o.page === p)) {
      if (op.type === 'text') {
        push(`BT /${op.font} ${op.size} Tf ${op.color} rg ${op.x.toFixed(2)} ${toY(op.yTop).toFixed(2)} Td (`)
        chunks.push(textBytes(op.text))
        push(') Tj ET\n')
      } else if (op.type === 'line') {
        push(`${op.color} RG 0.5 w ${op.x1} ${toY(op.yTop).toFixed(2)} m ${op.x2} ${toY(op.yTop).toFixed(2)} l S\n`)
      } else if (op.type === 'rect') {
        push(`${op.fill} rg ${op.x} ${(h - op.yBottomFromTop).toFixed(2)} ${op.w} ${op.h} re f\n`)
      } else if (op.type === 'roundRect') {
        const bottom = h - op.yTop - op.h
        const r = op.radius
        const k = 0.55228475
        push(`${op.fill} rg ${op.x + r} ${bottom} m ${op.x + op.w - r} ${bottom} l `)
        push(`${op.x + op.w - r + k * r} ${bottom} ${op.x + op.w} ${bottom + r - k * r} ${op.x + op.w} ${bottom + r} c `)
        push(`${op.x + op.w} ${bottom + op.h - r} l `)
        push(`${op.x + op.w} ${bottom + op.h - r + k * r} ${op.x + op.w - r + k * r} ${bottom + op.h} ${op.x + op.w - r} ${bottom + op.h} c `)
        push(`${op.x + r} ${bottom + op.h} l `)
        push(`${op.x + r - k * r} ${bottom + op.h} ${op.x} ${bottom + op.h - r + k * r} ${op.x} ${bottom + op.h - r} c `)
        push(`${op.x} ${bottom + r} l `)
        push(`${op.x} ${bottom + r - k * r} ${op.x + r - k * r} ${bottom} ${op.x + r} ${bottom} c h f\n`)
      } else if (op.type === 'image' && logo) {
        push(`q ${op.w.toFixed(2)} 0 0 ${op.h.toFixed(2)} ${op.x.toFixed(2)} ${(h - op.yTop - op.h).toFixed(2)} cm /Im1 Do Q\n`)
      }
    }
    const total = chunks.reduce((a, c) => a + c.length, 0)
    const stream = new Uint8Array(total)
    let offset = 0
    for (const c of chunks) { stream.set(c, offset); offset += c.length }
    streams.push(stream)
  }

  const objects: Uint8Array[] = []
  const obj = (body: string | Uint8Array) => objects.push(typeof body === 'string' ? latin1(body) : body)
  const enc = (s: string) => latin1(s)
  const concat = (parts: Uint8Array[]) => {
    const out = new Uint8Array(parts.reduce((a, c) => a + c.length, 0))
    let o = 0
    for (const c of parts) { out.set(c, o); o += c.length }
    return out
  }

  const kids = Array.from({ length: pageCount }, (_, i) => `${pageObjId(i)} 0 R`).join(' ')
  obj(`<< /Type /Catalog /Pages 2 0 R >>`) // 1
  obj(`<< /Type /Pages /Kids [${kids}] /Count ${pageCount} >>`) // 2
  obj(`<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>`) // 3 F1
  obj(`<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>`) // 4 F2
  if (logo) {
    const header = enc(`<< /Type /XObject /Subtype /Image /Width ${logo.width} /Height ${logo.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${logo.bytes.length} >>\nstream\n`)
    obj(concat([header, logo.bytes, enc('\nendstream')])) // 5
  }
  for (let p = 0; p < pageCount; p++) {
    const resources = logo
      ? `<< /Font << /F1 3 0 R /F2 4 0 R >> /XObject << /Im1 5 0 R >> >>`
      : `<< /Font << /F1 3 0 R /F2 4 0 R >> >>`
    obj(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeights[p]}] /Resources ${resources} /Contents ${contentObjId(p)} 0 R >>`)
    const stream = streams[p]
    obj(concat([enc(`<< /Length ${stream.length} >>\nstream\n`), stream, enc('\nendstream')]))
  }

  const headerBytes = enc('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n')
  const chunks: Uint8Array[] = [headerBytes]
  let position = headerBytes.length
  const offsets: number[] = []
  objects.forEach((body, idx) => {
    offsets.push(position)
    const head = enc(`${idx + 1} 0 obj\n`)
    const tail = enc('\nendobj\n')
    chunks.push(head, body, tail)
    position += head.length + body.length + tail.length
  })
  const xrefStart = position
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const offset of offsets) xref += `${String(offset).padStart(10, '0')} 00000 n \n`
  xref += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`
  chunks.push(enc(xref))
  return new Blob([concat(chunks) as BlobPart], { type: 'application/pdf' })
}
