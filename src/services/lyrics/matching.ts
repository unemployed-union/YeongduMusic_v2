import type { LyricsCandidate, LyricsDocument, LyricsQuery } from '@/types/lyrics';

export const searchVersion = 1;

export function normalize(value: string) {
  return value
    .normalize('NFC')
    .replace(/[\uff01-\uffef]+/g, (part) => part.normalize('NFKC'))
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, '')
    .replace(/[\u0000-\u001f\u007f\u3000]/g, ' ')
    .replace(/[“”„「」『』]/g, '"')
    .replace(/[‘’´]/g, "'")
    .replace(/[‐‑‒–—−]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

const feature = /\s*[(\[]?\s*\b(?:feat(?:uring)?|ft)\.?\s+(.+?)[)\]]?$/i;
const version =
  /\b(?:live|acoustic|instrumental|inst|karaoke|off[ -]?vocal|tv[ -]?(?:size|ver(?:sion)?|edit)|short(?:[ -](?:ver(?:sion)?|edit))?|extended|re-?mix|remaster(?:ed)?|alt(?:ernate|ernative)?[ -]+ver(?:sion)?|cover|radio edit|demo|unplugged|sped up|slowed|reprise|dub|mix)\b|ライブ|ライヴ|カラオケ|アコースティック|リミックス|インスト|カバー|テレビサイズ|라이브|어쿠스틱|커버|리믹스|반주곡/gi;

function versions(query: LyricsQuery) {
  const text = normalize(query.title + ' ' + query.album);
  const flags = (text.match(version) ?? []).map((flag) => flag.replace(/[ -]/g, ''));
  return [...new Set(flags)].sort().join('|');
}

function titleInfo(value: string) {
  const raw = normalize(value);
  const guest = raw.match(feature)?.[1];
  const base = raw
    .replace(feature, '')
    .replace(/^\s*(?:track\s*)?\d{1,3}\s*(?:[.)]\s+|[_-]\s*)(?=\S)/, '')
    .trim();
  const aliases = [base];
  const pair = base.match(/^(.+?)\s*[(\[]([^()[\]]+)[)\]]$/);
  if (pair && !versions({ title: pair[2], artist: '', album: '', duration: 0 })) {
    const main = pair[1].trim();
    const extra = pair[2].trim();
    const script = (text: string) =>
      [/[가-힣]/, /[ぁ-ヿ一-龯]/, /[a-z]/i].findIndex((re) => re.test(text));
    if (
      /\b(?:ost|soundtrack|theme|opening|ending)\b|主題歌|挿入歌|テーマ|오프닝|엔딩/i.test(extra)
    ) {
      aliases.push(main);
    } else if (script(main) !== script(extra) && script(extra) >= 0 && script(main) >= 0) {
      aliases.push(extra, main);
    }
  }
  return { raw, guest, aliases: aliases.filter(Boolean) };
}

