import React, { useState } from 'react';
import { StarRating, VerdictChip, formatReviewDate, liveReview } from '../shared/Review.jsx';

export function nextRating(current, tapped) {
  return current === tapped ? 0 : tapped;
}

const pill = (on) => `min-h-10 px-3 rounded-lg border text-xs font-semibold transition cursor-pointer ${on ? 'bg-indigo-600 border-indigo-500 text-white' : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'}`;

export function ReviewEditor({ review, defaultStoppedAt, confirmingDelete, onSave, onCancel, onAskDelete, onDelete }) {
  const start = review || {};
  const [rating, setRating] = useState(start.rating || 0);
  const [verdict, setVerdict] = useState(start.verdict || null);
  const [stoppedAt, setStoppedAt] = useState(() => {
    const at = (start.stoppedAt && start.stoppedAt.chapterNumber) || (defaultStoppedAt && defaultStoppedAt.chapterNumber);
    return at ? String(at) : '';
  });
  const [text, setText] = useState(start.text || '');
  const empty = !rating && !verdict && !text.trim();

  if (confirmingDelete) {
    return (
      <div className="flex flex-col gap-2 p-3 rounded-xl bg-rose-950/40 border border-rose-800/60">
        <span className="text-xs text-rose-100">Delete this review? This cannot be undone.</span>
        <div className="flex gap-2 justify-end">
          <button type="button" onClick={onCancel} className="min-h-10 px-3 rounded-lg text-xs font-semibold text-slate-300 hover:bg-slate-800 transition cursor-pointer">
            Cancel
          </button>
          <button type="button" id="review-delete-confirm" onClick={onDelete} className="min-h-10 px-3 rounded-lg text-xs font-semibold text-white bg-rose-600 hover:bg-rose-500 transition cursor-pointer">
            Delete review
          </button>
        </div>
      </div>
    );
  }

  const save = (e) => {
    e.preventDefault();
    if (empty) return;
    const number = Number(stoppedAt);
    const known = defaultStoppedAt && Number(defaultStoppedAt.chapterNumber) === number ? defaultStoppedAt.title || '' : '';
    const kept = start.stoppedAt && Number(start.stoppedAt.chapterNumber) === number ? start.stoppedAt.title || '' : '';
    onSave({
      rating: rating || null,
      verdict,
      stoppedAt: verdict && number > 0 ? { chapterNumber: number, title: kept || known } : null,
      text
    });
  };

  return (
    <form onSubmit={save} className="flex flex-col gap-3 p-3 rounded-xl bg-slate-800/70 border border-slate-700">
      <div className="flex items-center gap-1" role="group" aria-label="Stars">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            id={`review-star-${n}`}
            aria-label={`${n} star${n === 1 ? '' : 's'}`}
            aria-pressed={n <= rating}
            onClick={() => setRating(nextRating(rating, n))}
            className={`min-h-10 min-w-10 flex items-center justify-center rounded-lg text-2xl leading-none hover:bg-slate-700 transition cursor-pointer ${n <= rating ? 'text-amber-400' : 'text-slate-600'}`}
          >★</button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" id="review-verdict-finished" aria-pressed={verdict === 'finished'} onClick={() => setVerdict(verdict === 'finished' ? null : 'finished')} className={pill(verdict === 'finished')}>
          Finished
        </button>
        <button type="button" id="review-verdict-dropped" aria-pressed={verdict === 'dropped'} onClick={() => setVerdict(verdict === 'dropped' ? null : 'dropped')} className={pill(verdict === 'dropped')}>
          Dropped
        </button>
        {verdict ? (
          <label className="flex items-center gap-2 text-xs text-slate-400">
            <span>{verdict === 'finished' ? 'Last chapter' : 'Stopped at chapter'}</span>
            <input
              id="review-stopped-at"
              type="number"
              min="1"
              inputMode="numeric"
              value={stoppedAt}
              onChange={(e) => setStoppedAt(e.target.value)}
              className="w-20 min-h-10 px-2 rounded-lg bg-slate-950 border border-slate-700 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
            />
          </label>
        ) : null}
      </div>
      <textarea
        id="review-text"
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={5}
        placeholder="What did you think? Why did you stop?"
        aria-label="Review"
        className="w-full min-h-[7rem] p-3 rounded-lg bg-slate-950 border border-slate-700 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
      />
      <div className="flex flex-wrap gap-2 justify-between">
        {review ? (
          <button type="button" id="review-delete" onClick={onAskDelete} className="min-h-10 px-3 rounded-lg text-xs font-semibold text-rose-300 hover:bg-rose-900/40 transition cursor-pointer">
            Delete
          </button>
        ) : <span />}
        <div className="flex gap-2">
          <button type="button" id="review-cancel" onClick={onCancel} className="min-h-10 px-3 rounded-lg text-xs font-semibold text-slate-300 hover:bg-slate-700 transition cursor-pointer">
            Cancel
          </button>
          <button type="submit" id="review-save" disabled={empty} className="min-h-10 px-4 rounded-lg text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 transition cursor-pointer">
            Save
          </button>
        </div>
      </div>
    </form>
  );
}

