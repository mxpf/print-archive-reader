# Personal Reading Archive

I wanted to keep part of my pre-DRM book collection with me during the day, so I designed a mobile-first prototype for turning personal print books into a searchable, typography-focused reading library.

**[Open the prototype](https://maxpfennig.haus/print-archive-reader/)**

![Personal Reading Archive library](docs/preview.png)

The prototype follows the complete product loop:

1. create book metadata
2. capture pages
3. review cleanup controls
4. run local browser OCR or mocked OCR
5. correct rich text
6. save to a local library
7. read with a typography-focused mobile/tablet reader

## Run Locally

```bash
npm install
npm run dev
```

Open the local URL printed by Vite, usually `http://127.0.0.1:5173/`.

To verify a production build:

```bash
npm run build
```

## Main Screens

- **Library**: seeded with four realistic sample books, searchable across title, subtitle, author, tags, type, year, and description. Includes editorial grid and compact directory list views.
- **Reader**: dedicated book URLs, light/dark mode, continuous scroll, page mode, chapter picker, font sizing, justified text, progress, rich text, block quotes, footnotes, and shareable highlighted passages.
- **Import Book**: metadata, phone-friendly capture, page cleanup review, OCR progress, text correction, chapter editing, and save to library.
- **Source Reference**: imported books retain original scanned pages with page numbers, spread-side metadata, roles, notes, and preserved images for citation and verification.

## Typography

The app uses EB Garamond from Google Fonts as the primary reading and title face. Libre Franklin is paired with it for author names, all-caps metadata labels, page markers, footnote labels, and other compact archive annotations. The imports and font variables are defined in `src/index.css`.

## Data Model

The core type is `Book` in `src/types/book.ts`.

Each book includes:

- `id`, `title`, `subtitle`, `author`, `publicationYear`
- `bookType`, `tags`, `description`, `coverImage`
- `dateAdded`, `readingStatus`, `lastReadPosition`
- `sourcePages`, `preservedImages`, `ocrStatus`, `chapters`, `richTextContent`

`SourcePage` stores capture/review state such as image, page number, capture mode (`single` or `spread`), spread side (`left` or `right`), page role (`text`, `cover`, or `illustration`), image-preservation flag, notes, skipped flag, rotation, brightness, contrast, crop margins, and cleanup status. `BookImageAsset` stores preserved cover and illustration images that can be rendered inside the reader. `OcrPage` stores page-level recognized HTML, confidence, and status.

## Rich Text Representation

Corrected reading content is stored as sanitized-style HTML strings in `Chapter.contentHtml` and concatenated into `Book.richTextContent`.

This is practical for the prototype because it preserves:

- headings
- paragraphs
- bold and italic spans
- block quotes
- page markers via `<hr data-page="...">`
- footnotes/endnotes using regular HTML lists and anchors
- preserved cover/illustration figures using `<figure>`

Before production use, add a real sanitizer such as DOMPurify before persisting imported HTML.

Footnote formatting supports two patterns:

- **Page footnotes** use `<aside class="page-footnotes">` and are meant for notes printed at the bottom of a regular page.
- **Back-of-book notes** use normal `<ol class="endnotes">` targets and can live in a dedicated notes chapter. References link by matching `fnref-N` and `fn-N` IDs.

## Import Mode

The import wizard lives in `src/components/ImportWizard.tsx` and is split into:

- `MetadataStep`
- `CaptureStep`
- `PageReviewStep`
- `OCRProcessingStep`
- `TextReviewStep`
- `RichTextEditor`

The capture step attempts to use `navigator.mediaDevices.getUserMedia` with the environment camera. When camera preview is available, the Capture button snapshots the live video frame into a JPEG page image cropped to the visible page guide, so OCR does not receive the full camera frame. If camera access is unavailable, the button can add a placeholder page for testing the import flow, and file upload remains the OCR-ready fallback. Capture supports single-page and facing-page/spread mode. In spread mode, one uploaded or captured image becomes two ordered logical pages with left/right crop metadata, so future OCR or canvas processing can crop each side while preserving page order. Captured pages can be marked as text pages, cover images, or illustrations; cover and illustration pages can be preserved in the reader, and a preserved cover can also become the library thumbnail. The component keeps the camera boundary isolated so true image capture can be upgraded without changing the rest of the flow.

The cleanup step applies real OCR preparation settings. Rotation, brightness, contrast, and crop margins are saved on each `SourcePage`; the OCR adapter reads those values before preparing the page image. The crop overlay is intentionally manual for now because phone photos of curved pages and gutters still need human judgment before deskew/perspective correction is added.

## OCR

OCR lives in `src/services/ocrService.ts` and currently has two adapters:

- **Local OCR** uses Tesseract.js in the browser with the English language model. It runs client-side and does not require a backend.
- **Mock OCR** generates realistic page-level HTML for quickly testing the correction and reader flow.

The service returns `OcrPage[]` with:

- page order
- page-level HTML
- confidence values
- status indicators

The Tesseract worker, WASM core files, and English models are self-hosted in `public/ocr/` so the app does not depend on a CDN when the user taps **Run local OCR**. Before local OCR runs, each text `SourcePage` is prepared on a canvas. Facing-page uploads are cropped to the selected left or right side, cleanup rotation is applied, brightness/contrast settings are reflected, small phone captures are upscaled to a book-page OCR target, and the OCR copy is normalized to a high-contrast grayscale page image with a quiet white margin. The OCR screen includes a debug panel that previews the exact prepared image, can switch between accurate and fast English models, and can switch the image handoff between PNG and BMP. OCR result cards compare the source scan, prepared OCR input, and recognized text so bad captures are easier to diagnose. The original scanned image stays on `sourcePages` as the permanent reference for page numbers, citations, footnote zones, endnotes, and later verification.

Tesseract.js returns plain text, so this first real adapter converts line groups into paragraph HTML and preserves page markers with `<hr data-page="...">`. Bold, italic, footnote zones, and endnote links still belong in the correction/review step until a richer OCR or layout parser is added.

Future OCR adapters can keep the same shape and connect one of:

- OCRmyPDF for local document pipelines
- Google Vision or ABBYY for high-accuracy service OCR
- a private OCR service for batch import

The UI does not depend on which engine produced the text.

## Persistence

Books are stored locally in IndexedDB through `src/services/storage.ts`. Initial sample books are seeded once using a localStorage flag. No backend is required.

## URLs and Passage Sharing

Books use hash routes so GitHub Pages can serve direct links without backend routing. A book URL looks like `#/book/sample-way-of-attention`. Selecting text in the reader reveals a share control that can copy or use the native share sheet for a link like `#/book/{id}?chapter={chapterId}&quote={selectedText}`. Opening that link jumps to the book, switches to the target chapter, and highlights the quoted passage when it can be matched in the stored HTML.

## GitHub Pages

Local builds use `/` as the Vite base path. GitHub Pages builds set `GITHUB_PAGES=true`, which switches the base path to `/print-archive-reader/`.

This repo is published to Pages from the `gh-pages` branch. To refresh the static build:

```bash
GITHUB_PAGES=true npm run build
```

Then publish the contents of `dist/` to the `gh-pages` branch.

## Folder Structure

```text
src/
  components/      UI screens and reusable controls
  data/            sample books
  services/        IndexedDB persistence and OCR adapter
  types/           book/import TypeScript models
  utils/           library filtering and sorting
```

## Current boundaries

This is a working product prototype rather than a production digitization service. The most meaningful next steps would be:

- Add DOMPurify before saving edited HTML.
- Add a service worker and real app icons for full PWA install behavior.
- Add perspective correction and automatic deskew for phone captures.
- Improve OCR layout detection for columns, running headers, footnotes, page zones, and illustrations.
- Add language selection and batch quality settings for Tesseract.js or a private OCR adapter.
- Add export formats such as EPUB, HTML, Markdown, or PDF.

## License

MIT
