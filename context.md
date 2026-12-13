# QuickConverter: Project Context & Architecture Guidelines

> **Living Documentation**: This document defines the high-level architecture of QuickConverter and establishes the development rules required to keep future ports to **Android** (via Capacitor) and **Windows Desktop** (via Electron/Tauri) fast, modular, and painless.

---

## 1. Project Overview

QuickConverter is an offline-first web novel reader, downloader, and AI translator. It enables users to catalog novel chapters from online providers, queue them for sequential background downloading, translate them in real-time via LLM APIs (Official DeepSeek or Local Web Bridges / Custom OpenAI-compatible endpoints) with live streaming progress, and read them with custom typography.

### Current Implementation Stack
- **Interface**: React 19 + Vite for the view layer (built to `dist/`; load unpacked from there), with the classic global-script services as the data layer. Tailwind CSS (compiled via CLI).
- **View apps**: Popup (`PopupApp`), Settings (`SettingsView`), Reader (`ReaderApp`), Novel (`NovelApp`), Library (`LibraryView`) and Reviews (`ReviewsPage`) are React; each HTML file is a shell mounting one `src/components/react/<view>/<view>-entry.jsx` into `#<view>-root`.
- **Persistent Storage**: W3C **IndexedDB** (`src/services/storage.js`, database v4): `novels` (books, plus each book's name lists as `<kind>::<novelId>` records), `chapters`, `syncState` (per-book chapter summaries for sync, with each chapter's size so the library never reads chapter text to show stats) and `commonLists`, `tags`.
- **Reviews**: `novel.review = { rating (1-5|null), verdict ('finished'|'dropped'|null), stoppedAt ({ chapterNumber, title }|null), text, createdAt, updatedAt }`; deleting leaves `{ removed: true, updatedAt }`. Reach it through StorageService (`saveReview`, `deleteReview`, `getReviews`); `saveReview` does not bump the book's `updatedAt`. Sync merges the review on its own `updatedAt` (`mergeSyncedNovel`, like `lastRead`), so it survives book changes made on another device; it travels in the book piece. UI: `shared/Review.jsx` (stars, verdict chip, dates, `liveReview`), `novel/NovelReview.jsx` (the novel page section), `LibraryFilters.jsx` (`sortLibraryRows`, review filter, saved in localStorage `quickconverter_library_sort`), and the Reviews page `reviews/ReviewsPage.jsx` (`views/reviews.html`, in both builds).
- **Hidden books**: a book with `hidden: true` stays in storage and sync but is left out of the library list, search, tag filter, groups, book count and the popup list; the Hidden view (`library.html#hidden`, same component as the library) lists only hidden books, with its own unsaved tag and review filter. `StorageService.setNovelsHidden(ids, hidden)` changes many books in one transaction (via `_changeNovels`) and bumps `updatedAt`, so the flag rides on the book record through backups and Drive sync. UI: `LibraryFilters.jsx` (`libraryPage`, `filterLibraryRows` with `hiddenOnly`, `visibleCount`, `HiddenLink`, `HiddenViewHeader`, `AllHiddenNotice`, bulk Hide/Unhide in `LibrarySelectBar`), the ⋮ menu in `LibraryView.jsx`, and `novel/NovelHideButton.jsx`.
- **Tags**: tag definitions `{ id, name, color, createdAt, updatedAt }` live in the `tags` store (colors from `StorageService.TAG_COLORS`); a book carries `tags: [tagId]`. Reach them only through StorageService (`getTags`, `createTag`, `renameTag`, `recolorTag`, `deleteTag`, `setNovelTags`, `addTagToNovels`, `removeTagFromNovels`). Names are unique ignoring case; a tag's id comes from its name (`tagIdFor`), so the same tag made on two devices merges into one. Deleting leaves a `deleted.tags` marker. UI: `src/components/react/shared/Tags.jsx` (chips, `TagPicker` with a mixed state for bulk, `NovelTagsDialog`, the novel page `NovelTagsRow`, `useTags`) and `src/components/react/library/LibraryFilters.jsx` (search over titles and tag names, all-of tag filter and Group by tag saved in localStorage `quickconverter_library_filter`, Select bar, `BulkTagsDialog`).
- **Name lists & common lists**: each book has three lists (`namelist`, `locked`, `soft`), edited in `src/components/react/novel/NameListDrawer.jsx`. Entries on any tab can be selected (`SelectEntryButton`, `SelectionBar`) and sent to the translation-prompt panel or to a common list. Common lists are named, hand-edited lists shared by every book; each entry keeps its type. The drawer's Common tab (`CommonListsPanel.jsx`) edits them and applies one to the current book: `StorageService.applyCommonList` copies each entry into the book's tab of that type once (no link afterwards). Clashes (same Chinese, different translation or type) are asked one by one with `ClashDialog` / `walkClashes` (`CommonListDialogs.jsx`), both when adding to a common list and when applying one.
- **Source switches**: a book can take its chapters from a chapter onward from another copy of the same book on the same provider (`novel.sourceSwitches: [{ id, fromChapter, url, slug, startSlug, startTitle }]`). `syncNovelChapters` builds the list with `mergeSourceSwitches`: entries below each switch from the book's own source, then the switch's list from `startSlug` on, renumbered and tagged `source` / `sourceSlug`. A source that fails to load keeps the entries it gave last time. Downloads open `item.url` and expect `item.sourceSlug || novel.slug`; saved chapters record `source`, so the UI can mark ones saved from the old source. UI: `src/components/react/novel/SourceSwitch.jsx` (Switch source dialog with a paged pick list, the switch list, row badges).
- **Google Drive sync** (`src/services/cloud-sync.js`): Drive holds `quickconverter-index.json` plus small pieces: `qc-book-<id>`, `qc-names-<id>-<kind>`, `qc-chapters-<id>-<n>` and `qc-common-<id>` (one per common list); tag definitions travel inside the index (`tags`). A sync moves only pieces whose fingerprint differs. Name lists and common lists merge entry by entry, and deletions leave markers (`deleted.names`, `deleted.common`, `deleted.tags`) so they are not brought back.
- **Queue & Background**: `DownloadQueueService` (`src/services/download-queue.js`) holds one or more queues (lanes, one per novel). Each lane downloads one chapter at a time with its own pause/resume, cooldown, retry backoff and skipped list; lanes run in parallel, and lanes on the same site take turns fetching (`siteTurn`, held only around `fetchChapterSource`). `enqueue`/`enqueueBatch` take `{ lane: 'auto' | 'new' | laneId }`; controls take an optional `laneId`. When a download starts while another novel's lane is busy, `ChooseQueueDialog` (`src/components/react/shared/`) asks: add to that queue or start a new one. State is saved as `lanes` (an old single-queue save loads as `main`); each lane has its own alarm `QUEUE_COOLDOWN_ALARM:<laneId>`.
- **One Download for every site**: `StorageService.downloadChapter` gets a chapter's source and translates and saves it (`_saveChapterFromSource`). Sites with `fetchMode: 'page'` (nkwwlkj, sangtacviet) are read through `Platform.pageSource`: in the app the SiteBrowser (`src/services/site-save.js`), in the extension a background tab the worker opens (`src/services/tab-page-source.js`); both share the page rules in `src/services/page-session.js`. Image chapters are read with `Platform.ocr` (app: the in-page engine; extension: an offscreen document, `src/services/offscreen-ocr.js`). When a page needs the user, the queue shows "Waiting for you" with Show page. Reading a chapter of a library book on the site still saves it (`SAVE_CHAPTER` / the OCR panel).
- **Dock UI**: Reusable solid, opaque floating dock React component (`src/components/react/shared/QueueDock.jsx`) with expanded/collapsed modes, mounted via `src/components/react/shared/queue-dock-entry.jsx`. With several lanes it shows one card per lane (own Pause/Resume and Clear) and the pill reads "2 queues · 5 chapters"; the app's background notification sums up the working lanes.
- **AI Translation Coordinator**: `src/services/ai-service.js` routing between `src/services/deepseek.js` (Official Cloud API) and `src/services/custom-api.js` (Local Web Bridge / Custom OpenAI-compatible endpoints) with SSE streaming delta accumulation and DeepThink reasoning extraction/discarding.
- **Shared View Modules**: `src/components/react/shared/AiConfigPanel.jsx` is the single DeepSeek / AI-provider configuration panel (provider, API key, model, prompt, cooldown, balance) used by the novel, popup and reader views — each view wraps it and passes `variant`/`ids`/`hooks`, and reads it back via an imperative ref (`getDownloadOptions`, `refreshBalance`). The Settings view has its own React DeepSeek controller (`src/components/react/settings/SettingsDeepSeekTab.jsx`). `src/components/react/shared/AddBookButton.jsx` is the reusable "Add Book by Link" button + modal used by the library and popup.
- **Testing**: `npm test` runs 27 suites via `tests/run_all.js` — twenty-six zero-dependency Node suites (unit + static/contract) plus `tests/components.test.js`, which renders the React components with `react-dom/server` (`renderToString`); JSX is compiled by the `esbuild` devDependency via `tests/helpers/render.js`. Effects don't run server-side, so component tests cover prop → markup only.
- **Testing rules (owner)**: test-first for behavior and bug fixes; never edit an assertion just because the code disagrees (only when the expectation was wrong about behavior, or a file/format proxy moved); never weaken/delete assertions to go green; prefer behavior-level render assertions over static source greps; report every test change and why in the commit. See `AGENTS.md`.

