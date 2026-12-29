// Loudness is in LUFS, peaks in dB relative to full scale.
export type Loudness = {
  track?: number;
  album?: number;
  trackPeak?: number;
  albumPeak?: number;
};

export type Preferences = {
  enabled: boolean;
  mode: 'auto' | 'album' | 'track';
  target: -23 | -18 | -14;
  wifiOnly: boolean;
};

export const defaults: Preferences = { enabled: false, mode: 'auto', target: -18, wifiOnly: true };

export function validLoudness(value: unknown): value is Loudness {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const info = value as Loudness;
  if (info.track === undefined && info.album === undefined) {
    return false;
  }
  return Object.entries(info).every(([key, number]) => {
    if (!Number.isFinite(number)) {
      return false;
    }
    if (key === 'album' || key === 'track') {
      return number >= -70 && number <= 10;
    }
    return (key === 'trackPeak' || key === 'albumPeak') && number >= -100 && number <= 20;
  });
}

function decimal(raw?: string, unit?: RegExp) {
  if (typeof raw !== 'string') {
    return undefined;
  }
  const text = unit ? raw.trim().replace(unit, '').trim() : raw.trim();
  if (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) {
    return Number(text);
  }
}

export function fromTags(tags: ReadonlyMap<string, string>): Loudness | undefined {
  const result: Loudness = {};
  for (const scope of ['track', 'album'] as const) {
    const name = scope.toUpperCase();
    const integrated = decimal(
      tags.get(name + '_INTEGRATED_LOUDNESS') ??
        (scope === 'track' ? tags.get('INTEGRATED_LOUDNESS') : undefined),
      /LUFS$/i,
    );
    const r128 = tags.get('R128_' + name + '_GAIN')?.trim();
    const replay = decimal(tags.get('REPLAYGAIN_' + name + '_GAIN'), /dB$/i);
    // RFC 7845 Q7.8 is relative to decoder output (including OpusHead gain).
    if (integrated !== undefined && integrated >= -70 && integrated <= 10) {
      result[scope] = integrated;
    } else if (r128 && /^[+-]?\d{1,5}$/.test(r128) && +r128 >= -32768 && +r128 <= 32767) {
      result[scope] = -23 - Number(r128) / 256;
    } else if (replay !== undefined) {
      result[scope] = -18 - replay;
    }
    const loudness = result[scope];
    if (loudness !== undefined && (loudness < -70 || loudness > 10)) {
      delete result[scope];
    }
    const truePeak = decimal(
      tags.get(name + '_TRUE_PEAK') ?? (scope === 'track' ? tags.get('TRUE_PEAK') : undefined),
      /dBTP$/i,
    );
    const linear = decimal(tags.get('REPLAYGAIN_' + name + '_PEAK'));
    const peakKey = scope === 'track' ? 'trackPeak' : 'albumPeak';
    if (truePeak !== undefined && truePeak >= -100 && truePeak <= 20) {
      result[peakKey] = truePeak;
    } else if (linear !== undefined && linear >= 0.00001 && linear <= 10) {
      result[peakKey] = 20 * Math.log10(linear);
    }
  }
  return validLoudness(result) ? result : undefined;
}

export function gainFor(
  preferences: Preferences,
  info: Loudness | undefined,
  sequentialAlbum: boolean,
) {
  if (!preferences.enabled || !validLoudness(info)) {
    return { volume: 1, label: preferences.enabled ? '정보 없음 · 원본 음량' : '꺼짐' };
  }
  const preferAlbum =
    preferences.mode === 'album' || (preferences.mode === 'auto' && sequentialAlbum);
  const album = preferAlbum && info.album !== undefined;
  const measured = album ? info.album : info.track;
  if (measured === undefined) {
    return { volume: 1, label: '곡 정보 없음 · 원본 음량' };
  }
  const peak = album ? (info.albumPeak ?? info.trackPeak) : info.trackPeak;
  const ceiling = peak === undefined ? 0 : -1 - peak;
  const db = Math.min(0, ceiling, preferences.target - measured);
  let basis = '곡';
  if (album) {
    basis = '앨범';
  } else if (preferAlbum) {
    basis = '앨범 정보 없음 · 곡';
  }
  const change = db === 0 ? '원본 음량' : db.toFixed(1) + ' dB';
  return { volume: 10 ** (db / 20), label: basis + ' 기준 · ' + change };
}
