'use strict';

const http = require('node:http');

function createAdapterServer(tracks = []) {
  return http.createServer((req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    const sendJson = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(body));
    };

    if (url.pathname === '/ydmodule/v1/health') {
      sendJson(200, {
        protocolVersion: '1',
        sdkVersion: '1.0.0',
        providerId: 'yeongdu.example.external-adapter',
        name: 'Example External Adapter',
        version: '1.0.0',
        capabilities: {
          connect: true,
          songs: true,
          search: true,
          playlists: true,
          streaming: true,
        },
        accountScope: 'adapter-demo',
        serverVersion: '1.0.0',
      });
      return;
    }

    if (url.pathname === '/ydmodule/v1/songs') {
      const offset = Number(url.searchParams.get('offset') || 0);
      const limit = Number(url.searchParams.get('limit') || 100);
      const slice = tracks.slice(offset, offset + limit);
      sendJson(200, {
        items: slice,
        total: tracks.length,
        hasMore: offset + slice.length < tracks.length,
      });
      return;
    }

    if (url.pathname === '/ydmodule/v1/search') {
      const q = (url.searchParams.get('q') || '').toLowerCase();
      const matched = tracks.filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          t.artist.toLowerCase().includes(q) ||
          t.album.toLowerCase().includes(q),
      );
      sendJson(200, { items: matched, total: matched.length, hasMore: false });
      return;
    }

    const playbackMatch = /^\/ydmodule\/v1\/songs\/([^/]+)\/playback$/.exec(url.pathname);
    if (playbackMatch) {
      const songId = decodeURIComponent(playbackMatch[1]);
      const found = tracks.find((t) => t.id === songId);
      if (!found) {
        sendJson(404, { code: 'NOT_FOUND', message: '곡을 찾을 수 없습니다.' });
        return;
      }
      sendJson(200, {
        kind: 'direct-audio',
        uri: found.streamUrl,
      });
      return;
    }

    sendJson(404, { code: 'NOT_FOUND', message: '지원하지 않는 엔드포인트입니다.' });
  });
}

if (require.main === module) {
  const port = Number(process.env.PORT || 4200);
  const server = createAdapterServer([
    {
      id: 'adapter-1',
      title: 'Adapter Sample Track',
      artist: 'Yeongdu',
      album: 'SDK Demos',
      duration: 4,
      streamUrl: `http://127.0.0.1:${port}/audio.wav`,
    },
  ]);
  server.listen(port, '127.0.0.1', () => {
    console.log(`YeongduMusic external adapter listening on http://127.0.0.1:${port}`);
  });
}

module.exports = { createAdapterServer };