---

## 2. Directory Structure

```text
QuickConverter/
├── src/                 # Shared application source (Vite root), used by both builds
│   ├── components/      # React view components: shared/ + <view>/ folders
│   ├── dev/             # QueueDock dev harness (npm run dev)
│   ├── dict/            # QT dictionaries, Lạc Việt, Jieba data
│   ├── fonts/           # 11 offline web font binaries (Merriweather, Inter, etc.)
│   ├── icons/           # Extension icons (16, 48, 128px) and the default cover
│   ├── ocr/             # OCR models (PaddleOCR) for image chapters
│   ├── providers/       # Web scraping catalog & content extractors (wetriedtls.js, nkwwlkj.js, sangtacviet.js)
│   ├── services/        # Core business logic (Storage, AI, Queue, Custom API, Cloud Sync);
│   │                    #   platform.js is the only place that touches chrome.*
│   ├── styles/          # input.css and tailwind.css build output
│   └── views/           # Page shells (library, novel, reader, reviews, settings; extension-only: popup,
│                        #   ocr-panel, ocr-offscreen, open-to-save hand-off)
├── extension/           # Chrome-only files, copied into dist/ by build:ext
│   ├── manifest.json    # MV3 manifest (paths match dist/)
│   ├── scripts/         # background service worker, content script, download-tab hand-off
│   └── rules/           # declarativeNetRequest rules (sangtacviet Referer)
├── tests/               # Automated unit & integration tests
├── dist/                # Built extension (npm run build:ext; load unpacked from here)
├── dist-app/            # Built app for Capacitor/Android (npm run build:app)
├── build-targets.mjs    # What each build contains (pages, copied folders)
├── vite.config.mjs      # root: src → dist/ (extension) or dist-app/ (--mode app)
├── tailwind.config.js
├── API_DOC.md           # Backend AI API documentation
└── context.md           # This document: architectural context & port rules
```

