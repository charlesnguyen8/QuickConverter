# Hide books

**Status: done.** Phase 1 storage and sync (8b6d382), phase 2 library (adf28e5), phase 3 novel
page and popup (a97ae25), phase 4 docs (README, context.md). Later change by the owner: hidden
books get a separate view instead of a toggle that mixed them into the library.

The owner can hide books to declutter the library. Hidden books stay downloaded, readable and
in sync; they just stay out of the way, in a view of their own.

## Decisions (owner)

- Purpose: **declutter**, no lock or PIN.
- Hide / Unhide from the **library ⋮ menu**, **bulk Select**, and the **novel page**.
- Hidden books are left out of the **popup book list**, **Group by tag**, and
  the **"N Novels Managed"** count.
- Hiding **syncs** through Google Drive.

## Data

- A book carries `hidden: true` (absent or false means shown). Changing it bumps the book's
  `updatedAt`, so Drive sync and backups carry it with the book record (newer book wins); no
  new store or Drive file.
- StorageService: `setNovelsHidden(novelIds, hidden)` changes many books in one transaction and
  returns how many changed.

## Library

- Hidden books are left out of the cards / list, search, the tag filter, Group by tag and the book
  count. The tag picker counts them, so deleting a tag says how many books really lose it.
- When any book is hidden, a **Hidden (N)** link appears in the library header. It opens the
  **Hidden view** (`#hidden`, like the Recycle Bin, so Back returns to the library): only hidden
  books, never mixed with the others, with the same search, sort, tags, group and Select. Its tag
  and review filters start empty and are not remembered.
- The ⋮ menu gets **Hide** (**Unhide** in the Hidden view); Select mode's bar likewise.
- If every book is hidden, the library says "All your books are hidden" with a link to the
  Hidden view, instead of the empty-library message. An empty Hidden view says "No hidden books".

## Novel page

A **Hide** / **Unhide** button with the Tags row; a hidden book shows a small "Hidden from the
library" note. Opening a hidden book by link still works.

## Popup

The popup's book list and its count leave hidden books out. A hidden book's own page on a site
still shows it as managed (no "Add" offer).

All controls fit 360px with touch targets ≥ 40px.

## Phases (test-first, one commit each)

1. Storage: `hidden` flag, `setNovelsHidden`, backup round trip, Drive sync carries it.
2. Library: filtering, Hidden view, ⋮ Hide/Unhide, bulk Hide/Unhide, counts.
3. Novel page Hide/Unhide + popup list.
4. Docs.
