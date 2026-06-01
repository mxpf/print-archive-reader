import { createWorker, PSM } from 'tesseract.js'
import type { Chapter, OcrPage, SourcePage } from '../types/book'

export type OcrEngine = 'tesseract' | 'mock'

export interface OcrProgress {
  engine: OcrEngine
  current: number
  total: number
  pageNumber?: number
  pageProgress: number
  status: string
  result?: OcrPage
  debug?: OcrDebugInfo
}

export type OcrImageFormat = 'bmp' | 'png'
export type OcrQuality = 'accurate' | 'fast'

export interface OcrDebugInfo {
  pageId: string
  pageNumber: number
  stage: string
  imageFormat: OcrImageFormat
  quality?: OcrQuality
  sourceWidth: number
  sourceHeight: number
  preparedWidth: number
  preparedHeight: number
  crop: {
    x: number
    y: number
    width: number
    height: number
  }
  rotation: number
  scale: number
  approxBytes: number
  previewDataUrl: string
  message?: string
}

type OcrProgressHandler = (progress: OcrProgress) => void
type PreparedOcrImage = {
  image: string
  debug: OcrDebugInfo
}

interface TesseractOcrOptions {
  imageFormat?: OcrImageFormat
  quality?: OcrQuality
}

const accurateOcrLongEdge = 3200
const fastOcrLongEdge = 2200
const maxOcrUpscale = 3.25
const ocrPadding = 72

const sampleParagraphs = [
  'The page had yellowed at the edges, yet the words remained clear enough to ask for another life. A private library is never quite private; it is a conversation temporarily held in trust.',
  'I marked the line because it seemed to gather the whole argument: <em>memory requires form</em>. Without margins, titles, pauses, and emphasis, the page loses part of its mercy.',
  '<strong>Every recovered page is a small act of stewardship.</strong> The work is patient, imperfect, and worth doing carefully.',
  '<blockquote>One does not preserve a book by flattening it into data. One preserves it by carrying forward its shape.</blockquote>',
]

function pageHtml(page: SourcePage, index: number) {
  const base = sampleParagraphs[index % sampleParagraphs.length]
  return `<p>${base}</p><p>This is the recognized text for page ${page.pageNumber}. It preserves <em>italic</em> and <strong>bold</strong> spans so the correction pass can keep typographic meaning.</p><hr data-page="${page.pageNumber}" />`
}

export async function runMockOcr(
  pages: SourcePage[],
  onProgress: OcrProgressHandler,
): Promise<OcrPage[]> {
  const usablePages = pages.filter((page) => !page.skipped && (page.pageRole ?? 'text') === 'text')
  const results: OcrPage[] = []

  for (let index = 0; index < usablePages.length; index += 1) {
    const page = usablePages[index]
    await new Promise((resolve) => window.setTimeout(resolve, 360))
    onProgress({
      engine: 'mock',
      current: index,
      total: usablePages.length,
      pageNumber: page.pageNumber,
      pageProgress: 0.4,
      status: `Drafting page ${page.pageNumber}`,
    })
    const result: OcrPage = {
      pageId: page.id,
      pageNumber: page.pageNumber,
      html: pageHtml(page, index),
      confidence: Math.max(83, 97 - index * 3),
      status: index % 4 === 3 ? 'needs_review' : 'complete',
    }
    results.push(result)
    onProgress({
      engine: 'mock',
      current: index + 1,
      total: usablePages.length,
      pageNumber: page.pageNumber,
      pageProgress: 0,
      status: `Finished page ${page.pageNumber}`,
      result,
    })
  }

  return results
}