---

## 3. Development Rules for an Easy Android / Desktop Port

To ensure that 95%+ of the codebase can be wrapped directly into an Android app (via Capacitor) or Desktop app without a rewrite, all new features and modifications **must adhere to these rules**:

### Rule 1: Strict Platform API Isolation (No Direct `chrome.*` in Views or Components)
- **Never call `chrome.storage`, `chrome.runtime`, or `chrome.tabs` directly inside `src/views/` or `src/components/`.**
- All storage operations must go through `StorageService` (`src/services/storage.js`).
- Services reach extension APIs only through `src/services/platform.js` (`Platform.storage.area`,
  `messaging`, `alarms`, `identity`, `runtime`), which checks for Chrome per call and returns
  `null`/a no-op elsewhere so each service keeps its web fallback. `tests/platform.test.js` fails if a
  service, component or provider calls `chrome.*` directly.
- If extension-specific APIs must be used (such as opening options pages or background message dispatching), always provide a fallback check:
  ```javascript
  // Good: Platform-safe navigation
  if (typeof chrome !== 'undefined' && chrome.runtime?.getURL) {
    window.location.href = chrome.runtime.getURL('views/settings.html');
  } else {
    window.location.href = 'settings.html';
  }
  ```

### Rule 2: Web Standards Only for Core Logic
- **Database**: Rely exclusively on standard W3C `window.indexedDB`. Both Android WebView and Desktop WebView2 natively support IndexedDB.
- **Networking**: Use standard `fetch`, `EventSource`, or standard `ReadableStream` readers.
- **Encoding/Hashing**: Use standard `TextDecoder`, `TextEncoder`, and `crypto.subtle`.
- **No Node-only packages**: Do not introduce dependencies that require Node `fs`, `net`, `child_process`, or native C++ add-ons into frontend files.