export function ReviewView({ review, onEdit }) {
  const edited = Number(review.updatedAt) - Number(review.createdAt) > 60000;
  return (
    <div className="flex flex-col gap-2 p-3 rounded-xl bg-slate-800/50 border border-slate-700/70">
      <div className="flex flex-wrap items-center gap-2">
        {review.rating ? <StarRating value={review.rating} className="text-lg" /> : null}
        <VerdictChip review={review} />
        <button type="button" id="review-edit" onClick={onEdit} className="ml-auto min-h-10 px-3 rounded-lg text-xs font-semibold text-indigo-200 bg-slate-800 hover:bg-slate-700 border border-indigo-500/30 transition cursor-pointer">
          Edit
        </button>
      </div>
      {review.text ? <p className="text-sm text-slate-200 whitespace-pre-wrap break-words">{review.text}</p> : null}
      <span className="text-[11px] text-slate-500">
        Written {formatReviewDate(review.createdAt)}{edited ? ` · edited ${formatReviewDate(review.updatedAt)}` : ''}
      </span>
    </div>
  );
}

export default function NovelReviewSection({ novel, onChanged }) {
  const review = liveReview(novel);
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const storage = () => (typeof window !== 'undefined' ? window.StorageService : null);
  const stop = () => { setEditing(false); setConfirming(false); };
  const lastRead = novel && novel.lastRead;

  return (
    <section id="novel-review" className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <span className="text-xs font-semibold text-slate-400">Review</span>
        {!review && !editing ? (
          <button type="button" id="review-write" onClick={() => setEditing(true)} className="inline-flex items-center gap-1 min-h-10 px-3 rounded-lg text-xs font-semibold text-indigo-200 bg-slate-800 hover:bg-slate-700 border border-indigo-500/30 transition cursor-pointer">
            <span aria-hidden="true">★</span>
            <span>Write a review</span>
          </button>
        ) : null}
      </div>
      {editing ? (
        <ReviewEditor
          review={review}
          defaultStoppedAt={lastRead ? { chapterNumber: lastRead.chapterNumber, title: lastRead.title } : null}
          confirmingDelete={confirming}
          onAskDelete={() => setConfirming(true)}
          onCancel={stop}
          onSave={async (fields) => {
            const s = storage();
            const updated = s ? await s.saveReview(novel.id, fields) : null;
            stop();
            if (updated && onChanged) onChanged(updated);
          }}
          onDelete={async () => {
            const s = storage();
            if (s) await s.deleteReview(novel.id);
            stop();
            const fresh = s ? await s.getNovelById(novel.id) : null;
            if (fresh && onChanged) onChanged(fresh);
          }}
        />
      ) : review ? (
        <ReviewView review={review} onEdit={() => setEditing(true)} />
      ) : null}
    </section>
  );
}