export async function runTesseractOcr(
  pages: SourcePage[],
  onProgress: OcrProgressHandler,
  options: TesseractOcrOptions = {},
): Promise<OcrPage[]> {
  if (!('Worker' in window)) {
    throw new Error('This browser does not support Web Workers, which Tesseract.js needs for local OCR.')
  }

  const usablePages = pages.filter((page) => !page.skipped && (page.pageRole ?? 'text') === 'text')
  const results: OcrPage[] = []
  let activePage: SourcePage | undefined
  let activeIndex = 0
  const assetBase = getOcrAssetBase()
  const quality = options.quality ?? 'accurate'

  const worker = await createWorker('eng', 1, {
    workerPath: `${assetBase}/worker.min.js`,
    corePath: `${assetBase}/core`,
    langPath: `${assetBase}/${quality === 'accurate' ? 'lang-accurate' : 'lang-fast'}`,
    workerBlobURL: false,
    gzip: true,
    logger: (message) => {
      onProgress({
        engine: 'tesseract',
        current: activeIndex,
        total: usablePages.length,
        pageNumber: activePage?.pageNumber,
        pageProgress: Number.isFinite(message.progress) ? message.progress : 0,
        status: normalizeTesseractStatus(message.status),
      })
    },
  })

  try {
    await worker.setParameters({
      preserve_interword_spaces: '1',
      tessedit_pageseg_mode: PSM.SINGLE_COLUMN,
      user_defined_dpi: '300',
    })

    for (let index = 0; index < usablePages.length; index += 1) {
      const page = usablePages[index]
      activePage = page
      activeIndex = index
      onProgress({
        engine: 'tesseract',
        current: index,
        total: usablePages.length,
        pageNumber: page.pageNumber,
        pageProgress: 0,
        status: `Preparing page ${page.pageNumber}`,
      })

      const preparedImage = await preparePageImage(page, options.imageFormat ?? 'png', quality)
      onProgress({
        engine: 'tesseract',
        current: index,
        total: usablePages.length,
        pageNumber: page.pageNumber,
        pageProgress: 0.05,
        status: `Prepared page ${page.pageNumber}`,
        debug: preparedImage.debug,
      })

      if (!preparedImage.debug.previewDataUrl || preparedImage.debug.preparedWidth === 0 || preparedImage.debug.preparedHeight === 0) {
        const message =
          preparedImage.debug.message ??
          `Page ${page.pageNumber} is not an OCR-ready image. Go back to Capture and use the live camera or Upload with a real page photo.`
        onProgress({
          engine: 'tesseract',
          current: index,
          total: usablePages.length,
          pageNumber: page.pageNumber,
          pageProgress: 0,
          status: `Invalid source for page ${page.pageNumber}`,
          debug: {
            ...preparedImage.debug,
            stage: 'invalid source',
            message,
          },
        })
        throw new Error(message)
      }

      try {
        const { data } = await worker.recognize(preparedImage.image)
        const confidence = Math.round(data.confidence ?? 0)
        const result: OcrPage = {
          pageId: page.id,
          pageNumber: page.pageNumber,
          html: textToHtml(data.text, page.pageNumber),
          confidence,
          status: confidence < 78 || !data.text.trim() ? 'needs_review' : 'complete',
        }
        results.push(result)
        activeIndex = index + 1
        onProgress({
          engine: 'tesseract',
          current: index + 1,
          total: usablePages.length,
          pageNumber: page.pageNumber,
          pageProgress: 0,
          status: `Finished page ${page.pageNumber}`,
          result,
        })
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        onProgress({
          engine: 'tesseract',
          current: index,
          total: usablePages.length,
          pageNumber: page.pageNumber,
          pageProgress: 0,
          status: `Failed on page ${page.pageNumber}`,
          debug: {
            ...preparedImage.debug,
            stage: 'recognize failed',
            message,
          },
        })
        throw error
      }
    }
  } finally {
    await worker.terminate()
  }

  return results
}

export function buildChaptersFromOcr(ocrPages: OcrPage[]): Chapter[] {
  const midpoint = Math.ceil(ocrPages.length / 2)
  const groups = [ocrPages.slice(0, midpoint), ocrPages.slice(midpoint)].filter((group) => group.length > 0)

  return groups.map((group, index) => ({
    id: crypto.randomUUID(),
    title: index === 0 ? 'Chapter I: Recovered Pages' : 'Chapter II: Notes and Continuations',
    startPage: group[0].pageNumber,
    contentHtml: `<h2>${index === 0 ? 'Chapter I: Recovered Pages' : 'Chapter II: Notes and Continuations'}</h2>${group
      .map((page) => page.html)
      .join('\n')}`,
  }))
}

function normalizeTesseractStatus(status: string) {
  return status.replaceAll('_', ' ').replace(/^\w/, (letter) => letter.toUpperCase())
}

function getOcrAssetBase() {
  const base = import.meta.env.BASE_URL.replace(/\/$/, '')
  return `${base}/ocr`
}

