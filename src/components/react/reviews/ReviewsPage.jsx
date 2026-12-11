import React, { useCallback, useEffect, useState } from 'react';
import { StarRating, VerdictChip, formatReviewDate } from '../shared/Review.jsx';
import { coverSrc, showDefaultCover } from '../shared/novelCover.js';
import { fold } from '../library/LibraryFilters.jsx';

const LONG_TEXT = 280;

export function filterReviews(novels, { query = '', verdict = 'all' } = {}) {
  const q = fold(query);
  return (novels || []).filter((novel) => {
    const review = novel.review || {};
    if ((verdict === 'finished' || verdict === 'dropped') && review.verdict !== verdict) return false;
    if (!q) return true;
    return fold(novel.title).includes(q) || fold(review.text).includes(q);
  });
}

export function ReviewCard({ novel, expanded, onToggle }) {
  const review = novel.review || {};
  const text = review.text || '';
  const long = text.length > LONG_TEXT || text.split('\n').length > 4;
  const edited = Number(review.updatedAt) - Number(review.createdAt) > 60000;
  const href = `novel.html?id=${encodeURIComponent(novel.id)}`;
  return (
    <article className="flex gap-3 p-3 rounded-xl border border-slate-800 bg-slate-800/70">
      <a href={href} className="flex-shrink-0 self-start">
        <img src={coverSrc(novel.thumbnail)} alt={novel.title} onError={showDefaultCover} className="w-14 h-20 rounded object-cover bg-slate-900" />
      </a>
      <div className="flex flex-col gap-1.5 min-w-0 flex-1">
        <a href={href} className="font-bold text-sm text-slate-100 hover:text-indigo-300 transition line-clamp-2 leading-snug">{novel.title}</a>
        <div className="flex flex-wrap items-center gap-1.5">
          {review.rating ? <StarRating value={review.rating} className="text-sm" /> : null}
          <VerdictChip review={review} />
          {novel.hidden ? (
            <span data-hidden-badge="true" className="inline-flex items-center px-2 py-0.5 rounded-full border border-slate-500/60 bg-slate-900/80 text-[11px] font-semibold text-slate-300">Hidden</span>
          ) : null}
        </div>
        {text ? (
          <p className={`text-sm text-slate-200 whitespace-pre-wrap break-words${long && !expanded ? ' line-clamp-4' : ''}`}>{text}</p>
        ) : null}
        {long ? (
          <button type="button" id={`review-more-${novel.id}`} onClick={onToggle} className="self-start min-h-10 px-2 -ml-2 rounded-lg text-xs font-semibold text-indigo-300 hover:bg-slate-700 transition cursor-pointer">
            {expanded ? 'Less' : 'More'}
          </button>
        ) : null}
        <span className="text-[11px] text-slate-500">
          Written {formatReviewDate(review.createdAt)}{edited ? ` · edited ${formatReviewDate(review.updatedAt)}` : ''}
        </span>
      </div>
    </article>
  );
}

const FILTERS = [['all', 'All'], ['finished', 'Finished'], ['dropped', 'Dropped']];

export function ReviewsPageView({ novels, loaded, query, verdict, onQuery, onVerdict }) {
  const [open, setOpen] = useState(() => new Set());
  const shown = filterReviews(novels, { query, verdict });
  const total = (novels || []).length;
  const toggle = (id) => setOpen((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  return (
    <>
      <header className="border-b border-slate-800 bg-slate-900/90 backdrop-blur sticky top-0 z-30 px-4 sm:px-6 py-3">
        <div className="max-w-3xl mx-auto flex items-center gap-3">
          <a id="reviews-back" href="library.html" aria-label="Back to Library" className="min-h-10 min-w-10 flex items-center justify-center rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 transition">
            <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M15 18l-6-6 6-6" />
            </svg>
          </a>
          <h1 className="text-lg font-bold text-slate-100">Your reviews</h1>
          <span className="ml-auto text-xs text-slate-400">{total === 1 ? '1 review' : `${total} reviews`}</span>
        </div>
      </header>
      <main className="max-w-3xl mx-auto w-full px-4 sm:px-6 py-5 flex-1 flex flex-col gap-4">
        {loaded && total === 0 ? (
          <div id="reviews-empty" className="py-20 text-center flex flex-col gap-2 items-center">
            <span className="text-3xl" aria-hidden="true">★</span>
            <span className="text-sm font-semibold text-slate-200">No reviews yet</span>
            <span className="text-xs text-slate-400 max-w-xs">Open a book and tap Write a review to note what you thought of it.</span>
          </div>
        ) : (
          <>
            <div className="flex flex-col gap-2">
              <input
                id="reviews-search"
                type="search"
                value={query}
                onChange={(e) => onQuery(e.target.value)}
                placeholder="Search titles and reviews"
                aria-label="Search titles and reviews"
                className="w-full min-h-10 px-3 rounded-xl bg-slate-800 border border-slate-700/80 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
              />
              <div role="group" aria-label="Filter reviews" className="flex flex-wrap gap-1.5">
                {FILTERS.map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    id={`reviews-filter-${value}`}
                    aria-pressed={verdict === value}
                    onClick={() => onVerdict(value)}
                    className={`min-h-10 px-3 rounded-full border text-xs font-semibold transition cursor-pointer ${verdict === value ? 'bg-indigo-600 border-indigo-500 text-white' : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            {shown.length === 0 && loaded ? (
              <div id="reviews-no-match" className="py-16 text-center text-sm text-slate-400">No reviews match.</div>
            ) : (
              <div id="reviews-list" className="flex flex-col gap-3">
                {shown.map((novel) => (
                  <ReviewCard key={novel.id} novel={novel} expanded={open.has(novel.id)} onToggle={() => toggle(novel.id)} />
                ))}
              </div>
            )}
          </>
        )}
      </main>
    </>
  );
}

export default function ReviewsPage() {
  const [novels, setNovels] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [query, setQuery] = useState('');
  const [verdict, setVerdict] = useState('all');

  const load = useCallback(async () => {
    const storage = typeof window !== 'undefined' ? window.StorageService : null;
    if (!storage || typeof storage.getReviews !== 'function') return;
    try {
      setNovels(await storage.getReviews());
    } catch (err) {
      console.error('Error loading reviews:', err);
    }
    setLoaded(true);
  }, []);

  useEffect(() => {
    load();
    window.addEventListener('library-synced', load);
    return () => window.removeEventListener('library-synced', load);
  }, [load]);

  return <ReviewsPageView novels={novels} loaded={loaded} query={query} verdict={verdict} onQuery={setQuery} onVerdict={setVerdict} />;
}
