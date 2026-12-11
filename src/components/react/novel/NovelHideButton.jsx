import React from 'react';

export default function NovelHideButton({ novel, onToggle }) {
  const hidden = !!(novel && novel.hidden);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        id="novel-hide-toggle"
        onClick={onToggle}
        title={hidden ? 'Show this book in the library again' : 'Keep this book out of the library list'}
        className="inline-flex items-center min-h-10 px-3 rounded-lg text-xs font-semibold text-slate-200 bg-slate-800 hover:bg-slate-700 border border-slate-700 transition cursor-pointer"
      >{hidden ? 'Unhide' : 'Hide'}</button>
      {hidden ? (
        <span id="novel-hidden-note" className="text-xs text-slate-400">Hidden from the library</span>
      ) : null}
    </div>
  );
}