async function preparePageImage(page: SourcePage, imageFormat: OcrImageFormat, quality: OcrQuality): Promise<PreparedOcrImage> {
  if (!isRasterImage(page.imageUrl)) {
    return {
      image: page.imageUrl,
      debug: {
        pageId: page.id,
        pageNumber: page.pageNumber,
        stage: 'source passthrough',
        imageFormat,
        quality,
        sourceWidth: 0,
        sourceHeight: 0,
        preparedWidth: 0,
        preparedHeight: 0,
        crop: { x: 0, y: 0, width: 0, height: 0 },
        rotation: page.rotation,
        scale: 1,
        approxBytes: page.imageUrl.length,
        previewDataUrl: '',
        message: 'Source is not a raster image URL; OCR received the source value unchanged.',
      },
    }
  }

  const sourceImage = await loadImage(page.imageUrl)
  const sourceWidth = sourceImage.naturalWidth || sourceImage.width
  const sourceHeight = sourceImage.naturalHeight || sourceImage.height
  const halfWidth = sourceWidth / 2
  const sourceCrop =
    page.captureMode === 'spread' && page.spreadSide
      ? {
          sx: page.spreadSide === 'left' ? 0 : halfWidth,
          sy: 0,
          sw: halfWidth,
          sh: sourceHeight,
        }
      : { sx: 0, sy: 0, sw: sourceWidth, sh: sourceHeight }
  const crop = applyCropMargins(sourceCrop, page.crop)
  const rotation = normalizeRotation(page.rotation)
  const targetLongEdge = quality === 'accurate' ? accurateOcrLongEdge : fastOcrLongEdge
  const scale = Math.min(maxOcrUpscale, targetLongEdge / Math.max(crop.sw, crop.sh))
  const drawWidth = Math.max(1, Math.round(crop.sw * scale))
  const drawHeight = Math.max(1, Math.round(crop.sh * scale))
  const canvas = document.createElement('canvas')
  const sideways = rotation === 90 || rotation === 270
  canvas.width = (sideways ? drawHeight : drawWidth) + ocrPadding * 2
  canvas.height = (sideways ? drawWidth : drawHeight) + ocrPadding * 2
  const context = canvas.getContext('2d')

  if (!context) {
    return {
      image: page.imageUrl,
      debug: {
        pageId: page.id,
        pageNumber: page.pageNumber,
        stage: 'canvas unavailable',
        imageFormat,
        quality,
        sourceWidth,
        sourceHeight,
        preparedWidth: 0,
        preparedHeight: 0,
        crop: {
          x: Math.round(crop.sx),
          y: Math.round(crop.sy),
          width: Math.round(crop.sw),
          height: Math.round(crop.sh),
        },
        rotation,
        scale,
        approxBytes: page.imageUrl.length,
        previewDataUrl: '',
        message: 'The browser did not provide a 2D canvas context for OCR preprocessing.',
      },
    }
  }

  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'
  context.fillStyle = '#fffaf1'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.filter = `brightness(${clamp(page.brightness, 40, 180)}%) contrast(${clamp(page.contrast, 40, 220)}%)`
  context.translate(canvas.width / 2, canvas.height / 2)
  context.rotate((rotation * Math.PI) / 180)
  context.drawImage(sourceImage, crop.sx, crop.sy, crop.sw, crop.sh, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight)
  normalizeBookPageCanvas(canvas)

  const previewDataUrl = canvas.toDataURL('image/png')
  const preparedImage = imageFormat === 'bmp' ? canvasToBmpDataUrl(canvas) : previewDataUrl

  return {
    image: preparedImage,
    debug: {
      pageId: page.id,
      pageNumber: page.pageNumber,
      stage: 'prepared image',
      imageFormat,
      quality,
      sourceWidth,
      sourceHeight,
      preparedWidth: canvas.width,
      preparedHeight: canvas.height,
      crop: {
        x: Math.round(crop.sx),
        y: Math.round(crop.sy),
        width: Math.round(crop.sw),
        height: Math.round(crop.sh),
      },
      rotation,
      scale,
      approxBytes: estimateDataUrlBytes(preparedImage),
      previewDataUrl,
    },
  }
}

function textToHtml(text: string, pageNumber: number) {
  const normalized = text.replace(/\r\n/g, '\n').trim()
  if (!normalized) {
    return `<p><mark>OCR returned no text for page ${pageNumber}. Compare against the scanned page reference and transcribe manually.</mark></p><hr data-page="${pageNumber}" />`
  }

  const paragraphs = normalized
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.replace(/\n+/g, ' ').trim())
    .filter(Boolean)

  return `${paragraphs.map((paragraph) => `<p>${escapeHtml(paragraph)}</p>`).join('\n')}<hr data-page="${pageNumber}" />`
}

function isRasterImage(source: string) {
  return /^(data:image|blob:|https?:\/\/|\/)/.test(source)
}

function loadImage(source: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('Could not load page image for OCR.'))
    image.src = source
  })
}

function applyCropMargins(
  crop: { sx: number; sy: number; sw: number; sh: number },
  margins: SourcePage['crop'],
) {
  const normalized = {
    top: clamp(margins?.top ?? 0, 0, 45),
    right: clamp(margins?.right ?? 0, 0, 45),
    bottom: clamp(margins?.bottom ?? 0, 0, 45),
    left: clamp(margins?.left ?? 0, 0, 45),
  }
  const left = crop.sw * (normalized.left / 100)
  const right = crop.sw * (normalized.right / 100)
  const top = crop.sh * (normalized.top / 100)
  const bottom = crop.sh * (normalized.bottom / 100)

  return {
    sx: crop.sx + left,
    sy: crop.sy + top,
    sw: Math.max(1, crop.sw - left - right),
    sh: Math.max(1, crop.sh - top - bottom),
  }
}

