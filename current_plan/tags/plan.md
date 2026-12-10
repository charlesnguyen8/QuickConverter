# Novel tags

**Status: done.** Phase 1 storage (6ec48dd), phase 2 Drive sync (02f8127), phase 3 tag picker,
novel page and library ⋮ menu (474af04), phase 4 library chips, search, filter, group and bulk
Select (efe7e8e), phase 5 docs (README, context.md).

Bulk tagging uses the same tag picker: a tag every chosen book has is ticked, one only some
have shows as mixed (–); tapping removes it from all when all have it, otherwise adds it to all.

The owner creates their own tags (e.g. "Cultivation", "Completed", "Dropped"), each with a
color, and puts them on books. The library can filter, group and search by tag.

## Decisions (owner)

- Library: **filter by tag**, **show tags on books**, **group by tag**, **search tag names**.
- Tag books from the **novel page**, the **library ⋮ menu**, and **in bulk** in the library.
- Filtering by several tags shows books that have **all** of them.
- Each tag has a **color the owner picks** from a small palette, changeable later.

## Data

- Tag definitions: `{ id, name, color, createdAt, updatedAt }`, kept in their own IndexedDB
  store (`tags`), reached only through StorageService (`getTags`, `createTag`, `renameTag`,
  `recolorTag`, `deleteTag`).
- A book carries `tags: [tagId]` on its record, so backups and Drive sync carry it with the book.
- Names are unique ignoring case and surrounding spaces; creating an existing name reuses it.
- Deleting a tag removes it from every book and leaves a deletion marker, so sync removes it on
  other devices too (same approach as common lists).
- Drive sync: tag definitions travel inside the index file (`tags`), deletion markers in
  `deleted.tags`; merges go tag by tag, the newer `updatedAt` wins, deletion markers win over
  older edits.
- A tag's id comes from its name, so the same tag made on two devices before a sync becomes
  one tag (a name whose id is taken by a renamed tag gets a random id).

## Library

- A **search box** matching book titles and tag names.
- A **tag bar** of chips above the books. Tapping chips narrows to books with all chosen tags;
  "Clear" resets. The choice is remembered per device.
- **Group by tag** toggle next to Cards / List: one section per tag in tag order, then
  "No tags". A book with two tags shows in both sections.
- Cards and list rows show their tags as small colored chips.
- **Select** mode in the library: tick books, then **Add tag** / **Remove tag** for all of them.
- The ⋮ menu gets **Edit tags**, opening the tag picker for that book.

## Tag picker (shared)

One dialog used by the novel page, the ⋮ menu and bulk tagging: the list of tags with ticks,
a field to create a new tag (name + color), and per-tag rename / recolor / delete (delete asks
first and says how many books have it).

## Novel page

A **Tags** row under the header showing the book's chips and an **Edit tags** button.

All controls fit 360px with touch targets ≥ 40px.

## Phases (test-first, one commit each)

1. Storage: tags store, tag CRUD, book tags, delete cleanup; backup / restore round trip.
2. Drive sync of tags and deletion markers.
3. Tag picker dialog + novel page Tags row + library ⋮ Edit tags.
4. Library: chips on books, search box, tag filter, group by tag, bulk Select.
5. Docs.