### Rule 3: Mobile-First Responsive UI & Touch Ergonomics
- **Screen Widths**: All layouts must be tested and responsive down to mobile viewports ($360\text{px} - 420\text{px}$).
- **Touch Targets**: All interactive elements (buttons, toggles, icons, chapter rows) must have a minimum clickable area of at least $40\text{px} \times 40\text{px}$ or generous tap padding.
- **No Mouse-Only Hover Traps**:
  - Never hide critical actions (like Delete, Download, Cancel) exclusively behind CSS `:hover` without a tap/touch alternative.
  - In mobile touch environments, `:hover` states do not trigger until after a tap. Use visible touch buttons or secondary toggle states.
- **Safe Areas**: Use Tailwind safe-padding utilities where necessary for mobile status bars and navigation notches (`env(safe-area-inset-bottom)`).

### Rule 4: Decouple Queue Execution from Extension Service Workers
- Currently, `src/scripts/background.js` executes queue tasks because Chrome MV3 extension tabs unload when navigated.
- In a native Android app (via Capacitor) or Desktop app (Electron/Tauri), the app is a single persistent web context.
- **Rule**: Keep `DownloadQueueService` capable of running either:
  1. In a UI thread / Web Worker directly (when running as an App or standalone tab).
  2. Delegating to `chrome.runtime.sendMessage` (only when running inside a Chrome extension popup/tab).
- In the extension the worker owns every lane and answers `QUEUE_*` messages through `DownloadQueueService.handleWorkerMessage` (messages carry `laneId` / `lane`); pages mirror the worker's lanes.

### Rule 5: Portable File and Image Assets
- Font binaries, icons, and stylesheets must always be referenced using **relative paths** (e.g. `../fonts/Merriweather-Regular.woff2` or `src/styles/tailwind.css`), rather than hardcoded `chrome-extension://...` URLs.
- This allows Android WebViews and local desktop web servers to resolve assets instantly without network requests.

### Rule 6: Offline-First Reliability
- Every reading feature must assume zero internet connectivity once a chapter is downloaded.
- Network calls must have timeouts and clear offline error messages.
- Request persistent storage on mobile startup:
  ```javascript
  if (navigator.storage && navigator.storage.persist) {
    navigator.storage.persist();
  }
  ```

---

## 4. Planned Migration Path (Capacitor for Android)

When feature implementation is complete in the web extension:
1. **Initialize Capacitor**:
   ```bash
   npm install @capacitor/core @capacitor/cli @capacitor/android
   npx cap init QuickConverter com.quickconverter.app --web-dir views
   ```
2. **Add Android Platform**:
   ```bash
   npx cap add android
   ```
3. **CORS & Direct Fetching**:
   - In the Android app, install `@capacitor/http` or configure Android WebView `network_security_config.xml` to allow direct scraping and local bridge connections (`http://127.0.0.1:8000`) without CORS barriers.
4. **Build & Run**:
   ```bash
   npx cap copy android
   npx cap open android
   ```

---

## 5. Summary Checklist for Every New Feature

Before committing any new feature, verify:
- [ ] Does it run completely offline with already-downloaded chapters?
- [ ] Does the UI render cleanly on a 360px mobile width?
- [ ] Are all buttons easily tappable with a thumb?
- [ ] Does it run without throwing errors if `chrome.runtime` is missing?
- [ ] Do all automated tests pass (`npm test`)?
