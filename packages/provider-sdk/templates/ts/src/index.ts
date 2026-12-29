import { defineMusicProvider } from '@yeongdumusic/provider-sdk';

export default defineMusicProvider({
  id: 'example.ts-template',
  name: 'My TS Music Provider',
  version: '1.0.0',
  capabilities: {
    connect: true,
    songs: true,
    streaming: true,
  },
  async checkConnection(context) {
    const baseUrl = String(context.settings.get('baseUrl') ?? '').replace(/\/+$/, '');
    const res = await context.http.request({ url: `${baseUrl}/api/health` });
    return { connected: res.ok, accountScope: baseUrl };
  },
  async getSongs(context, options) {
    const baseUrl = String(context.settings.get('baseUrl') ?? '').replace(/\/+$/, '');
    const res = await context.http.request<{
      items?: { id: string; title: string; artist?: string; album?: string; duration?: number }[];
      total?: number;
    }>({
      url: `${baseUrl}/api/songs`,
      query: { offset: options.offset, limit: options.limit },
    });
    const items = (res.data.items ?? []).map((item) => ({
      id: String(item.id),
      title: String(item.title),
      artist: String(item.artist ?? 'Unknown Artist'),
      album: String(item.album ?? 'Singles'),
      duration: Number(item.duration ?? 0),
    }));
    return { items, total: Number(res.data.total ?? items.length) };
  },
  async getPlaybackSource(context, songId) {
    const baseUrl = String(context.settings.get('baseUrl') ?? '').replace(/\/+$/, '');
    return {
      kind: 'direct-audio',
      uri: `${baseUrl}/api/songs/${encodeURIComponent(songId)}/stream`,
    };
  },
});
