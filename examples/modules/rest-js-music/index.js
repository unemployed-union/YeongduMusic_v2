const { defineMusicProvider } = require('@yeongdumusic/provider-sdk');

function mapTrack(track, baseUrl) {
  let year;
  if (track.releasedAt) {
    const parsed = new Date(track.releasedAt);
    if (!Number.isNaN(parsed.getTime())) {
      year = parsed.getUTCFullYear();
    }
  }
  const coverUrl = track.coverPath
    ? new URL(track.coverPath, baseUrl.endsWith('/') ? baseUrl : baseUrl + '/').toString()
    : undefined;
  return {
    id: String(track.id),
    title: String(track.title),
    artist: String(track.artistName || 'Unknown'),
    album: String(track.albumTitle || 'Singles'),
    duration: Number(track.durationMs || 0) / 1000,
    ...(year !== undefined ? { year } : {}),
    ...(coverUrl ? { artworkUrl: coverUrl } : {}),
  };
}

module.exports = defineMusicProvider({
  id: 'yeongdu.example.rest-js',
  name: 'Example REST (JS)',
  version: '1.0.0',
  capabilities: {
    connect: true,
    songs: true,
    search: true,
    playlists: true,
    streaming: true,
  },
  async checkConnection(context) {
    const baseUrl = String(context.settings.get('baseUrl') || '').replace(/\/+$/, '');
    const res = await context.http.request({ url: baseUrl + '/api/health' });
    return { connected: res.ok, accountScope: baseUrl };
  },
  async getSongs(context, options) {
    const baseUrl = String(context.settings.get('baseUrl') || '').replace(/\/+$/, '');
    const res = await context.http.request({
      url: baseUrl + '/api/songs',
      query: { offset: options.offset, limit: options.limit },
    });
    const items = (res.data.tracks || []).map((track) => mapTrack(track, baseUrl));
    return { items, total: Number(res.data.total || items.length) };
  },
  async search(context, query) {
    const baseUrl = String(context.settings.get('baseUrl') || '').replace(/\/+$/, '');
    const res = await context.http.request({
      url: baseUrl + '/api/search',
      query: { q: query },
    });
    const items = (res.data.tracks || []).map((track) => mapTrack(track, baseUrl));
    return { items, total: Number(res.data.total || items.length) };
  },
  async getPlaybackSource(context, songId) {
    const baseUrl = String(context.settings.get('baseUrl') || '').replace(/\/+$/, '');
    return {
      kind: 'direct-audio',
      uri: baseUrl + '/api/stream/' + encodeURIComponent(songId) + '.wav',
    };
  },
});
