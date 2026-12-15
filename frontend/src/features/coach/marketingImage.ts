/**
 * The coach's advertising pictures, drawn on this device: an Instagram story (1080×1920) and an
 * A4 poster for the gym (1240×1754, 150 dpi). Both show who he is, what he offers and a QR code
 * that opens his public profile. Nothing is sent anywhere to make them.
 */

import { qrModules } from './workspace'

export type MarketingKind = 'story' | 'poster'

export interface MarketingData {
  name: string
  initials: string
  photo: Blob | null
  /** Already translated, e.g. ["Snaga", "Početnici"]. */
  specialties: string[]
  place: string
  /** e.g. "od 2.500 RSD / trening", or null without a price list. */
  price: string | null
  /** What the price is for, e.g. "Individualni trening". */
  priceLabel: string | null
  /** e.g. "4,8 · 12 ocena", or null without reviews. */
  rating: string | null
  /** An introductory offer, e.g. "Prvi mesec -20%". */
  offer: string | null
  /** The profile link the QR code opens. */
  url: string
  headline: string
  scan: string
}

const SIZES: Record<MarketingKind, { width: number; height: number }> = {
  story: { width: 1080, height: 1920 },
  poster: { width: 1240, height: 1754 },
}

const THEMES = {
  story: { background: '#141513', panel: '#22241f', text: '#ffffff', muted: '#a5a8a2', accent: '#ff5a1f' },
  poster: { background: '#f4f1ea', panel: '#ffffff', text: '#151614', muted: '#6b6e67', accent: '#ff5a1f' },
}

const FAMILY = "'Archivo Variable', system-ui, sans-serif"

/** Splits text into at most `max` lines that fit `width`; the last one ends with … when cut. */
export function wrapLines(measure: (text: string) => number, text: string, width: number, max: number): string[] {
  const words = text.split(/\s+/).filter(Boolean)
  const lines: string[] = []
  let line = ''
  for (const word of words) {
    const next = line ? `${line} ${word}` : word
    if (measure(next) <= width || !line) {
      line = next
      continue
    }
    lines.push(line)
    line = word
    if (lines.length === max) break
  }
  if (lines.length < max && line) lines.push(line)
  const used = lines.join(' ').split(/\s+/).length
  if (used < words.length && lines.length) {
    let last = lines[lines.length - 1]
    while (last && measure(`${last}…`) > width) last = last.slice(0, -1).trimEnd()
    lines[lines.length - 1] = `${last}…`
  }
  return lines
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
}

