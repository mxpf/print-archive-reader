import { Check, Contrast, Crop, RotateCw, ScanLine, SlidersHorizontal } from 'lucide-react'
import { useState } from 'react'
import type { ImportDraft, PageCrop, PageRole, SourcePage } from '../types/book'
import { imageSurfaceStyle } from '../utils/media'

interface Props {
  draft: ImportDraft
  onChange: (draft: ImportDraft) => void
}

const defaultCrop: PageCrop = { top: 0, right: 0, bottom: 0, left: 0 }

export function PageReviewStep({ draft, onChange }: Props) {
  const [openCropPageId, setOpenCropPageId] = useState(draft.sourcePages[0]?.id ?? '')

  const updatePage = (id: string, patch: Partial<SourcePage>) =>
    onChange({ ...draft, sourcePages: draft.sourcePages.map((page) => (page.id === id ? { ...page, ...patch } : page)) })

  const updatePageRole = (id: string, pageRole: PageRole) =>
    updatePage(id, {
      pageRole,
      preserveImage: pageRole === 'text' ? false : true,
      skipped: pageRole === 'cover' ? true : undefined,
    })

  const updateCrop = (page: SourcePage, side: keyof PageCrop, value: number) =>
    updatePage(page.id, {
      crop: {
        ...defaultCrop,
        ...page.crop,
        [side]: value,
      },
      cleanupStatus: 'pending',
    })

  const tightenCrop = (page: SourcePage) => {
    const crop = normalizeCrop(page.crop)
    updatePage(page.id, {
      crop: {
        top: clamp(crop.top + 2, 0, 35),
        right: clamp(crop.right + 3, 0, 35),
        bottom: clamp(crop.bottom + 2, 0, 35),
        left: clamp(crop.left + 3, 0, 35),
      },
      cleanupStatus: 'pending',
    })
    setOpenCropPageId(page.id)
  }

  return (
    <div className="grid gap-4 md:grid-cols-2">
      {draft.sourcePages.map((page) => (
        <article key={page.id} className="rounded-lg border border-stone-200 bg-white/75 p-3 shadow-sm dark:border-stone-800 dark:bg-stone-900/75">
          <div className="grid gap-3 sm:grid-cols-[128px_1fr]">
            <CropPreview page={page} />
            <div>
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-semibold text-stone-950 dark:text-white">Page {page.pageNumber}</h3>
                  {page.captureMode === 'spread' ? (
                    <p className="text-xs capitalize text-stone-500">{page.spreadSide} side of facing-page upload</p>
                  ) : null}
                </div>
                <span className="rounded-full border border-stone-200 px-2 py-1 text-xs text-stone-500 dark:border-stone-700">
                  {page.cleanupStatus}
                </span>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2">
                <Action icon={Crop} label="Crop" active={openCropPageId === page.id} onClick={() => setOpenCropPageId(openCropPageId === page.id ? '' : page.id)} />
                <Action icon={RotateCw} label="Rotate" onClick={() => updatePage(page.id, { rotation: page.rotation + 90, cleanupStatus: 'pending' })} />
                <Action icon={ScanLine} label="Tighten" onClick={() => tightenCrop(page)} />
                <Action icon={SlidersHorizontal} label="Bright" onClick={() => updatePage(page.id, { brightness: clamp(page.brightness + 8, 40, 180), cleanupStatus: 'pending' })} />
                <Action icon={Contrast} label="Contrast" onClick={() => updatePage(page.id, { contrast: clamp(page.contrast + 10, 40, 220), cleanupStatus: 'pending' })} />
                <Action icon={Check} label="Accept" onClick={() => updatePage(page.id, { cleanupStatus: 'accepted' })} />
              </div>
              {openCropPageId === page.id ? (
                <div className="mt-3 rounded-md border border-stone-200 bg-stone-50/80 p-3 dark:border-stone-800 dark:bg-stone-950/60">
                  <div className="flex items-center justify-between gap-3">
                    <h4 className="font-sans text-[0.68rem] font-semibold uppercase tracking-[0.14em] text-stone-500">
                      Crop margins
                    </h4>
                    <button
                      type="button"
                      onClick={() => updatePage(page.id, { crop: defaultCrop, cleanupStatus: 'pending' })}
                      className="font-sans text-xs font-semibold text-stone-600 underline decoration-stone-300 underline-offset-4 dark:text-stone-300"
                    >
                      Reset
                    </button>
                  </div>
                  <div className="mt-3 grid gap-3">
                    <CropSlider label="Top" value={normalizeCrop(page.crop).top} onChange={(value) => updateCrop(page, 'top', value)} />
                    <CropSlider label="Right" value={normalizeCrop(page.crop).right} onChange={(value) => updateCrop(page, 'right', value)} />
                    <CropSlider label="Bottom" value={normalizeCrop(page.crop).bottom} onChange={(value) => updateCrop(page, 'bottom', value)} />
                    <CropSlider label="Left" value={normalizeCrop(page.crop).left} onChange={(value) => updateCrop(page, 'left', value)} />
                  </div>
                </div>
              ) : null}
              <div className="mt-3 grid gap-3 rounded-md border border-stone-200 bg-stone-50/80 p-3 dark:border-stone-800 dark:bg-stone-950/60">
                <CleanupSlider
                  label="Brightness"
                  min={40}
                  max={180}
                  value={page.brightness}
                  onChange={(value) => updatePage(page.id, { brightness: value, cleanupStatus: 'pending' })}
                />
                <CleanupSlider
                  label="Contrast"
                  min={40}
                  max={220}
                  value={page.contrast}
                  onChange={(value) => updatePage(page.id, { contrast: value, cleanupStatus: 'pending' })}
                />
              </div>
              <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto]">
                <label className="grid gap-1 text-xs font-medium uppercase tracking-[0.12em] text-stone-500">
                  Role
                  <select
                    value={page.pageRole ?? 'text'}
                    onChange={(event) => updatePageRole(page.id, event.target.value as PageRole)}
                    className="h-9 rounded-md border border-stone-200 bg-white px-2 text-sm normal-case tracking-normal text-stone-900 outline-none dark:border-stone-700 dark:bg-stone-950 dark:text-stone-100"
                  >
                    <option value="text">Text page</option>
                    <option value="cover">Cover image</option>
                    <option value="illustration">Illustration</option>
                  </select>
                </label>
                <label className="flex items-end gap-2 pb-2 text-sm text-stone-600 dark:text-stone-300">
                  <input
                    type="checkbox"
                    checked={Boolean(page.preserveImage)}
                    onChange={(event) =>
                      updatePage(page.id, {
                        preserveImage: event.target.checked,
                        pageRole: event.target.checked && (page.pageRole ?? 'text') === 'text' ? 'illustration' : page.pageRole,
                      })
                    }
                  />
                  Keep image
                </label>
              </div>
              {page.note ? <p className="mt-3 text-sm text-stone-500">Note: {page.note}</p> : null}
            </div>
          </div>
        </article>
      ))}
    </div>
  )
}

