import React from 'react';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatReviewDate(time) {
  const t = Number(time);
  if (!t) return '';
  const d = new Date(t);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

export function liveReview(novel) {
  const review = novel && novel.review;
  return review && !review.removed ? review : null;
}

export function StarRating({ value, className = '' }) {
  const rating = Number(value) || 0;
  return (
    <span role="img" aria-label={`${rating} of 5 stars`} className={`inline-flex items-center gap-0.5 leading-none ${className}`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <span key={n} aria-hidden="true" className={n <= rating ? 'text-amber-400' : 'text-slate-600'}>★</span>
      ))}
    </span>
  );
}

export function verdictLabel(review) {
  if (!review || !review.verdict) return '';
  if (review.verdict === 'finished') return 'Finished';
  const at = review.stoppedAt && review.stoppedAt.chapterNumber;
  return at ? `Dropped at chapter ${at}` : 'Dropped';
}

export function VerdictChip({ review }) {
  const label = verdictLabel(review);
  if (!label) return null;
  const finished = review.verdict === 'finished';
  return (
    <span className={`inline-flex items-center max-w-full px-2 py-0.5 rounded-full border text-[11px] font-semibold ${finished ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40' : 'bg-rose-500/15 text-rose-300 border-rose-500/40'}`}>
      <span className="truncate">{label}</span>
    </span>
  );
}