async function drawPhoto(ctx: CanvasRenderingContext2D, data: MarketingData, cx: number, cy: number, r: number, accent: string) {
  ctx.save()
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.closePath()
  ctx.clip()
  let drawn = false
  if (data.photo) {
    try {
      const bitmap = await createImageBitmap(data.photo)
      const scale = Math.max((r * 2) / bitmap.width, (r * 2) / bitmap.height)
      const w = bitmap.width * scale, h = bitmap.height * scale
      ctx.drawImage(bitmap, cx - w / 2, cy - h / 2, w, h)
      drawn = true
    } catch { /* initials instead */ }
  }
  if (!drawn) {
    ctx.fillStyle = accent
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2)
    ctx.fillStyle = '#ffffff'
    ctx.font = `800 ${Math.round(r * 0.8)}px ${FAMILY}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(data.initials, cx, cy)
  }
  ctx.restore()
}

function drawQr(ctx: CanvasRenderingContext2D, modules: boolean[][], left: number, top: number, side: number) {
  // Whole pixels everywhere: fractional edges leave faint seams that hurt scanning.
  const x = Math.round(left), y = Math.round(top), size = Math.round(side)
  ctx.fillStyle = '#ffffff'
  roundRect(ctx, x, y, size, size, size * 0.06)
  ctx.fill()
  const cell = Math.floor(size / (modules.length + 4))
  const offset = Math.round((size - cell * modules.length) / 2)
  ctx.fillStyle = '#151614'
  modules.forEach((row, my) => {
    // One rectangle per run of dark modules in a row.
    let start = -1
    row.forEach((dark, mx) => {
      if (dark && start < 0) start = mx
      if ((!dark || mx === row.length - 1) && start >= 0) {
        const end = dark ? mx + 1 : mx
        ctx.fillRect(x + offset + start * cell, y + offset + my * cell, (end - start) * cell, cell)
        start = -1
      }
    })
  })
}

/** Draws the picture and returns it as a PNG. */
export async function renderMarketing(kind: MarketingKind, data: MarketingData): Promise<Blob> {
  const { width, height } = SIZES[kind]
  const theme = THEMES[kind]
  try {
    await Promise.all([document.fonts?.load(`800 64px ${FAMILY}`, 'AŠČĆ'), document.fonts?.load(`600 32px ${FAMILY}`, 'AŠČĆ')])
  } catch { /* system font */ }
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas is not available')
  const u = width / 1080  // layout unit
  const pad = 80 * u
  const inner = width - pad * 2
  const center = width / 2

  ctx.fillStyle = theme.background
  ctx.fillRect(0, 0, width, height)
  ctx.fillStyle = theme.accent
  ctx.fillRect(0, 0, width, 14 * u)

  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = theme.accent
  ctx.font = `800 ${Math.round(40 * u)}px ${FAMILY}`
  ctx.fillText('POMAK', pad, 120 * u)
  ctx.fillStyle = theme.muted
  ctx.font = `700 ${Math.round(30 * u)}px ${FAMILY}`
  ctx.textAlign = 'right'
  ctx.fillText(data.headline.toUpperCase(), width - pad, 120 * u)

  let y = 200 * u
  const photo = (kind === 'story' ? 190 : 150) * u
  await drawPhoto(ctx, data, center, y + photo, photo, theme.accent)
  y += photo * 2 + 90 * u

  ctx.textAlign = 'center'
  ctx.fillStyle = theme.text
  const nameSize = Math.round((kind === 'story' ? 104 : 92) * u)
  ctx.font = `800 ${nameSize}px ${FAMILY}`
  ;(ctx as CanvasRenderingContext2D & { fontStretch?: string }).fontStretch = 'condensed'
  for (const line of wrapLines((t) => ctx.measureText(t).width, data.name.toUpperCase(), inner, 2)) {
    ctx.fillText(line, center, y)
    y += nameSize * 1.02
  }
  ;(ctx as CanvasRenderingContext2D & { fontStretch?: string }).fontStretch = 'normal'

  const small = Math.round(38 * u)
  ctx.font = `600 ${small}px ${FAMILY}`
  ctx.fillStyle = theme.muted
  y += 10 * u
  for (const line of [data.specialties.join(' · '), data.place].filter(Boolean)) {
    for (const part of wrapLines((t) => ctx.measureText(t).width, line, inner, 2)) {
      ctx.fillText(part, center, y)
      y += small * 1.35
    }
  }
  if (data.rating) {
    ctx.fillStyle = theme.accent
    ctx.font = `800 ${Math.round(42 * u)}px ${FAMILY}`
    ctx.fillText(`★ ${data.rating}`, center, y + 10 * u)
    y += 70 * u
  }

  if (data.price || data.offer) {
    y += 20 * u
    const boxH = (data.price && data.offer ? 230 : 170) * u
    ctx.fillStyle = theme.panel
    roundRect(ctx, pad, y, inner, boxH, 36 * u)
    ctx.fill()
    let by = y + 70 * u
    if (data.priceLabel && data.price) {
      ctx.fillStyle = theme.muted
      ctx.font = `600 ${Math.round(32 * u)}px ${FAMILY}`
      ctx.fillText(wrapLines((t) => ctx.measureText(t).width, data.priceLabel, inner - 60 * u, 1)[0] ?? '', center, by)
      by += 64 * u
    }
    if (data.price) {
      ctx.fillStyle = theme.text
      ctx.font = `800 ${Math.round(56 * u)}px ${FAMILY}`
      ctx.fillText(wrapLines((t) => ctx.measureText(t).width, data.price, inner - 60 * u, 1)[0] ?? '', center, by)
      by += 64 * u
    }
    if (data.offer) {
      ctx.fillStyle = theme.accent
      ctx.font = `800 ${Math.round(40 * u)}px ${FAMILY}`
      ctx.fillText(wrapLines((t) => ctx.measureText(t).width, data.offer, inner - 60 * u, 1)[0] ?? '', center, data.price ? by : y + 100 * u)
    }
    y += boxH
  }

  // The QR code and its caption sit in the middle of what is left, as large as fits (within limits).
  const caption = Math.round(36 * u)
  const bottom = height - 80 * u
  const room = bottom - y - caption * 1.6 - 60 * u
  const qr = Math.max(260 * u, Math.min(500 * u, room))
  const qrY = y + 40 * u + Math.max(0, (room - qr) / 2)
  drawQr(ctx, await qrModules(data.url), center - qr / 2, qrY, qr)
  ctx.fillStyle = theme.text
  ctx.font = `700 ${caption}px ${FAMILY}`
  ctx.fillText(data.scan, center, qrY + qr + caption * 1.5)

  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('No picture'))), 'image/png'))
}
