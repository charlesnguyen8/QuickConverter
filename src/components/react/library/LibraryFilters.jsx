import React, { useState } from 'react';
import { TAG_STYLES, TagPicker, useTags } from '../shared/Tags.jsx';
import { liveReview } from '../shared/Review.jsx';

const FILTER_KEY = 'quickconverter_library_filter';
const SORT_KEY = 'quickconverter_library_sort';
const SORTS = ['added', 'title', 'rating', 'reviewed'];
const REVIEW_FILTERS = ['all', 'reviewed', 'unreviewed', 'finished', 'dropped'];

export function fold(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

function tagsOf(novel) {
  return Array.isArray(novel && novel.tags) ? novel.tags : [];
}

export function visibleCount(rows) {
  return (rows || []).filter(({ novel }) => !novel.hidden).length;
}

export function libraryPage(hash) {
  if (hash === '#recycle-bin') return 'bin';
  if (hash === '#hidden') return 'hidden';
  return '';
}

export function tagUsage(rows) {
  const counts = {};
  (rows || []).forEach(({ novel }) => {
    tagsOf(novel).forEach((id) => { counts[id] = (counts[id] || 0) + 1; });
  });
  return counts;
}

function matchesReview(novel, review) {
  const live = liveReview(novel);
  if (review === 'reviewed') return !!live;
  if (review === 'unreviewed') return !live;
  if (review === 'finished' || review === 'dropped') return !!live && live.verdict === review;
  return true;
}

export function sortLibraryRows(rows, sort) {
  const list = (rows || []).map((row, index) => ({ row, index }));
  const keep = (a, b) => a.index - b.index;
  const ratingOf = ({ row }) => { const live = liveReview(row.novel); return live && live.rating ? live.rating : 0; };
  const reviewedOf = ({ row }) => { const live = liveReview(row.novel); return live ? Number(live.updatedAt) || 0 : -1; };
  if (sort === 'title') {
    list.sort((a, b) => fold(a.row.novel.title).localeCompare(fold(b.row.novel.title)) || keep(a, b));
  } else if (sort === 'rating') {
    list.sort((a, b) => (ratingOf(b) - ratingOf(a)) || keep(a, b));
  } else if (sort === 'reviewed') {
    list.sort((a, b) => (reviewedOf(b) - reviewedOf(a)) || keep(a, b));
  }
  return list.map(({ row }) => row);
}

export function filterLibraryRows(rows, { query = '', tagIds = [], tags = [], hiddenOnly = false, review = 'all' } = {}) {
  const known = new Map((tags || []).map((t) => [t.id, t]));
  const wanted = (tagIds || []).filter((id) => known.has(id));
  const q = fold(query);
  return (rows || []).filter(({ novel }) => {
    if (!!novel.hidden !== hiddenOnly) return false;
    if (!matchesReview(novel, review)) return false;
    const own = tagsOf(novel);
    if (!wanted.every((id) => own.indexOf(id) !== -1)) return false;
    if (!q) return true;
    if (fold(novel.title).includes(q)) return true;
    return own.some((id) => known.has(id) && fold(known.get(id).name).includes(q));
  });
}

export function groupLibraryRows(rows, tags) {
  const groups = (tags || []).map((tag) => ({
    id: tag.id,
    tag,
    rows: (rows || []).filter(({ novel }) => tagsOf(novel).indexOf(tag.id) !== -1)
  }));
  const known = new Set((tags || []).map((t) => t.id));
  groups.push({
    id: 'untagged',
    tag: null,
    rows: (rows || []).filter(({ novel }) => !tagsOf(novel).some((id) => known.has(id)))
  });
  return groups.filter((g) => g.rows.length > 0);
}

function defaultStore() {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch (e) {
    return null;
  }
}

export function readLibraryFilter(store = defaultStore()) {
  const empty = { tagIds: [], grouped: false };
  try {
    const raw = store ? store.getItem(FILTER_KEY) : null;
    if (!raw) return empty;
    const saved = JSON.parse(raw);
    return {
      tagIds: Array.isArray(saved.tagIds) ? saved.tagIds.filter((id) => typeof id === 'string') : [],
      grouped: saved.grouped === true
    };
  } catch (e) {
    return empty;
  }
}

export function saveLibraryFilter(filter, store = defaultStore()) {
  try {
    if (store) store.setItem(FILTER_KEY, JSON.stringify({ tagIds: filter.tagIds || [], grouped: !!filter.grouped }));
  } catch (e) {}
}

export function readLibrarySort(store = defaultStore()) {
  const empty = { sort: 'added', review: 'all' };
  try {
    const raw = store ? store.getItem(SORT_KEY) : null;
    if (!raw) return empty;
    const saved = JSON.parse(raw);
    return {
      sort: SORTS.includes(saved.sort) ? saved.sort : 'added',
      review: REVIEW_FILTERS.includes(saved.review) ? saved.review : 'all'
    };
  } catch (e) {
    return empty;
  }
}

export function saveLibrarySort(value, store = defaultStore()) {
  try {
    if (store) store.setItem(SORT_KEY, JSON.stringify({ sort: value.sort, review: value.review }));
  } catch (e) {}
}

const selectClass = 'min-h-10 px-2 rounded-xl bg-slate-800 border border-slate-700/80 text-xs font-semibold text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500/40 cursor-pointer';

export function LibrarySortMenu({ value, onChange }) {
  return (
    <select id="library-sort" aria-label="Sort books" value={value} onChange={(e) => onChange(e.target.value)} className={selectClass}>
      <option value="added">Recently added</option>
      <option value="title">Title</option>
      <option value="rating">Rating</option>
      <option value="reviewed">Last reviewed</option>
    </select>
  );
}

export function ReviewFilterMenu({ value, onChange }) {
  return (
    <select id="library-review-filter" aria-label="Filter by review" value={value} onChange={(e) => onChange(e.target.value)} className={selectClass}>
      <option value="all">All books</option>
      <option value="reviewed">Reviewed</option>
      <option value="unreviewed">Not reviewed</option>
      <option value="finished">Finished</option>
      <option value="dropped">Dropped</option>
    </select>
  );
}

export function bulkTagState(novels) {
  const list = novels || [];
  const counts = new Map();
  list.forEach((novel) => tagsOf(novel).forEach((id) => counts.set(id, (counts.get(id) || 0) + 1)));
  const all = [];
  const some = [];
  counts.forEach((n, id) => (n === list.length && list.length > 0 ? all : some).push(id));
  return { all, some };
}

export async function applyBulkTag(storage, tag, novels) {
  const list = novels || [];
  const ids = list.map((n) => n.id);
  const everyone = list.length > 0 && list.every((n) => tagsOf(n).indexOf(tag.id) !== -1);
  if (everyone) {
    await storage.removeTagFromNovels(tag.id, ids);
    return 'removed';
  }
  await storage.addTagToNovels(tag.id, ids);
  return 'added';
}

export function LibrarySearchBox({ value, onChange }) {
  return (
    <input
      id="library-search"
      type="search"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder="Search titles and tags"
      aria-label="Search titles and tags"
      className="basis-full sm:basis-0 sm:flex-1 min-w-0 min-h-10 px-3 rounded-xl bg-slate-800 border border-slate-700/80 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
    />
  );
}

export function TagFilterBar({ tags, selected, onToggle, onClear }) {
  if (!tags || tags.length === 0) return null;
  const chosen = new Set(selected || []);
  return (
    <div id="library-tag-filter" role="group" aria-label="Filter by tag" className="flex flex-wrap items-center gap-1.5">
      {tags.map((tag) => {
        const on = chosen.has(tag.id);
        const style = TAG_STYLES[tag.color] || TAG_STYLES.slate;
        return (
          <button
            key={tag.id}
            type="button"
            id={`library-filter-${tag.id}`}
            aria-pressed={on}
            onClick={() => onToggle(tag)}
            className={`inline-flex items-center gap-1 min-h-10 max-w-full px-3 rounded-full border text-xs font-semibold transition cursor-pointer ${on ? `${style.chip} ring-2 ring-white/70` : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'}`}
          >
            <span className={`w-2.5 h-2.5 flex-shrink-0 rounded-full ${style.swatch}`} aria-hidden="true" />
            <span className="truncate">{tag.name}</span>
          </button>
        );
      })}
      {chosen.size > 0 ? (
        <button
          type="button"
          id="library-filter-clear"
          onClick={onClear}
          className="min-h-10 px-3 rounded-full text-xs font-semibold text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
        >
          Clear
        </button>
      ) : null}
    </div>
  );
}

export function LibraryGroupToggle({ grouped, onChange }) {
  return (
    <button
      type="button"
      id="library-group-tags"
      aria-pressed={grouped}
      title="Group books by tag"
      onClick={() => onChange(!grouped)}
      className={`inline-flex items-center gap-1.5 min-h-10 px-3 rounded-xl border text-xs font-semibold transition cursor-pointer ${grouped ? 'bg-indigo-600 border-indigo-500 text-white' : 'bg-slate-800 border-slate-700/80 text-slate-300 hover:text-white hover:bg-slate-700'}`}
    >
      <span aria-hidden="true">🏷</span>
      <span>Group</span>
    </button>
  );
}

export function LibrarySelectToggle({ onClick }) {
  return (
    <button
      type="button"
      id="library-select"
      onClick={onClick}
      className="inline-flex items-center gap-1.5 min-h-10 px-3 rounded-xl border bg-slate-800 border-slate-700/80 text-xs font-semibold text-slate-300 hover:text-white hover:bg-slate-700 transition cursor-pointer"
    >
      Select
    </button>
  );
}

export function HiddenLink({ count }) {
  if (!count) return null;
  return (
    <a
      id="library-hidden-btn"
      href="#hidden"
      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-800 hover:bg-slate-700 border border-slate-700/80 text-slate-300 hover:text-white transition shadow-sm cursor-pointer"
      title="Open your hidden books"
    >
      <span>Hidden</span>
      <span className="px-1.5 rounded-full bg-slate-700 text-[10px] font-mono">{count}</span>
    </a>
  );
}

export function HiddenViewHeader({ count, onBack }) {
  return (
    <div id="library-hidden-view" className="flex items-center gap-2 flex-wrap">
      <button
        type="button"
        id="hidden-back-btn"
        onClick={onBack}
        className="min-h-10 px-3 rounded-lg text-xs font-semibold text-slate-300 bg-slate-800 border border-slate-700 hover:bg-slate-700 transition cursor-pointer"
      >
        ← Library
      </button>
      <h2 className="text-lg font-bold text-slate-100">Hidden books</h2>
      <span className="ml-auto text-xs text-slate-400">{count === 1 ? '1 book' : `${count} books`}</span>
    </div>
  );
}

export function HiddenEmptyNotice() {
  return (
    <div id="library-hidden-empty" className="flex flex-col items-center gap-2 py-16 text-center">
      <span className="text-sm font-semibold text-slate-200">No hidden books</span>
      <span className="text-xs text-slate-400">Hide a book from its ⋮ menu in the library.</span>
    </div>
  );
}

export function AllHiddenNotice({ count }) {
  return (
    <div id="library-all-hidden" className="flex flex-col items-center gap-3 py-16 text-center">
      <span className="text-sm font-semibold text-slate-200">All your books are hidden</span>
      <span className="text-xs text-slate-400">{count === 1 ? '1 book is' : `${count} books are`} hidden from the library.</span>
      <a id="library-all-hidden-show" href="#hidden" className="inline-flex items-center min-h-10 px-4 rounded-lg text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 transition cursor-pointer">
        See hidden books
      </a>
    </div>
  );
}

export function LibrarySelectBar({ count, total, allSelected, onSelectAll, onTags, onHide, onUnhide, onCancel }) {
  const everything = allSelected !== undefined ? allSelected : total > 0 && count >= total;
  return (
    <div id="library-select-bar" className="sticky bottom-0 z-20 flex flex-wrap items-center gap-2 p-2 rounded-xl bg-slate-900/95 backdrop-blur border border-indigo-500/40 shadow-2xl">
      <span className="text-xs font-semibold text-slate-200 px-1">{count} selected</span>
      <div className="flex flex-wrap gap-2 ml-auto">
        <button type="button" id="library-select-all" onClick={onSelectAll} className="min-h-10 px-3 rounded-lg text-xs font-semibold text-slate-300 bg-slate-800 border border-slate-700 hover:bg-slate-700 transition cursor-pointer">
          {everything ? 'Unselect all' : 'Select all'}
        </button>
        <button type="button" id="library-bulk-tags" onClick={onTags} disabled={count === 0} className="min-h-10 px-3 rounded-lg text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 transition cursor-pointer">
          🏷 Tags
        </button>
        {onHide ? (
          <button type="button" id="library-bulk-hide" onClick={onHide} disabled={count === 0} className="min-h-10 px-3 rounded-lg text-xs font-semibold text-slate-200 bg-slate-800 border border-slate-700 hover:bg-slate-700 disabled:opacity-40 transition cursor-pointer">
            Hide
          </button>
        ) : null}
        {onUnhide ? (
          <button type="button" id="library-bulk-unhide" onClick={onUnhide} disabled={count === 0} className="min-h-10 px-3 rounded-lg text-xs font-semibold text-slate-200 bg-slate-800 border border-slate-700 hover:bg-slate-700 disabled:opacity-40 transition cursor-pointer">
            Unhide
          </button>
        ) : null}
        <button type="button" id="library-select-cancel" onClick={onCancel} className="min-h-10 px-3 rounded-lg text-xs font-semibold text-slate-300 hover:bg-slate-800 transition cursor-pointer">
          Cancel
        </button>
      </div>
    </div>
  );
}

export function GroupHeading({ tag, count }) {
  return (
    <h2 className="flex items-center gap-2 text-sm font-bold text-slate-200">
      {tag ? <span className={`w-3 h-3 rounded-full ${(TAG_STYLES[tag.color] || TAG_STYLES.slate).swatch}`} aria-hidden="true" /> : null}
      <span className="truncate">{tag ? tag.name : 'No tags'}</span>
      <span className="text-xs font-semibold text-slate-500">{count}</span>
    </h2>
  );
}

function withTag(novels, tagId, on) {
  return novels.map((n) => {
    const own = tagsOf(n).filter((id) => id !== tagId);
    return { ...n, tags: on ? [...own, tagId] : own };
  });
}

export function BulkTagsDialog({ novels, usage, onChanged, onClose }) {
  const [tags, reloadTags] = useTags();
  const [chosen, setChosen] = useState(novels || []);
  const [error, setError] = useState('');
  const storage = typeof window !== 'undefined' ? window.StorageService : null;
  const { all, some } = bulkTagState(chosen);
  const changed = () => { if (onChanged) onChanged(); };

  return (
    <TagPicker
      title={`Tags for ${chosen.length === 1 ? '1 book' : `${chosen.length} books`}`}
      tags={tags}
      selected={all}
      partial={some}
      usage={usage}
      error={error}
      onToggle={async (tag) => {
        const done = await applyBulkTag(storage, tag, chosen);
        setChosen(withTag(chosen, tag.id, done === 'added'));
        changed();
      }}
      onCreate={async (name, color) => {
        setError('');
        const tag = await storage.createTag(name, color);
        if (!tag) return;
        await reloadTags();
        await storage.addTagToNovels(tag.id, chosen.map((n) => n.id));
        setChosen(withTag(chosen, tag.id, true));
        changed();
      }}
      onRename={async (tag, name) => {
        const renamed = await storage.renameTag(tag.id, name);
        setError(renamed ? '' : `There is already a tag named "${name}".`);
        reloadTags();
        changed();
      }}
      onRecolor={async (tag, color) => {
        await storage.recolorTag(tag.id, color);
        reloadTags();
        changed();
      }}
      onDelete={async (tag) => {
        await storage.deleteTag(tag.id);
        await reloadTags();
        setChosen(withTag(chosen, tag.id, false));
        changed();
      }}
      onClose={onClose}
    />
  );
}
