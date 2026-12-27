export function chapterSourceText(chapter) {
  if (!chapter) return '';
  return chapter.originalRawText || chapter.rawText || '';
}

export function chapterDisplayText(chapter, { conversionMode = false, convert = null } = {}) {
  if (!chapter) return '';
  if (conversionMode && typeof convert === 'function') return convert(chapterSourceText(chapter));
  return chapter.convertedText || chapter.rawText || '';
}

function nowMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now();
}

const LOAD_LABELS = {
  hanViet: 'Hán Việt',
  vietPhrase: 'VietPhrase',
  qtNames: 'QT Names',
  pronouns: 'Pronouns',
  ignoredPhrases: 'Ignored phrases',
  luatNhan: 'LuatNhan',
  hoNguoi: 'HoNguoi',
  hauTu: 'HauTu',
  traditional: 'Traditional → Simplified',
  build: 'building the converter'
};

function formatDuration(ms) {
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`;
}

export function formatLoadTimings(timings) {
  if (!timings || typeof timings.total !== 'number') return '';
  const parts = Object.entries(timings.byName || {});
  if (typeof timings.build === 'number') parts.push(['build', timings.build]);
  const slowest = parts.sort((a, b) => b[1] - a[1])[0];
  const summary = `Dictionaries loaded in ${formatDuration(timings.total)}`;
  return slowest ? `${summary} · slowest: ${LOAD_LABELS[slowest[0]] || slowest[0]} ${formatDuration(slowest[1])}` : summary;
}

export async function buildReaderConverter(novel, services, { onError } = {}) {
  const { storage, hanViet, dictionaries, processors } = services;
  const report = (err) => {
    if (typeof onError === 'function') onError(err);
    return undefined;
  };
  const safe = (promise) => Promise.resolve(promise).catch(report);
  const started = nowMs();
  const byName = {};
  const timed = (name, load) => {
    const start = nowMs();
    const done = () => { byName[name] = nowMs() - start; };
    return Promise.resolve().then(load).then((value) => { done(); return value; }, (err) => { done(); throw err; });
  };
  const [hanVietMap, locked, soft, vietPhrase, qtNames, pronouns, ignoredPhrases, luatNhan, hoNguoi, hauTu, traditional] = await Promise.all([
    safe(timed('hanViet', () => hanViet.load())),
    safe(storage.getNameList(novel.id, 'locked')),
    safe(storage.getNameList(novel.id, 'soft')),
    safe(timed('vietPhrase', () => dictionaries.load('vietPhrase'))),
    safe(timed('qtNames', () => dictionaries.load('qtNames'))),
    safe(timed('pronouns', () => dictionaries.load('pronouns'))),
    safe(timed('ignoredPhrases', () => dictionaries.load('ignoredPhrases'))),
    safe(timed('luatNhan', () => dictionaries.load('luatNhan'))),
    safe(timed('hoNguoi', () => dictionaries.load('hoNguoi'))),
    safe(timed('hauTu', () => dictionaries.load('hauTu'))),
    safe(timed('traditional', () => dictionaries.load('traditional')))
  ]);
  const loaded = {};
  if (vietPhrase) loaded.vietPhrase = vietPhrase;
  if (qtNames) loaded.qtNames = qtNames;
  if (pronouns) loaded.pronouns = pronouns;
  if (hoNguoi) loaded.hoNguoi = hoNguoi;
  if (hauTu) loaded.hauTu = hauTu;
  if (traditional) loaded.traditional = traditional;
  const buildStart = nowMs();
  const converter = processors.createConverter({
    hanViet: hanVietMap || new Map(),
    names: Array.isArray(novel.nameList) ? novel.nameList : [],
    locked: locked || [],
    soft: soft || [],
    dictionaries: loaded,
    ignoredPhrases: ignoredPhrases || [],
    luatNhan: Array.isArray(luatNhan) ? luatNhan : []
  });
  const meaningsOf = (key) => {
    const out = [];
    [pronouns, vietPhrase, qtNames].forEach((map) => {
      if (!map || typeof map.has !== 'function' || !map.has(key)) return;
      const found = typeof map.meanings === 'function' ? map.meanings(key) : [map.get(key)];
      found.forEach((meaning) => { if (meaning && !out.includes(meaning)) out.push(meaning); });
    });
    return out;
  };
  const onlyFrom = (map) => (key) => {
    if (!map || typeof map.has !== 'function' || !map.has(key)) return [];
    const found = typeof map.meanings === 'function' ? map.meanings(key) : [map.get(key)];
    return found.filter((meaning, i) => meaning && found.indexOf(meaning) === i);
  };
  const qtNamesOf = onlyFrom(qtNames);
  const readingOf = (text) => Array.from(String(text || '')).map((ch) => (hanVietMap && hanVietMap.has(ch) ? hanVietMap.get(ch) : ch)).join(' ').replace(/ {2,}/g, ' ');
  const finished = nowMs();
  const loadTimings = { total: finished - started, build: finished - buildStart, byName };
  return { ...converter, meaningsOf, qtNamesOf, readingOf, loadTimings };
}

export function paragraphsFromLines(lines) {
  const paragraphs = [];
  let current = null;
  (Array.isArray(lines) ? lines : []).forEach((line, lineIndex) => {
    const text = line && line.text ? line.text : '';
    if (!text.trim()) {
      current = null;
      return;
    }
    if (!current) {
      current = { text: '', segments: [] };
      paragraphs.push(current);
    } else {
      current.text += '\n';
    }
    const offset = current.text.length;
    current.text += text;
    (line.segments || []).forEach((seg) => {
      current.segments.push({
        ...seg,
        start: seg.start + offset,
        end: seg.end + offset,
        line: lineIndex,
        ...(typeof line.source === 'string' ? { lineSource: line.source, hidden: line.hidden || [] } : {})
      });
    });
  });
  return paragraphs.filter((p) => p.text.trim() !== '&nbsp;');
}

export function phraseOptions(segment, meaningsOf) {
  const out = [];
  const add = (value) => {
    const text = typeof value === 'string' ? value.trim() : '';
    if (text && !out.includes(text)) out.push(text);
  };
  if (!segment) return out;
  add(segment.translation);
  if (typeof meaningsOf === 'function') (meaningsOf(segment.source) || []).forEach(add);
  add(segment.reading);
  if (segment.origin === 'selection') {
    add(String(segment.reading || '').split(' ').map((word) => (word ? word.charAt(0).toUpperCase() + word.slice(1) : word)).join(' '));
  }
  return out;
}

const SELECTION_STEP = /\s+|(?:(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}])[\p{L}\p{N}])+|(.)\1*/gsu;

function sameLine(a, b) {
  return !!a && !!b && a.line === b.line && typeof a.sourceEnd === 'number' && typeof b.sourceStart === 'number' && a.sourceEnd <= b.sourceStart
    && (a.sourceEnd === b.sourceStart || typeof a.lineSource === 'string');
}

function visibleGap(segment, start, end) {
  if (typeof segment.lineSource !== 'string') return '';
  let out = '';
  let k = start;
  (segment.hidden || []).forEach(([from, to]) => {
    if (from < k || to > end) return;
    out += segment.lineSource.slice(k, from);
    k = to;
  });
  return out + segment.lineSource.slice(k, end);
}

export function extendPhrase(paragraph, selection, direction) {
  const segments = paragraph && Array.isArray(paragraph.segments) ? paragraph.segments : [];
  const { from, to } = selection;
  const left = direction === 'left';
  const edge = segments[left ? from : to];
  if (!edge) return null;
  const beside = segments[left ? from - 1 : to + 1];
  const neighbour = (left ? sameLine(beside, edge) : sameLine(edge, beside)) ? beside : null;
  const joined = () => (left ? { ...selection, from: from - 1, start: undefined } : { ...selection, to: to + 1, end: undefined });
  const line = edge.lineSource;
  if (typeof line !== 'string') return neighbour ? joined() : null;
  const hidden = edge.hidden || [];
  const limit = neighbour ? (left ? neighbour.sourceEnd : neighbour.sourceStart) : (left ? 0 : line.length);
  let at = left ? selection.start ?? edge.sourceStart : selection.end ?? edge.sourceEnd;
  while (at !== limit) {
    const skipped = hidden.find((range) => range[left ? 1 : 0] === at);
    if (skipped) at = skipped[left ? 0 : 1];
    else if (/\s/.test(line[left ? at - 1 : at])) at += left ? -1 : 1;
    else break;
  }
  if (at === limit) return neighbour ? joined() : null;
  if (left) {
    const lower = Math.max(limit, ...hidden.map((range) => range[1]).filter((end) => end < at));
    return { ...selection, start: at - line.slice(lower, at).match(SELECTION_STEP).pop().length };
  }
  const upper = Math.min(limit, ...hidden.map((range) => range[0]).filter((start) => start > at));
  return { ...selection, end: at + line.slice(at, upper).match(SELECTION_STEP)[0].length };
}

export function canExtendPhrase(paragraph, from, to, direction, edges = {}) {
  return !!extendPhrase(paragraph, { start: edges.start, end: edges.end, from, to }, direction);
}

function shownEdge(text, at, marks, step) {
  let k = at;
  let left = marks.replace(/\s/g, '').length;
  while (left > 0 && k + step >= 0 && k + step <= text.length) {
    if (!/\s/.test(text[step > 0 ? k : k - 1])) left -= 1;
    k += step;
  }
  return k;
}

export function phraseRange(paragraph, from, to, edges = {}) {
  const segments = paragraph && Array.isArray(paragraph.segments) ? paragraph.segments : [];
  if (from < 0 || to >= segments.length || from > to) return null;
  const chunk = segments.slice(from, to + 1);
  const first = chunk[0];
  const last = chunk[chunk.length - 1];
  const start = edges.start ?? first.sourceStart;
  const end = edges.end ?? last.sourceEnd;
  if (from === to && start === first.sourceStart && end === last.sourceEnd) return first;
  for (let k = 1; k < chunk.length; k++) if (!sameLine(chunk[k - 1], chunk[k])) return null;
  const lead = visibleGap(first, start, first.sourceStart);
  const tail = visibleGap(last, last.sourceEnd, end);
  const reading = chunk.map((seg, k) => {
    if (k === 0) return seg.reading;
    const gap = visibleGap(seg, chunk[k - 1].sourceEnd, seg.sourceStart);
    return (gap.trim() ? gap : ' ') + seg.reading;
  }).join('');
  return {
    source: typeof first.lineSource === 'string'
      ? first.lineSource.slice(start, end)
      : chunk.map((seg) => seg.source).join(''),
    reading: lead + reading + tail,
    translation: paragraph.text.slice(shownEdge(paragraph.text, first.start, lead, -1), shownEdge(paragraph.text, last.end, tail, 1)),
    origin: 'selection'
  };
}

export function editedPhrase(phrase, text, { readingOf, meaningsOf } = {}) {
  const source = String(text || '').trim();
  if (!source) return { source: '', reading: '', options: [] };
  if (phrase && source === phrase.source) return { source, reading: phrase.reading, options: phraseOptions(phrase, meaningsOf) };
  const reading = typeof readingOf === 'function' ? readingOf(source) : '';
  return { source, reading, options: phraseOptions({ source, reading, translation: '' }, meaningsOf) };
}

export function phraseSaveKind(segment) {
  const origin = segment && segment.origin;
  if (origin === 'name') return 'namelist';
  if (origin === 'locked') return 'locked';
  return 'soft';
}

export async function savePhraseEntry(storage, novelId, kind, { original, translation }) {
  const key = String(original || '').trim();
  const value = String(translation || '').trim();
  if (!storage || !novelId || !key) return null;
  const list = (await storage.getNameList(novelId, kind)) || [];
  const existing = list.find((entry) => entry && String(entry.original || '').trim().toLowerCase() === key.toLowerCase());
  if (existing) return storage.updateNameEntry(novelId, existing.id, { translation: value }, kind);
  return storage.addNameEntry(novelId, { original: key, translation: value }, kind);
}

export function meaningPickKind(segment) {
  return segment && segment.origin === 'name' ? 'namelist' : 'locked';
}

export async function loadLibraryNames(storage, currentNovelId, kind = 'namelist') {
  if (!storage || typeof storage.getAllNovels !== 'function') return [];
  const novels = (await storage.getAllNovels()) || [];
  const lists = await Promise.all(novels
    .filter((novel) => novel && novel.id && novel.id !== currentNovelId)
    .map(async (novel) => {
      const list = (await storage.getNameList(novel.id, kind)) || [];
      return list.map((entry) => ({ original: String((entry && entry.original) || '').trim(), translation: String((entry && entry.translation) || '').trim(), from: novel.title || novel.id }));
    }));
  return lists.flat().filter((entry) => entry.original && entry.translation);
}

export function withLibraryMeanings(meaningsOf, libraryEntries) {
  return (key) => {
    const text = String(key || '').trim();
    const out = [];
    const add = (meaning) => { const value = String(meaning || '').trim(); if (value && !out.includes(value)) out.push(value); };
    (libraryEntries || []).forEach((entry) => { if (entry.original === text) add(entry.translation); });
    if (typeof meaningsOf === 'function') (meaningsOf(key) || []).forEach(add);
    return out;
  };
}

export function storeNamesFor(source, libraryNames, qtNamesOf) {
  const key = String(source || '').trim();
  if (!key) return [];
  const out = [];
  const add = (translation, from) => {
    if (translation && !out.some((name) => name.translation === translation)) out.push({ translation, from });
  };
  (libraryNames || []).forEach((entry) => { if (entry.original === key) add(entry.translation, entry.from); });
  if (typeof qtNamesOf === 'function') (qtNamesOf(key) || []).forEach((meaning) => add(String(meaning || '').trim(), 'QT Names'));
  return out;
}

export const PHRASE_ORIGIN_LABELS = {
  name: 'Name List',
  locked: 'Locked Glossary',
  soft: 'Soft Glossary',
  qtNames: 'QT Names',
  vietPhrase: 'VietPhrase',
  hanViet: 'Hán Việt',
  luatNhan: 'LuatNhan rule',
  number: 'Number',
  selection: 'Selection'
};

export const PHRASE_KIND_LABELS = {
  namelist: 'Name List',
  locked: 'Locked Glossary',
  soft: 'Soft Glossary'
};

const LAC_VIET_HAN_VIET_CAPS = /^\s*Hán Việt:\s*((?:\p{Lu}\p{M}*)+(?![\p{L}\p{M}])(?:[ ,]+(?:\p{Lu}\p{M}*)+(?![\p{L}\p{M}]))*)/u;
const LAC_VIET_HAN_VIET_TITLE = /^\s*Hán Việt:\s*(\p{Lu}[\p{Ll}\p{M}]*(?![\p{L}\p{M}])(?:[ ,]+\p{Lu}[\p{Ll}\p{M}]*(?![\p{L}\p{M}]))*)/u;

export function parseLacViet(raw) {
  const text = String(raw || '').replace(/\\n/g, '\n').replace(/\\t/g, '\t');
  return text.split('✚').map((part) => part.trim()).filter(Boolean).map((part) => {
    let rest = part;
    let pinyin = '';
    const reading = /^\[([^\]]*)\]/.exec(rest);
    if (reading) {
      pinyin = reading[1].trim();
      rest = rest.slice(reading[0].length);
    }
    let hanViet = '';
    const hv = LAC_VIET_HAN_VIET_CAPS.exec(rest) || LAC_VIET_HAN_VIET_TITLE.exec(rest);
    if (hv) {
      hanViet = hv[1].trim();
      rest = rest.slice(hv[0].length);
    }
    const senses = rest.split('\n').map((line) => line.replace(/\t/g, ' ').trim()).filter(Boolean);
    return { pinyin, hanViet, senses };
  });
}

export function lookupDefinitions(dict, source, limit = 12) {
  const text = typeof source === 'string' ? source.trim() : '';
  if (!dict || typeof dict.has !== 'function' || !text) return [];
  const chars = Array.from(text);
  const keys = [];
  const add = (key) => { if (!keys.includes(key) && dict.has(key)) keys.push(key); };
  add(text);
  let i = 0;
  while (i < chars.length) {
    let step = 1;
    for (let length = chars.length - i; length >= 2; length--) {
      const word = chars.slice(i, i + length).join('');
      if (word !== text && dict.has(word)) {
        add(word);
        step = length;
        break;
      }
    }
    i += step;
  }
  if (chars.length > 1) chars.forEach(add);
  return keys.slice(0, limit).map((key) => ({ source: key, entries: parseLacViet(dict.get(key)) }));
}

export function suggestionsForPhrase(candidates, phrase, limit = 4) {
  const source = phrase && typeof phrase.source === 'string' ? phrase.source : '';
  if (!source || !Array.isArray(candidates)) return [];
  return candidates
    .filter((candidate) => candidate && candidate.text && (candidate.text.includes(source) || source.includes(candidate.text)))
    .slice(0, limit);
}

export async function buildNameSuggestions(novel, text, services) {
  const { storage, hanViet, dictionaries, jieba, finder } = services;
  const [jiebaInstance, hanVietMap, vietPhrase, qtNames, hoNguoi, hauTu, danhTu, rejected] = await Promise.all([
    jieba.load(),
    hanViet.load(),
    dictionaries.load('vietPhrase'),
    dictionaries.load('qtNames'),
    dictionaries.load('hoNguoi'),
    dictionaries.load('hauTu'),
    dictionaries.load('danhTu'),
    storage.getNameList(novel.id, 'rejectedNames')
  ]);
  const known = new Map();
  (Array.isArray(novel.nameList) ? novel.nameList : []).forEach((entry) => {
    const original = entry && entry.original ? String(entry.original).trim() : '';
    if (original && !known.has(original)) known.set(original, String(entry.translation || '').trim());
  });
  return finder.find(text, {
    jieba: jiebaInstance,
    hanViet: hanVietMap,
    vietPhrase,
    names: qtNames,
    hoNguoi,
    hauTu,
    danhTu,
    known,
    rejected: new Set((rejected || []).map((entry) => String(entry.original || '').trim()).filter(Boolean))
  }, { includeKnown: false });
}
