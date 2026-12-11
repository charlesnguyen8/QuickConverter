# Reviews

**Status: done.** Phase 1 storage and sync (42a8e05), phase 2 novel page (ad09e23), phase 3
library (7c5f9af), phase 4 Reviews page (bfa57f7), phase 5 docs (README, context.md).

A private note on a book once the owner has finished it or decided against it: stars, a verdict,
the chapter they stopped at, and free text. Single-user, not social. Synced through Drive.

## Decisions (owner)

- A review has a **star rating (1–5)**, a **written review**, a **verdict: Finished / Dropped**
  with the chapter you stopped at, and its **dates** (written, last edited).
- Write / edit / delete it on the **novel page**; see stars and verdict on **library cards**;
  **sort and filter the library** by it; a **Reviews page** lists all reviews.
- Writing a review does **nothing else** to the book (no tags, no hiding).
- **Private, synced** (Drive and backups).

## Data

- On the book record: `review: { rating, verdict, stoppedAt, text, createdAt, updatedAt }`.
  - `rating`: 1–5 or null; `verdict`: `'finished' | 'dropped' | null`; `text`: string.
  - `stoppedAt`: `{ chapterNumber, title }` or null, prefilled from the last-read chapter
    (`novel.lastRead`), editable.
  - A review needs at least a rating, a verdict or some text.
- Deleting leaves `review: { removed: true, updatedAt }`, so sync does not bring it back; the UI
  treats it as no review.
- StorageService: `saveReview(novelId, fields)` (keeps `createdAt`, sets `updatedAt`),
  `deleteReview(novelId)`, `getReviews()` (books with a live review, newest edit first).
- Sync: like `lastRead`, the review merges on its own — the copy with the newer
  `review.updatedAt` wins, whatever the rest of the book does. Backups carry it with the book.

## Novel page

A **Review** section under the Tags row:
- No review: a **Write a review** button.
- Editing: 5 tappable stars (tap the same star again to clear), Finished / Dropped toggle,
  "Stopped at chapter" (prefilled from last read), a text box, **Save**, **Cancel**, and
  **Delete** (asks first) on an existing review.
- Saved: stars, verdict chip with the chapter, the text, and "Written 3 Dec 2026 · edited
  9 Dec 2026", with **Edit**.

## Library

- Cards and list rows show the stars and a Finished / Dropped chip when a book has a review.
- A **Sort** menu: Recently added (today's order), Title, Rating (high → low, unrated last),
  Last reviewed. Remembered per device with the tag filter.
- A **Review** filter next to the tag bar: All / Reviewed / Not reviewed / Finished / Dropped.
  Works together with search, tags, Group by tag and Show hidden.

## Reviews page

`reviews.html` (a new view, linked from the library header as **Reviews**): every review,
newest edit first, each with cover, title, stars, verdict + chapter, dates and the text (long
text collapsed with "More"); tapping opens the book. Filter by Finished / Dropped and a search
over titles and review text. Hidden books are included, marked Hidden. Empty state explains
where to write one.

All controls fit 360px with touch targets ≥ 40px.

## Phases (test-first, one commit each)

1. Storage: `saveReview`, `deleteReview`, `getReviews`, backup round trip, review merge in sync.
2. Novel page Review section.
3. Library: stars on cards, Sort menu, Review filter.
4. Reviews page (new view in both builds).
5. Docs.
