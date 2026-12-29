import type { Song } from '@/types/music';

export const isNasSong = (song: Song): song is Extract<Song, { source?: 'nas' }> =>
  song.source === undefined || song.source === 'nas';
export const isCloudSong = (
  song: Song,
): song is Extract<Song, { source: 'drive' | 's3' | 'mybox' }> =>
  song.source === 'drive' || song.source === 's3' || song.source === 'mybox';
export const AUDIO_EXTENSION = /\.(mp3|m4a|flac|wav|aac|ogg|opus|aif|aiff|alac)$/i;
export function isAudioFile(name: string): boolean {
  return AUDIO_EXTENSION.test(name);
}
export const musicSourceLabels = {
  all: '전체 음악',
  nas: 'NAS 음악',
  local: '이 기기 음악',
  drive: 'Google Drive',
  s3: 'S3 (베타)',
  mybox: '네이버 MYBOX',
  jellyfin: 'Jellyfin (베타)',
} as const;

export const isDynamicProviderId = (value: string | undefined): value is `module:${string}` =>
  typeof value === 'string' && value.startsWith('module:');

export const musicSourceIcons = {
  all: 'musical-notes-outline',
  nas: 'server-outline',
  local: 'phone-portrait-outline',
  drive: 'logo-google',
  s3: 'file-tray-stacked-outline',
  mybox: 'cloud-outline',
  jellyfin: 'musical-note-outline',
} as const;

export function fallbackMusicSourceLabel(source: string): string {
  if (source in musicSourceLabels) {
    return musicSourceLabels[source as keyof typeof musicSourceLabels];
  }
  return source.startsWith('module:') ? source.slice('module:'.length) : source;
}

export function fallbackMusicSourceIcon(source: string): string {
  if (source in musicSourceIcons) {
    return musicSourceIcons[source as keyof typeof musicSourceIcons];
  }
  return 'extension-puzzle-outline';
}
