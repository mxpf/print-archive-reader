import { AlertCircle, Bug, CheckCircle2, FileText, Loader2, Play, RotateCcw, ScanText, Wand2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { buildChaptersFromOcr, runMockOcr, runTesseractOcr } from '../services/ocrService'
import type { OcrDebugInfo, OcrEngine, OcrImageFormat, OcrProgress, OcrQuality } from '../services/ocrService'
import type { ImportDraft, OcrPage } from '../types/book'
import { imageSurfaceStyle } from '../utils/media'

interface Props {
  draft: ImportDraft
  onChange: (draft: ImportDraft) => void
}

export function OCRProcessingStep({ draft, onChange }: Props) {
  const textPages = draft.sourcePages.filter((page) => !page.skipped && (page.pageRole ?? 'text') === 'text')
  const imageOnly = textPages.length === 0 && draft.sourcePages.some((page) => page.preserveImage && (page.pageRole ?? 'text') !== 'text')
  const [engine, setEngine] = useState<OcrEngine>(getStoredOcrEngine)
  const [imageFormat, setImageFormat] = useState<OcrImageFormat>(getStoredOcrImageFormat)
  const [quality, setQuality] = useState<OcrQuality>(getStoredOcrQuality)
  const [debugMode, setDebugMode] = useState(() => localStorage.getItem('print-archive-ocr-debug') === 'true')
  const [debugEntries, setDebugEntries] = useState<OcrDebugInfo[]>([])
  const [progress, setProgress] = useState<OcrProgress>({
    engine,
    current: draft.ocrPages.length,
    total: textPages.length,
    pageProgress: 0,
    status: draft.ocrPages.length > 0 ? 'OCR draft ready' : 'Waiting to start',
  })
  const [error, setError] = useState('')
  const running = draft.ocrStatus === 'processing'
  const pages: OcrPage[] = draft.ocrPages
  const ready = pages.length > 0 && draft.chapters.length > 0 && !running
  const completion = progress.total ? ((progress.current + progress.pageProgress) / progress.total) * 100 : 0

  useEffect(() => {
    if (textPages.length === 0 && draft.ocrStatus !== 'correcting') {
      onChange({
        ...draft,
        ocrStatus: 'correcting',
        ocrPages: [],
        chapters: [],
      })
    }
  }, [draft, imageOnly, onChange, textPages.length])

  const textPageSummary = useMemo(() => {
    const spreadPages = textPages.filter((page) => page.captureMode === 'spread').length
    if (spreadPages === 0) return `${textPages.length} text page${textPages.length === 1 ? '' : 's'} queued`
    return `${textPages.length} text page${textPages.length === 1 ? '' : 's'} queued, including ${spreadPages} facing-page crop${spreadPages === 1 ? '' : 's'}`
  }, [textPages])
  const sourcePageById = useMemo(() => new Map(draft.sourcePages.map((page) => [page.id, page])), [draft.sourcePages])
  const debugByPageId = useMemo(() => {
    const byPage = new Map<string, OcrDebugInfo>()
    debugEntries.forEach((entry) => {
      if (!byPage.has(entry.pageId)) byPage.set(entry.pageId, entry)
    })
    return byPage
  }, [debugEntries])

  const startOcr = async (selectedEngine = engine) => {
    if (running || textPages.length === 0) return
    localStorage.setItem('print-archive-ocr-engine', selectedEngine)
    localStorage.setItem('print-archive-ocr-format', imageFormat)
    localStorage.setItem('print-archive-ocr-quality', quality)
    setEngine(selectedEngine)
    setError('')
    setDebugEntries([])
    setProgress({
      engine: selectedEngine,
      current: 0,
      total: textPages.length,
      pageProgress: 0,
      status: selectedEngine === 'tesseract' ? 'Loading local OCR engine' : 'Preparing mock OCR draft',
    })
    onChange({
      ...draft,
      ocrStatus: 'processing',
      ocrPages: [],
      chapters: [],
    })

    const runningPages: OcrPage[] = []
    const handleProgress = (event: OcrProgress) => {
      setProgress(event)
      if (event.debug) {
        setDebugEntries((entries) => [event.debug as OcrDebugInfo, ...entries].slice(0, 6))
      }
      if (!event.result) return
      runningPages.push(event.result)
      onChange({
        ...draft,
        ocrStatus: 'processing',
        ocrPages: [...runningPages],
        chapters: buildChaptersFromOcr(runningPages),
      })
    }

    try {
      const recognizedPages =
        selectedEngine === 'tesseract'
          ? await runTesseractOcr(draft.sourcePages, handleProgress, { imageFormat, quality })
          : await runMockOcr(draft.sourcePages, handleProgress)
      onChange({
        ...draft,
        ocrStatus: 'correcting',
        ocrPages: recognizedPages,
        chapters: buildChaptersFromOcr(recognizedPages),
      })
      setProgress({
        engine: selectedEngine,
        current: recognizedPages.length,
        total: textPages.length,
        pageProgress: 0,
        status: 'OCR draft ready',
      })
    } catch (caught) {
      const message = describeOcrError(caught)
      setError(message)
      setProgress({
        engine: selectedEngine,
        current: runningPages.length,
        total: textPages.length,
        pageProgress: 0,
        status: 'OCR stopped',
      })
      onChange({
        ...draft,
        ocrStatus: runningPages.length > 0 ? 'correcting' : 'reviewing',
        ocrPages: runningPages,
        chapters: buildChaptersFromOcr(runningPages),
      })
    }
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[300px_1fr]">
      <aside className="rounded-lg border border-stone-200 bg-white/70 p-5 shadow-sm dark:border-stone-800 dark:bg-stone-900/70">
        <div className="flex items-center gap-3">
          {error ? (
            <AlertCircle className="text-amber-700 dark:text-amber-300" />
          ) : running ? (
            <Loader2 className="animate-spin text-stone-700 dark:text-stone-200" />
          ) : ready || imageOnly ? (
            <CheckCircle2 className="text-emerald-700" />
          ) : (
            <ScanText className="text-stone-700 dark:text-stone-200" />
          )}
          <div>
            <h3 className="font-semibold text-stone-950 dark:text-white">
              {imageOnly ? 'OCR skipped for image-only import' : error ? 'OCR needs attention' : running ? 'Recognizing pages' : ready ? 'OCR draft ready' : 'Choose OCR engine'}
            </h3>
            <p className="text-sm text-stone-500">
              {progress.current} of {progress.total} text pages
            </p>
          </div>
        </div>
        <div className="mt-5 h-2 overflow-hidden rounded-full bg-stone-200 dark:bg-stone-800">
          <div
            className="h-full rounded-full bg-stone-950 transition-all dark:bg-stone-100"
            style={{ width: `${Math.min(100, completion)}%` }}
          />
        </div>
        <p className="mt-3 text-sm leading-6 text-stone-600 dark:text-stone-300">
          {imageOnly
            ? 'No text pages are queued. Preserved covers and illustrations will be saved directly into the reader.'
            : running
              ? `${progress.status}${progress.pageNumber ? ` for page ${progress.pageNumber}` : ''}.`
              : 'Tesseract.js runs locally in your browser. The mock engine remains available when you want to test the correction flow without waiting.'}
        </p>
        {!imageOnly ? (
          <>
            <p className="mt-3 rounded-md bg-stone-100/80 px-3 py-2 text-xs leading-5 text-stone-600 dark:bg-stone-950/70 dark:text-stone-300">
              {textPageSummary}. Spread uploads are cropped to the left or right page before recognition. The original scan remains stored as the source reference.
            </p>
            <div className="mt-5 grid gap-2">
              <button
                type="button"
                onClick={() => startOcr('tesseract')}
                disabled={running}
                className={`inline-flex h-11 items-center justify-center gap-2 rounded-full px-4 text-sm font-semibold transition disabled:opacity-40 ${
                  engine === 'tesseract'
                    ? 'bg-stone-950 text-white dark:bg-stone-100 dark:text-stone-950'
                    : 'border border-stone-300 text-stone-700 dark:border-stone-700 dark:text-stone-200'
                }`}
              >
                {pages.length > 0 && engine === 'tesseract' ? <RotateCcw size={16} /> : <Play size={16} />}
                Run local OCR
              </button>
              <button
                type="button"
                onClick={() => startOcr('mock')}
                disabled={running}
                className={`inline-flex h-11 items-center justify-center gap-2 rounded-full px-4 text-sm font-semibold transition disabled:opacity-40 ${
                  engine === 'mock'
                    ? 'bg-stone-950 text-white dark:bg-stone-100 dark:text-stone-950'
                    : 'border border-stone-300 text-stone-700 dark:border-stone-700 dark:text-stone-200'
                }`}
              >
                <Wand2 size={16} />
                Use mock draft
              </button>
            </div>
            <div className="mt-4 rounded-md border border-stone-200 bg-white/70 p-3 text-sm dark:border-stone-800 dark:bg-stone-950/50">
              <button
                type="button"
                onClick={() => {
                  const nextValue = !debugMode
                  setDebugMode(nextValue)
                  localStorage.setItem('print-archive-ocr-debug', String(nextValue))
                }}
                className="inline-flex items-center gap-2 text-stone-700 dark:text-stone-200"
              >
                <Bug size={15} />
                {debugMode ? 'Hide OCR debug' : 'Show OCR debug'}
              </button>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <FormatButton
                  active={quality === 'accurate'}
                  label="Accurate"
                  onClick={() => {
                    setQuality('accurate')
                    localStorage.setItem('print-archive-ocr-quality', 'accurate')
                  }}
                />
                <FormatButton
                  active={quality === 'fast'}
                  label="Fast"
                  onClick={() => {
                    setQuality('fast')
                    localStorage.setItem('print-archive-ocr-quality', 'fast')
                  }}
                />
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <FormatButton
                  active={imageFormat === 'png'}
                  label="PNG"
                  onClick={() => {
                    setImageFormat('png')
                    localStorage.setItem('print-archive-ocr-format', 'png')
                  }}
                />
                <FormatButton
                  active={imageFormat === 'bmp'}
                  label="BMP"
                  onClick={() => {
                    setImageFormat('bmp')
                    localStorage.setItem('print-archive-ocr-format', 'bmp')
                  }}
                />
              </div>
              <p className="mt-2 text-xs leading-5 text-stone-500 dark:text-stone-400">
                Accurate uses the larger English model. PNG is the default image path; BMP remains useful for comparison.
              </p>
            </div>
            {error ? (
              <div className="mt-4 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm leading-6 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
                <strong className="block font-semibold">Local OCR failed.</strong>
                <span>{error}</span>
              </div>
            ) : null}
          </>
        ) : null}
      </aside>
      <section className="grid gap-3">
        {(debugMode || error) && debugEntries.length > 0 ? (
          <article className="rounded-lg border border-amber-200 bg-amber-50/70 p-4 text-sm shadow-sm dark:border-amber-900 dark:bg-amber-950/20">
            <div className="mb-3 flex items-center gap-2 font-semibold text-amber-950 dark:text-amber-100">
              <Bug size={16} />
              OCR debug
            </div>
            <div className="grid gap-4 md:grid-cols-[180px_minmax(0,1fr)]">
              {debugEntries[0].previewDataUrl ? (
                <img
                  src={debugEntries[0].previewDataUrl}
                  alt={`Prepared OCR preview for page ${debugEntries[0].pageNumber}`}
                  className="max-h-64 w-full rounded-md border border-amber-200 bg-white object-contain dark:border-amber-900 dark:bg-stone-950"
                />
              ) : (
                <div className="flex min-h-40 items-center justify-center rounded-md border border-dashed border-amber-300 text-xs text-amber-800 dark:border-amber-900 dark:text-amber-200">
                  No preview
                </div>
              )}
              <div className="grid gap-2 text-amber-950 dark:text-amber-100">
                <DebugLine label="Stage" value={debugEntries[0].stage} />
                <DebugLine label="Page" value={String(debugEntries[0].pageNumber)} />
                <DebugLine label="Format" value={debugEntries[0].imageFormat.toUpperCase()} />
                <DebugLine label="Quality" value={debugEntries[0].quality ?? 'unknown'} />
                <DebugLine label="Source" value={`${debugEntries[0].sourceWidth} x ${debugEntries[0].sourceHeight}`} />
                <DebugLine label="Prepared" value={`${debugEntries[0].preparedWidth} x ${debugEntries[0].preparedHeight}`} />
                <DebugLine
                  label="Crop"
                  value={`${debugEntries[0].crop.x}, ${debugEntries[0].crop.y}, ${debugEntries[0].crop.width} x ${debugEntries[0].crop.height}`}
                />
                <DebugLine label="Scale" value={debugEntries[0].scale.toFixed(3)} />
                <DebugLine label="Bytes" value={debugEntries[0].approxBytes.toLocaleString()} />
                {debugEntries[0].message ? <DebugLine label="Error" value={debugEntries[0].message} /> : null}
              </div>
            </div>
          </article>
        ) : null}
        {!running && pages.length === 0 && !imageOnly ? (
          <article className="rounded-lg border border-dashed border-stone-300 bg-white/50 p-6 text-sm leading-6 text-stone-600 dark:border-stone-700 dark:bg-stone-900/50 dark:text-stone-300">
            Start with local OCR for real scanned pages. It may take a little while the first time because the browser downloads the English language model.
          </article>
        ) : null}
        {pages.map((page) => {
          const sourcePage = sourcePageById.get(page.pageId)
          const pageDebug = debugByPageId.get(page.pageId)

          return (
            <article key={page.pageId} className="rounded-lg border border-stone-200 bg-white/75 p-4 shadow-sm dark:border-stone-800 dark:bg-stone-900/75">
              <div className="mb-3 flex items-center justify-between">
                <div className="inline-flex items-center gap-2 text-sm font-semibold">
                  <FileText size={16} />
                  Page {page.pageNumber}
                </div>
                <span className="rounded-full border border-stone-200 px-2 py-1 text-xs text-stone-500 dark:border-stone-700">
                  {page.confidence}% confidence
                </span>
              </div>
              <div className="grid gap-4 md:grid-cols-[170px_minmax(0,1fr)]">
                <div className="grid gap-3">
                  {sourcePage ? (
                    <figure>
                      <div className="aspect-[2/3] rounded-md border border-stone-200 bg-stone-100 shadow-sm dark:border-stone-700" style={imageSurfaceStyle(sourcePage.imageUrl, sourcePage.spreadSide)} />
                      <figcaption className="mt-1 font-sans text-[0.65rem] font-semibold uppercase tracking-[0.12em] text-stone-500">Source scan</figcaption>
                    </figure>
                  ) : null}
                  {pageDebug?.previewDataUrl ? (
                    <figure>
                      <img src={pageDebug.previewDataUrl} alt={`Prepared OCR input for page ${page.pageNumber}`} className="max-h-48 w-full rounded-md border border-stone-200 bg-white object-contain dark:border-stone-700 dark:bg-stone-950" />
                      <figcaption className="mt-1 font-sans text-[0.65rem] font-semibold uppercase tracking-[0.12em] text-stone-500">
                        Prepared OCR input
                      </figcaption>
                    </figure>
                  ) : null}
                </div>
                <div className="reader-content min-w-0 text-sm leading-6 text-stone-700 dark:text-stone-300" dangerouslySetInnerHTML={{ __html: page.html }} />
              </div>
            </article>
          )
        })}
      </section>
    </div>
  )
}

function getStoredOcrEngine(): OcrEngine {
  return localStorage.getItem('print-archive-ocr-engine') === 'mock' ? 'mock' : 'tesseract'
}

function getStoredOcrImageFormat(): OcrImageFormat {
  return localStorage.getItem('print-archive-ocr-format') === 'bmp' ? 'bmp' : 'png'
}

function getStoredOcrQuality(): OcrQuality {
  return localStorage.getItem('print-archive-ocr-quality') === 'fast' ? 'fast' : 'accurate'
}

function FormatButton({ active, label, onClick }: { active: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`h-9 rounded-full border px-3 text-xs font-semibold transition ${
        active
          ? 'border-stone-950 bg-stone-950 text-white dark:border-stone-100 dark:bg-stone-100 dark:text-stone-950'
          : 'border-stone-300 text-stone-600 dark:border-stone-700 dark:text-stone-300'
      }`}
    >
      {label}
    </button>
  )
}

function DebugLine({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid grid-cols-[86px_minmax(0,1fr)] gap-2 border-b border-amber-200/60 pb-1 last:border-0 dark:border-amber-900/60">
      <span className="font-sans text-[0.68rem] font-semibold uppercase tracking-[0.12em] text-amber-800/70 dark:text-amber-200/70">{label}</span>
      <span className="min-w-0 break-words font-mono text-xs">{value}</span>
    </div>
  )
}

function describeOcrError(caught: unknown) {
  if (caught instanceof Error && caught.message) return caught.message
  if (typeof caught === 'string' && caught.trim()) return caught
  if (caught instanceof Event) return caught.type ? `Browser event: ${caught.type}` : 'A browser event stopped the OCR worker.'

  try {
    const serialized = JSON.stringify(caught)
    if (serialized && serialized !== '{}') return serialized
  } catch {
    // Keep the user-facing fallback below.
  }

  return 'The OCR engine failed before returning details. Try again after reloading, or use the mock draft while we inspect the browser console.'
}
