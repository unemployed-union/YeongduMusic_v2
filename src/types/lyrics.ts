export type LyricsProvider = 'nas' | 'lrclib' | 'demo' | 'custom' | 'sidecar' | 'embedded';
export type LyricsSource = 'auto' | 'nas' | 'online';
export type LyricLine = {
  id: string;
  time: number | null;
  text: string;
  words?: { time: number; text: string }[];
};
export type LyricsDocument = {
  provider: LyricsProvider;
  kind: 'synced' | 'plain' | 'instrumental' | 'missing';
  lines: LyricLine[];
  reason?: 'unmatched' | 'metadata' | 'manual' | 'disabled' | 'unavailable';
};

export type LyricsQuery = { title: string; artist: string; album: string; duration: number };
export type LyricsCandidate = LyricsQuery & {
  id?: number;
  document: LyricsDocument;
  score: number;
  confidence: 'high' | 'medium' | 'low';
};