function artistInfo(artist: string) {
  const raw = normalize(artist);
  const parts = raw.split(/\s*(?:[,;&、／/・]|\s+x\s+|\s+and\s+)\s*/).filter(Boolean);
  const cv = raw.match(/^(.+?)\s*\((?:cv[.: ]+)?([^()]+)\)$/);
  const aliases = [raw];
  if (
    cv &&
    (/\(cv[.: ]/.test(raw) || /[ぁ-ヿ一-龯가-힣]/.test(cv[1]) !== /[ぁ-ヿ一-龯가-힣]/.test(cv[2]))
  ) {
    aliases.push(cv[2].trim(), cv[1].trim());
  }
  return { raw, parts, aliases };
}

function credits(query: LyricsQuery) {
  const title = titleInfo(query.title);
  const artist = artistInfo(normalize(query.artist).replace(feature, ''));
  const guest = title.guest ?? normalize(query.artist).match(feature)?.[1];
  const names = [...artist.parts, ...artistInfo(guest ?? '').parts];
  return { title, artist, guest, names: [...new Set(names)].sort().join('|') };
}

export function variants(query: LyricsQuery) {
  const { title, artist } = credits(query);
  const searches: LyricsQuery[] = [];
  const seen = new Set<string>();
  const add = (name: string, performer: string) => {
    if (!name) {
      return;
    }
    const key = JSON.stringify([name.toLowerCase(), performer.toLowerCase()]);
    if (!seen.has(key)) {
      searches.push({ title: name, artist: performer, album: '', duration: query.duration });
      seen.add(key);
    }
  };
  // The exact endpoint already tried the original pair. Lead with the most
  // specific alternate credit or title available in the actual tags.
  const main = artist.aliases[1] ?? artist.parts[0] ?? '';
  for (const alias of title.aliases.slice(1)) {
    add(alias, main);
  }
  if (
    title.aliases[0] !== title.raw ||
    main !== artist.raw ||
    artist.raw !== normalize(query.artist)
  ) {
    add(title.aliases[0], main);
  }
  if (
    title.raw !== query.title.toLowerCase().trim() ||
    artist.raw !== query.artist.toLowerCase().trim()
  ) {
    add(title.raw, normalize(query.artist));
  }
  add(query.title.trim(), query.artist.trim());
  return searches;
}

function overlaps(a: string[], b: string[]) {
  return a.some((item) => item && b.includes(item));
}

export function matchCandidate(
  query: LyricsQuery,
  candidate: LyricsQuery,
  document: LyricsDocument,
  id?: number,
): LyricsCandidate {
  const expected = credits(query);
  const actual = credits(candidate);
  const twoAliases = expected.title.aliases.length > 2 && actual.title.aliases.length > 2;
  const sameTitle = twoAliases
    ? expected.title.raw === actual.title.raw
    : overlaps(expected.title.aliases, actual.title.aliases);
  const exactTitle = expected.title.raw === actual.title.raw;
  const sameCredits = !!expected.names && expected.names === actual.names;
  const relatedArtist =
    (expected.artist.aliases.length === 1 || actual.artist.aliases.length === 1) &&
    overlaps(expected.artist.aliases, actual.artist.aliases);
  const conflict = !sameCredits && !!(expected.guest && actual.guest);
  const sameAlbum =
    !!normalize(query.album) && normalize(query.album) === normalize(candidate.album);
  const known = query.duration > 0 && candidate.duration > 0;
  const delta = known ? Math.abs(candidate.duration - query.duration) : Infinity;
  const sameVersion = versions(query) === versions(candidate);
  const acceptable =
    sameTitle &&
    (sameCredits || relatedArtist) &&
    sameVersion &&
    !conflict &&
    (!known || delta <= 6) &&
    (!query.duration || (document.lines.at(-1)?.time ?? 0) <= query.duration + 3) &&
    document.kind !== 'missing';
  const precise = known ? delta <= 2 : !query.duration && sameAlbum && exactTitle;
  const supportingEvidence =
    (exactTitle && sameCredits) ||
    (sameAlbum && (sameCredits || (exactTitle && !expected.guest && !actual.guest))) ||
    (sameCredits &&
      delta <= 1 &&
      (expected.title.aliases.length > 1 || expected.title.raw !== expected.title.aliases[0]));
  let confidence: LyricsCandidate['confidence'] = 'low';
  let score = 0;
  if (acceptable) {
    score =
      (exactTitle ? 35 : 26) +
      (sameCredits ? 30 : 20) +
      (precise ? 20 : 5) +
      (sameAlbum ? 10 : 0) +
      (document.kind === 'synced' ? 5 : 0);
    confidence = precise && supportingEvidence && score >= 76 ? 'high' : 'medium';
  }
  return { ...candidate, document, id, confidence, score };
}

export function rankCandidates(candidates: LyricsCandidate[]) {
  return candidates.sort((left, right) => {
    const priority = { high: 2, medium: 1, low: 0 };
    const high = priority[right.confidence] - priority[left.confidence];
    const sync = Number(right.document.kind === 'synced') - Number(left.document.kind === 'synced');
    return high || sync || right.score - left.score;
  });
}