function normalizeBookPageCanvas(canvas: HTMLCanvasElement) {
  const context = canvas.getContext('2d')
  if (!context) return

  const imageData = context.getImageData(0, 0, canvas.width, canvas.height)
  const pixels = imageData.data
  const histogram = new Array<number>(256).fill(0)
  const grays = new Uint8Array(canvas.width * canvas.height)

  for (let offset = 0, grayIndex = 0; offset < pixels.length; offset += 4, grayIndex += 1) {
    const gray = Math.round(pixels[offset] * 0.299 + pixels[offset + 1] * 0.587 + pixels[offset + 2] * 0.114)
    grays[grayIndex] = gray
    histogram[gray] += 1
  }

  const total = grays.length
  const low = histogramPercentile(histogram, total * 0.02)
  const high = Math.max(low + 1, histogramPercentile(histogram, total * 0.985))
  const range = high - low

  for (let offset = 0, grayIndex = 0; offset < pixels.length; offset += 4, grayIndex += 1) {
    const normalized = clamp(((grays[grayIndex] - low) / range) * 255, 0, 255)
    const lifted = normalized > 165 ? Math.min(255, normalized + 18) : Math.max(0, normalized - 14)
    pixels[offset] = lifted
    pixels[offset + 1] = lifted
    pixels[offset + 2] = lifted
    pixels[offset + 3] = 255
  }

  context.putImageData(imageData, 0, 0)
}

function histogramPercentile(histogram: number[], target: number) {
  let running = 0
  for (let value = 0; value < histogram.length; value += 1) {
    running += histogram[value]
    if (running >= target) return value
  }
  return histogram.length - 1
}

function canvasToBmpDataUrl(canvas: HTMLCanvasElement) {
  const context = canvas.getContext('2d')
  if (!context) return canvas.toDataURL('image/png')

  const { width, height } = canvas
  const pixels = context.getImageData(0, 0, width, height).data
  const rowSize = Math.ceil((width * 3) / 4) * 4
  const pixelArraySize = rowSize * height
  const fileSize = 54 + pixelArraySize
  const buffer = new ArrayBuffer(fileSize)
  const view = new DataView(buffer)
  let offset = 0

  writeAscii(view, offset, 'BM')
  offset += 2
  view.setUint32(offset, fileSize, true)
  offset += 4
  view.setUint32(offset, 0, true)
  offset += 4
  view.setUint32(offset, 54, true)
  offset += 4
  view.setUint32(offset, 40, true)
  offset += 4
  view.setInt32(offset, width, true)
  offset += 4
  view.setInt32(offset, height, true)
  offset += 4
  view.setUint16(offset, 1, true)
  offset += 2
  view.setUint16(offset, 24, true)
  offset += 2
  view.setUint32(offset, 0, true)
  offset += 4
  view.setUint32(offset, pixelArraySize, true)
  offset += 4
  view.setInt32(offset, 2835, true)
  offset += 4
  view.setInt32(offset, 2835, true)
  offset += 4
  view.setUint32(offset, 0, true)
  offset += 4
  view.setUint32(offset, 0, true)

  for (let y = height - 1; y >= 0; y -= 1) {
    const rowStart = 54 + (height - 1 - y) * rowSize
    let rowOffset = rowStart
    for (let x = 0; x < width; x += 1) {
      const pixelOffset = (y * width + x) * 4
      view.setUint8(rowOffset, pixels[pixelOffset + 2])
      view.setUint8(rowOffset + 1, pixels[pixelOffset + 1])
      view.setUint8(rowOffset + 2, pixels[pixelOffset])
      rowOffset += 3
    }
  }

  return `data:image/bmp;base64,${arrayBufferToBase64(buffer)}`
}

function writeAscii(view: DataView, offset: number, value: string) {
  for (let index = 0; index < value.length; index += 1) {
    view.setUint8(offset + index, value.charCodeAt(index))
  }
}

function arrayBufferToBase64(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer)
  const chunkSize = 0x8000
  let binary = ''

  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize))
  }

  return btoa(binary)
}

function estimateDataUrlBytes(dataUrl: string) {
  const base64 = dataUrl.split(',')[1]
  return base64 ? Math.round((base64.length * 3) / 4) : dataUrl.length
}

function normalizeRotation(rotation: number) {
  return ((rotation % 360) + 360) % 360
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function escapeHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;')
}

// Additional OCR engines can be added beside runTesseractOcr and runMockOcr.
// Keep the adapter returning OcrPage[] so the import wizard, correction screen,
// and reader do not need to know whether text came from Tesseract.js, OCRmyPDF,
// Google Vision, ABBYY, or a private batch service.
