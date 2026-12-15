import { openOcr } from '../../lib/ocr'
import { toGrey, toPgm, type Grey } from './imageGrid'
import { pictureBlocks, type PictureText } from './pictureBlocks'
import { ReadError } from './readFile'

/** The longest side that is still read: a phone's photo is bigger than it has to be. */
const LONGEST = 3000

/** PNG, JPEG, WebP, GIF or BMP, by what is in the file. */
export async function isPicture(file: File): Promise<boolean> {
  if (file.type.startsWith('image/')) return true
  const b = new Uint8Array(await file.slice(0, 12).arrayBuffer())
  const is = (...bytes: number[]) => bytes.every((x, i) => b[i] === x)
  return is(0x89, 0x50, 0x4e, 0x47) || is(0xff, 0xd8, 0xff) || is(0x47, 0x49, 0x46, 0x38) || (is(0x52, 0x49, 0x46, 0x46) && b[8] === 0x57)
}

async function load(file: File): Promise<Grey> {
  let bitmap: ImageBitmap
  // Turned the way the phone shows it.
  try { bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }) } catch { throw new ReadError('unsupported') }
  const scale = Math.min(1, LONGEST / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new ReadError('broken')
  // Transparent parts of a screenshot are white.
  context.fillStyle = '#fff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.imageSmoothingQuality = 'high'
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return toGrey(context.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)
}

/** A screenshot or a photo of a plan, read on this device. */
export async function readPicture(file: File, onProgress: (share: number) => void): Promise<PictureText> {
  const image = await load(file)
  const worker = await openOcr().catch(() => { throw new ReadError('reader') })
  try {
    const { PSM } = await import('tesseract.js')
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK })
    const read = await pictureBlocks(image, async (part) => {
      const { data } = await worker.recognize(new Blob([toPgm(part) as BlobPart]), {}, { blocks: true, text: false })
      return (data.blocks ?? []).flatMap((b) => b.paragraphs).flatMap((p) => p.lines).flatMap((l) => l.words)
        .map(({ text, confidence, bbox }) => ({ text, confidence, box: { x: bbox.x0, y: bbox.y0, width: bbox.x1 - bbox.x0, height: bbox.y1 - bbox.y0 } }))
    }, onProgress)
    if (!read.blocks.length) throw new ReadError('empty')
    return read
  } finally { await worker.terminate() }
}
