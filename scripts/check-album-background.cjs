const assert = require('node:assert/strict');
const { loadSource } = require('./test-source-loader.cjs');
const rules = loadSource('src/features/settings/player-background-preferences.ts');
const { createAmbientPalette } = loadSource('src/features/playback/artwork-colors.ts');
const artwork = new Map();
const preferences = {
  ...rules.DEFAULT_PLAYER_BACKGROUND_PREFERENCES,
  album: { ...rules.DEFAULT_ALBUM_BACKGROUND, mode: 'dynamic' },
};
let visible = true,
  lowPower = false,
  reduced = false;
let size = { width: 0, height: 0 };
const jsx = (type, props) => ({ type, props });
const { AlbumBackground, useAlbumBackground, useAlbumBackgroundOptions } = loadSource(
  'src/features/library/album-background.tsx',
  {
    react: {
      useMemo: (fn) => fn(),
      useState: () => [
        size,
        (next) => {
          size = next;
        },
      ],
    },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { StyleSheet: { absoluteFill: {} }, View: 'View' },
    'expo-linear-gradient': { LinearGradient: 'Gradient' },
    'react-native-reanimated': { useReducedMotion: () => reduced },
    '@/features/playback/ambient-background-layer': { AmbientBackgroundLayer: 'Layer' },
    '@/features/playback/use-playback-visibility': { usePlaybackVisibility: () => visible },
    '@/services/playback/use-low-power-mode': { useLowPowerMode: (enabled) => enabled && lowPower },
    '@/services/artwork/palette': { cachedBackground: (key) => artwork.get(key) },
    '@/stores/player-background-preferences': {
      usePlayerBackgroundPreferences: (select) => select({ preferences }),
    },
  },
);
const viewed = { ambient: createAmbientPalette('#CC4400', '#994422'), artworkUri: 'file:///A' };
artwork.set('A', viewed);
function render(split = false, covered = false) {
  return AlbumBackground({
    ...useAlbumBackground('A'),
    options: useAlbumBackgroundOptions(),
    split,
    covered,
    theme: '#FFFFFF',
    paneWidth: 320,
    maxWidth: 1080,
  });
}
function layer(split = false, covered = false) {
  return render(split, covered).props.children.props.children[0].props;
}
assert.equal(useAlbumBackground('missing').ambient, null);
assert.equal(useAlbumBackground(undefined).ambient, null);
for (const [width, height] of [
  [375, 812],
  [640, 480],
  [840, 1200],
  [1230, 800],
  [1800, 950],
]) {
  const split = width >= 720;
  const tree = render(split);
  assert.equal(tree.props.pointerEvents, 'none');
  tree.props.onLayout({ nativeEvent: { layout: { width, height } } });
  const props = layer(split);
  assert.equal(props.width, width);
  assert.equal(props.height, height);
  assert.equal(props.artworkUri, viewed.artworkUri);
  if (split) {
    const stops = render(true).props.children.props.children[1].props.locations;
    assert(stops.every((stop, index) => !index || stop > stops[index - 1]));
  }
}
artwork.set('B', { ambient: createAmbientPalette('#3434CC', '#223388'), artworkUri: 'file:///B' });
assert.equal(layer().ambient, viewed.ambient);
assert(layer().animateMotion);
visible = false;
assert(!layer().animateMotion);
visible = true;
lowPower = true;
assert(!layer().animateMotion);
lowPower = false;
reduced = true;
assert(!layer().animateMotion);
reduced = false;
assert(!layer(false, true).animateMotion);
preferences.album.mode = 'blur';
assert(layer().blurOnly);
assert(!layer().animateMotion);
preferences.album.linked = true;
assert(layer().animateMotion);
assert.equal(layer().artworkUri, viewed.artworkUri);
preferences.album.linked = false;
assert(layer().blurOnly);
console.log(
  'PASS album-only artwork, measured detail size, split gradients, motion gates, linking and blur (mocked rendering)',
);