function CropPreview({ page }: { page: SourcePage }) {
  const crop = normalizeCrop(page.crop)

  return (
    <div className="relative aspect-[2/3] overflow-hidden rounded-md border border-stone-200 bg-stone-100 dark:border-stone-800 dark:bg-stone-950">
      <div className="absolute inset-0" style={imageSurfaceStyle(page.imageUrl, page.spreadSide)} />
      <div
        className="absolute rounded-sm border-2 border-white shadow-[0_0_0_999px_rgba(0,0,0,0.35)] ring-1 ring-stone-950/30"
        style={{
          top: `${crop.top}%`,
          right: `${crop.right}%`,
          bottom: `${crop.bottom}%`,
          left: `${crop.left}%`,
        }}
      />
    </div>
  )
}

function Action({
  icon: Icon,
  label,
  onClick,
  active,
}: {
  icon: typeof Crop
  label: string
  onClick?: () => void
  active?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex h-11 flex-col items-center justify-center gap-0.5 rounded-md border text-xs transition ${
        active
          ? 'border-stone-950 bg-stone-950 text-white dark:border-stone-100 dark:bg-stone-100 dark:text-stone-950'
          : 'border-stone-200 bg-stone-50 text-stone-700 dark:border-stone-700 dark:bg-stone-950 dark:text-stone-300'
      }`}
    >
      <Icon size={15} />
      {label}
    </button>
  )
}

function CropSlider({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  return <CleanupSlider label={label} min={0} max={35} value={value} onChange={onChange} suffix="%" />
}

function CleanupSlider({
  label,
  min,
  max,
  value,
  onChange,
  suffix = '',
}: {
  label: string
  min: number
  max: number
  value: number
  onChange: (value: number) => void
  suffix?: string
}) {
  return (
    <label className="grid grid-cols-[82px_1fr_48px] items-center gap-2 font-sans text-xs font-semibold uppercase tracking-[0.1em] text-stone-500">
      <span>{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        className="accent-stone-950 dark:accent-stone-100"
      />
      <span className="text-right normal-case tracking-normal text-stone-700 dark:text-stone-200">
        {value}
        {suffix}
      </span>
    </label>
  )
}

function normalizeCrop(crop: SourcePage['crop']): PageCrop {
  return {
    top: clamp(crop?.top ?? 0, 0, 35),
    right: clamp(crop?.right ?? 0, 0, 35),
    bottom: clamp(crop?.bottom ?? 0, 0, 35),
    left: clamp(crop?.left ?? 0, 0, 35),
  }
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}
