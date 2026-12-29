const { defineMusicProvider } = require('@yeongdumusic/provider-sdk');

module.exports = defineMusicProvider({
  id: 'example.js-template',
  name: 'My JS Music Provider',
  version: '1.0.0',
  capabilities: {
    connect: true,
    songs: true,
    streaming: true,
  },
  async checkConnection(context) {
    const baseUrl = String(context.settings.get('baseUrl') || '').replace(/\/+$/, '');
    const res = await context.http.request({ url: `${baseUrl}/api/health` });
    return { connected: res.ok, accountScope: baseUrl };
  },
  async getSongs(context, options) {
    const baseUrl = String(context.settings.get('baseUrl') || '').replace(/\/+$/, '');
    const res = await context.http.request({
      url: `${baseUrl}/api/songs`,
      query: { offset: options.offset, limit: options.limit },
    });
    return {
      items: (res.data.items || []).map((item) => ({
        id: String(item.id),
        title: String(item.title),
        artist: String(item.artist || 'Unknown Artist'),
        album: String(item.album || 'Singles'),
        duration: Number(item.duration || 0),
      })),
      total: Number(res.data.total || 0),
    };
  },
  async getPlaybackSource(context, songId) {
    const baseUrl = String(context.settings.get('baseUrl') || '').replace(/\/+$/, '');
    return {
      kind: 'direct-audio',
      uri: `${baseUrl}/api/songs/${encodeURIComponent(songId)}/stream`,
    };
  },
});
