import React, { useCallback, useEffect, useState } from 'react';

export const TAG_STYLES = {
  slate: { chip: 'bg-slate-500/20 text-slate-200 border-slate-400/40', swatch: 'bg-slate-400' },
  red: { chip: 'bg-red-500/15 text-red-300 border-red-500/40', swatch: 'bg-red-500' },
  orange: { chip: 'bg-orange-500/15 text-orange-300 border-orange-500/40', swatch: 'bg-orange-500' },
  amber: { chip: 'bg-amber-500/15 text-amber-300 border-amber-500/40', swatch: 'bg-amber-400' },
  emerald: { chip: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40', swatch: 'bg-emerald-500' },
  teal: { chip: 'bg-teal-500/15 text-teal-300 border-teal-500/40', swatch: 'bg-teal-500' },
  sky: { chip: 'bg-sky-500/15 text-sky-300 border-sky-500/40', swatch: 'bg-sky-500' },
  indigo: { chip: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/40', swatch: 'bg-indigo-500' },
  violet: { chip: 'bg-violet-500/15 text-violet-300 border-violet-500/40', swatch: 'bg-violet-500' },
  pink: { chip: 'bg-pink-500/15 text-pink-300 border-pink-500/40', swatch: 'bg-pink-500' }
};

const COLORS = Object.keys(TAG_STYLES);

function styleOf(color) {
  return TAG_STYLES[color] || TAG_STYLES.slate;
}

export function TagChip({ tag }) {
  return (
    <span className={`inline-flex items-center max-w-full px-2 py-0.5 rounded-full border text-[11px] font-semibold ${styleOf(tag.color).chip}`}>
      <span className="truncate">{tag.name}</span>
    </span>
  );
}

export function TagChips({ tagIds, tags, className = '' }) {
  const byId = new Map((tags || []).map((t) => [t.id, t]));
  const shown = (Array.isArray(tagIds) ? tagIds : []).map((id) => byId.get(id)).filter(Boolean);
  if (shown.length === 0) return null;
  return (
    <div className={`flex flex-wrap gap-1.5 ${className}`}>
      {shown.map((tag) => <TagChip key={tag.id} tag={tag} />)}
    </div>
  );
}

function ColorSwatches({ value, onPick, idOf }) {
  return (
    <div className="flex flex-wrap gap-1">
      {COLORS.map((color) => (
        <button
          key={color}
          type="button"
          id={idOf(color)}
          aria-label={`Color ${color}`}
          aria-pressed={value === color}
          onClick={() => onPick(color)}
          className="min-h-10 min-w-10 flex items-center justify-center rounded-lg hover:bg-slate-800 transition cursor-pointer"
        >
          <span className={`w-6 h-6 rounded-full ${TAG_STYLES[color].swatch} ${value === color ? 'ring-2 ring-white ring-offset-2 ring-offset-slate-900' : ''}`} />
        </button>
      ))}
    </div>
  );
}

export function TagEditForm({ tag, uses = 0, confirming, onSave, onRecolor, onAskDelete, onDelete, onCancel }) {
  const [name, setName] = useState(tag.name);
  if (confirming) {
    return (
      <div className="flex flex-col gap-2 p-3 rounded-xl bg-rose-950/40 border border-rose-800/60">
        <span className="text-xs text-rose-100">
          Delete <strong>{tag.name}</strong>? It comes off {uses === 1 ? '1 book' : `${uses} books`}. This cannot be undone.
        </span>
        <div className="flex gap-2 justify-end">
          <button type="button" onClick={onCancel} className="min-h-10 px-3 rounded-lg text-xs font-semibold text-slate-300 hover:bg-slate-800 transition cursor-pointer">
            Cancel
          </button>
          <button type="button" id="tag-delete-confirm" onClick={() => onDelete(tag)} className="min-h-10 px-3 rounded-lg text-xs font-semibold text-white bg-rose-600 hover:bg-rose-500 transition cursor-pointer">
            Delete tag
          </button>
        </div>
      </div>
    );
  }
  const clean = name.trim();
  return (
    <form
      className="flex flex-col gap-2 p-3 rounded-xl bg-slate-800/70 border border-slate-700"
      onSubmit={(e) => { e.preventDefault(); if (clean) onSave(tag, clean); }}
    >
      <input
        id="tag-rename-input"
        value={name}
        onChange={(e) => setName(e.target.value)}
        aria-label="Tag name"
        className="min-h-10 px-3 rounded-lg bg-slate-950 border border-slate-700 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
      />
      <ColorSwatches value={tag.color} onPick={(color) => onRecolor(tag, color)} idOf={(color) => `tag-color-${tag.id}-${color}`} />
      <div className="flex flex-wrap gap-2 justify-between">
        <button type="button" id={`tag-delete-${tag.id}`} onClick={() => onAskDelete(tag)} className="min-h-10 px-3 rounded-lg text-xs font-semibold text-rose-300 hover:bg-rose-900/40 transition cursor-pointer">
          Delete
        </button>
        <div className="flex gap-2">
          <button type="button" onClick={onCancel} className="min-h-10 px-3 rounded-lg text-xs font-semibold text-slate-300 hover:bg-slate-700 transition cursor-pointer">
            Cancel
          </button>
          <button type="submit" id={`tag-save-${tag.id}`} disabled={!clean} className="min-h-10 px-3 rounded-lg text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 transition cursor-pointer">
            Save
          </button>
        </div>
      </div>
    </form>
  );
}

export function TagPicker({ title, tags, selected, partial = [], usage = {}, error = '', onToggle, onCreate, onRename, onRecolor, onDelete, onClose }) {
  const [newName, setNewName] = useState('');
  const [newColor, setNewColor] = useState(COLORS[(tags || []).length % COLORS.length]);
  const [editing, setEditing] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const chosen = new Set(selected || []);
  const mixed = new Set((partial || []).filter((id) => !chosen.has(id)));
  const cleanNew = newName.trim();

  const create = (e) => {
    e.preventDefault();
    if (!cleanNew) return;
    onCreate(cleanNew, newColor);
    setNewName('');
  };
  const stopEditing = () => {
    setEditing(null);
    setConfirming(false);
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/60 p-0 sm:p-4" role="dialog" aria-modal="true" id="tag-picker" onClick={onClose}>
      <div className="w-full sm:max-w-md max-h-[90vh] flex flex-col rounded-t-2xl sm:rounded-2xl bg-slate-900 border border-slate-700 shadow-2xl text-slate-100" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-2 px-4 pt-4 pb-2">
          <span className="text-sm font-bold truncate">{title}</span>
          <button type="button" id="tag-picker-done" onClick={onClose} className="min-h-10 px-4 rounded-lg text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-500 transition cursor-pointer flex-shrink-0">
            Done
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-4 pb-2 flex flex-col gap-1">
          {(tags || []).length === 0 ? (
            <span className="text-xs text-slate-400 py-3">No tags yet. Make one below.</span>
          ) : null}
          {(tags || []).map((tag) => (
            editing === tag.id ? (
              <TagEditForm
                key={tag.id}
                tag={tag}
                uses={usage[tag.id] || 0}
                confirming={confirming}
                onSave={(t, name) => { onRename(t, name); stopEditing(); }}
                onRecolor={onRecolor}
                onAskDelete={() => setConfirming(true)}
                onDelete={(t) => { onDelete(t); stopEditing(); }}
                onCancel={stopEditing}
              />
            ) : (
              <div key={tag.id} className="flex items-center gap-1">
                <button
                  type="button"
                  id={`tag-option-${tag.id}`}
                  aria-pressed={chosen.has(tag.id) ? true : mixed.has(tag.id) ? 'mixed' : false}
                  onClick={() => onToggle(tag)}
                  className="flex-1 min-w-0 min-h-10 flex items-center gap-3 px-2 rounded-lg hover:bg-slate-800 transition cursor-pointer text-left"
                >
                  <span className={`w-5 h-5 flex-shrink-0 rounded-md border flex items-center justify-center text-[11px] font-bold ${chosen.has(tag.id) || mixed.has(tag.id) ? 'bg-indigo-600 border-indigo-500 text-white' : 'border-slate-600'}`} aria-hidden="true">
                    {chosen.has(tag.id) ? '✓' : mixed.has(tag.id) ? '–' : ''}
                  </span>
                  <TagChip tag={tag} />
                  {usage[tag.id] ? <span className="ml-auto text-[11px] text-slate-500">{usage[tag.id]}</span> : null}
                </button>
                <button
                  type="button"
                  id={`tag-edit-${tag.id}`}
                  aria-label={`Edit tag ${tag.name}`}
                  onClick={() => { setEditing(tag.id); setConfirming(false); }}
                  className="min-h-10 min-w-10 flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
                >
                  ✎
                </button>
              </div>
            )
          ))}
        </div>
        <form onSubmit={create} className="flex flex-col gap-2 px-4 pt-3 pb-4 border-t border-slate-800">
          <div className="flex gap-2">
            <input
              id="tag-new-name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="New tag"
              aria-label="New tag name"
              className="flex-1 min-w-0 min-h-10 px-3 rounded-lg bg-slate-950 border border-slate-700 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/40"
            />
            <button type="submit" id="tag-create" disabled={!cleanNew} className="min-h-10 px-4 rounded-lg text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 transition cursor-pointer">
              Add
            </button>
          </div>
          <ColorSwatches value={newColor} onPick={setNewColor} idOf={(color) => `tag-new-color-${color}`} />
          {error ? <span className="text-xs text-rose-300">{error}</span> : null}
        </form>
      </div>
    </div>
  );
}

export function NovelTagsRow({ novel, tags, onEdit }) {
  const has = (novel && Array.isArray(novel.tags) ? novel.tags : []).some((id) => (tags || []).some((t) => t.id === id));
  return (
    <div id="novel-tags" className="flex flex-wrap items-center gap-2">
      <span className="text-xs font-semibold text-slate-400">Tags</span>
      {has ? <TagChips tagIds={novel.tags} tags={tags} /> : <span className="text-xs text-slate-500">No tags yet</span>}
      <button
        type="button"
        id="novel-tags-edit"
        onClick={onEdit}
        className="inline-flex items-center gap-1 min-h-10 px-3 rounded-lg text-xs font-semibold text-indigo-200 bg-slate-800 hover:bg-slate-700 border border-indigo-500/30 transition cursor-pointer"
      >
        <span aria-hidden="true">🏷</span>
        <span>Edit tags</span>
      </button>
    </div>
  );
}

function storage() {
  return typeof window !== 'undefined' ? window.StorageService : null;
}

export function useTags() {
  const [tags, setTags] = useState([]);
  const reload = useCallback(async () => {
    const s = storage();
    if (!s || typeof s.getTags !== 'function') return;
    try {
      setTags(await s.getTags());
    } catch (e) {
      console.warn('Failed to load tags:', e);
    }
  }, []);
  useEffect(() => {
    reload();
    window.addEventListener('library-synced', reload);
    return () => window.removeEventListener('library-synced', reload);
  }, [reload]);
  return [tags, reload];
}

export default function NovelTagsDialog({ novel, onChanged, onClose }) {
  const [tags, reloadTags] = useTags();
  const [current, setCurrent] = useState(Array.isArray(novel.tags) ? novel.tags : []);
  const [usage, setUsage] = useState({});
  const [error, setError] = useState('');

  const countUses = useCallback(async () => {
    const s = storage();
    if (!s || typeof s.getManagedNovels !== 'function') return;
    const counts = {};
    (await s.getManagedNovels()).forEach((n) => (n.tags || []).forEach((id) => { counts[id] = (counts[id] || 0) + 1; }));
    setUsage(counts);
  }, []);

  useEffect(() => { countUses(); }, [countUses]);

  const saveTags = async (next) => {
    setCurrent(next);
    const updated = await storage().setNovelTags(novel.id, next);
    if (updated) {
      setCurrent(updated.tags || []);
      if (onChanged) onChanged(updated);
    }
    countUses();
  };

  return (
    <TagPicker
      title={`Tags for ${novel.title || 'this book'}`}
      tags={tags}
      selected={current}
      usage={usage}
      error={error}
      onToggle={(tag) => saveTags(current.indexOf(tag.id) === -1 ? [...current, tag.id] : current.filter((id) => id !== tag.id))}
      onCreate={async (name, color) => {
        setError('');
        const tag = await storage().createTag(name, color);
        if (!tag) return;
        await reloadTags();
        if (current.indexOf(tag.id) === -1) await saveTags([...current, tag.id]);
      }}
      onRename={async (tag, name) => {
        const renamed = await storage().renameTag(tag.id, name);
        setError(renamed ? '' : `There is already a tag named "${name}".`);
        reloadTags();
      }}
      onRecolor={async (tag, color) => {
        await storage().recolorTag(tag.id, color);
        reloadTags();
      }}
      onDelete={async (tag) => {
        await storage().deleteTag(tag.id);
        await reloadTags();
        const next = current.filter((id) => id !== tag.id);
        setCurrent(next);
        const fresh = await storage().getNovelById(novel.id);
        if (fresh && onChanged) onChanged(fresh);
        countUses();
      }}
      onClose={onClose}
    />
  );
}
