# Hide books

**Status: done.** Phase 1 storage and sync (8b6d382), phase 2 library (adf28e5), phase 3 novel
page and popup (a97ae25), phase 4 docs (README, context.md).

The owner can hide books to declutter the library. Hidden books stay downloaded, readable and
in sync; they just stay out of the way until "Show hidden" is turned on.

## Decisions (owner)

- Purpose: **declutter**, no lock or PIN.
- Hide / Unhide from the **library ⋮ menu**, **bulk Select**, and the **novel page**.
- Hidden books are left out of the **popup book list**, the **tag counts and Group by tag**, and
  the **"N Novels Managed"** count.
- Hiding **syncs** through Google Drive.

## Data

- A book carries `hidden: true` (absent or false means shown). Changing it bumps the book's
  `updatedAt`, so Drive sync and backups carry it with the book record (newer book wins); no
  new store or Drive file.
- StorageService: `setNovelsHidden(novelIds, hidden)` changes many books in one transaction and
  returns how many changed.

## Library

- Hidden books are left out of the cards / list, search, the tag filter, Group by tag, tag usage
  counts and the book count.
- When any book is hidden, a **Show hidden (N)** toggle appears next to Select / Group. Turned on,
  hidden books show among the others, dimmed, with a **Hidden** badge. It is not remembered: the
  library opens with hidden books out of the way.
- The ⋮ menu gets **Hide** (or **Unhide** on a hidden book).
- Select mode's bar gets **Hide** and **Unhide** (Unhide only while hidden books are shown).
- If every book is hidden, the library says "All your books are hidden" with Show hidden,
  instead of the empty-library message.

## Novel page

A **Hide** / **Unhide** button with the Tags row; a hidden book shows a small "Hidden from the
library" note. Opening a hidden book by link still works.

## Popup

The popup's book list and its count leave hidden books out. A hidden book's own page on a site
still shows it as managed (no "Add" offer).

All controls fit 360px with touch targets ≥ 40px.

## Phases (test-first, one commit each)

1. Storage: `hidden` flag, `setNovelsHidden`, backup round trip, Drive sync carries it.
2. Library: filtering, Show hidden toggle, badge, ⋮ Hide/Unhide, bulk Hide/Unhide, counts.
3. Novel page Hide/Unhide + popup list.
4. Docs.
