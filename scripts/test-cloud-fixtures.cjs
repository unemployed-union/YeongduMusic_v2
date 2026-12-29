/* Shared native-free dependencies for regressions without device connections. */
/* global __dirname */
const fs = require('node:fs'),
  path = require('node:path'),
  ts = require('typescript');
const root = path.resolve(__dirname, '..');
function read(file, globals, dependencies = {}) {
  const code = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  new Function('require', 'exports', ...Object.keys(globals), code)(
    (name) => {
      if (name in dependencies) return dependencies[name];
      throw Error('Unexpected shared dependency ' + name);
    },
    exports,
    ...Object.values(globals),
  );
  return exports;
}
exports.cloudFixtures = (globals = {}, dependencies = {}) => {
  const state = {
    ready: true,
    busy: false,
    loading: false,
    scanned: 0,
    connection: null,
    songs: [],
    error: null,
    generation: 0,
    bootstrap: async () => {},
    refresh: async () => {},
    cancel: () => {},
  };
  const useS3Store = (select) => (select ? select(state) : state);
  useS3Store.getState = () => state;
  useS3Store.subscribe = () => () => {};
  const mybox = { ...state };
  const documents = {
    ready: true,
    busy: false,
    revision: 0,
    documents: [],
    songs: [],
    error: null,
    message: null,
    load: async () => {},
    add: async () => {},
    remove: async () => {},
  };
  const useDriveDocumentsStore = (select) => (select ? select(documents) : documents);
  useDriveDocumentsStore.getState = () => documents;
  useDriveDocumentsStore.subscribe = () => () => {};
  const useMyboxStore = (select) => (select ? select(mybox) : mybox);
  useMyboxStore.getState = () => mybox;
  useMyboxStore.subscribe = () => () => {};
  const metadata = { ready: true, patches: {}, load: async () => {} };
  const useSongMetadataStore = (select) => (select ? select(metadata) : metadata);
  useSongMetadataStore.getState = () => metadata;
  useSongMetadataStore.subscribe = () => () => {};
  const shared = {
    '@/stores/s3': { useS3Store },
    '@/stores/mybox': { useMyboxStore },
    '@/stores/drive-documents': { useDriveDocumentsStore },
    ...dependencies,
  };
  const appearanceRules = read('src/theme/appearance.ts', globals);
  const appearance = {
    preferences: { ...appearanceRules.DEFAULT_APPEARANCE },
    ready: true,
    loading: false,
    saving: false,
    loadError: false,
    error: null,
    load: async () => {},
    restore: async (preferences) => {
      appearance.preferences = appearanceRules.parseAppearance(preferences);
    },
  };
  const useAppearancePreferences = (select) => (select ? select(appearance) : appearance);
  useAppearancePreferences.getState = () => appearance;
  const favorites = {
    songs: {},
    ready: true,
    loading: false,
    loadError: false,
    error: null,
    load: async () => {},
    setLiked: async () => {},
  };
  const useFavoritesStore = (select) => (select ? select(favorites) : favorites);
  useFavoritesStore.getState = () => favorites;
  const blurRules = read('src/features/settings/blur-preferences.ts', globals);
  const blur = {
    ...blurRules.parseBlurPreferences(true),
    ready: true,
    loading: false,
    saving: false,
    loadError: false,
    error: null,
    load: async () => {},
    setEnabled: async (enabled) => {
      blur.enabled = enabled;
    },
    restore: async (preferences) =>
      Object.assign(blur, blurRules.parseBlurPreferences(preferences)),
  };
  const useBlurPreferences = (select) => (select ? select(blur) : blur);
  useBlurPreferences.getState = () => blur;
  const artwork = { ready: true, patches: {}, baseUri: 'file:///artwork/', load: async () => {} };
  const theme = {
    mode: 'auto',
    ready: true,
    loading: false,
    saving: false,
    error: null,
    load: async () => {},
    setMode: async (mode) => {
      theme.mode = mode;
    },
  };
  const useThemePreferences = (select) => (select ? select(theme) : theme);
  useThemePreferences.getState = () => theme;
  useThemePreferences.subscribe = () => () => {};
  const themeRules = read('src/theme/mode.ts', globals);
  const detailRules = read('src/features/library/detail-preferences.ts', globals);
  const hapticRules = read('src/features/haptics/preferences.ts', globals);
  const favoriteDisplayRules = read('src/features/favorites/display-preferences.ts', globals);
  const favoriteDisplay = {
    preferences: { ...favoriteDisplayRules.DEFAULT_FAVORITE_DISPLAY },
    ready: true,
    loading: false,
    saving: false,
    loadError: false,
    error: null,
    load: async () => {},
    restore: async (value) => {
      favoriteDisplay.preferences = favoriteDisplayRules.parseFavoriteDisplay(value);
    },
  };
  const useFavoriteDisplayPreferences = (select) =>
    select ? select(favoriteDisplay) : favoriteDisplay;
  useFavoriteDisplayPreferences.getState = () => favoriteDisplay;
  const details = {
    preferences: { ...detailRules.DEFAULT_DETAIL_PREFERENCES },
    ready: true,
    loading: false,
    saving: false,
    loadError: false,
    error: null,
    load: async () => {},
    restore: async (value) => {
      details.preferences = detailRules.parseDetailPreferences(value);
    },
  };
  const useLibraryDetailPreferences = (select) => (select ? select(details) : details);
  const playbackPreferences = { ready: true, loading: false, saving: false, loadError: false, error: null, playOnSeek: false, load: async () => {},
    setPlayOnSeek: async enabled => { playbackPreferences.playOnSeek = enabled; } };
  const usePlaybackPreferences = select => select ? select(playbackPreferences) : playbackPreferences;
  usePlaybackPreferences.getState = () => playbackPreferences;
  shared['@/stores/playback-preferences'] = dependencies['@/stores/playback-preferences'] ?? { usePlaybackPreferences };
  shared['@/stores/playback-preferences'] = dependencies['@/stores/playback-preferences'] ?? { usePlaybackPreferences };
  useLibraryDetailPreferences.getState = () => details;
  useLibraryDetailPreferences.subscribe = () => () => {};
  const useSongArtworkStore = (select) => (select ? select(artwork) : artwork);
  useSongArtworkStore.getState = () => artwork;
  useSongArtworkStore.subscribe = () => () => {};
  const artworkRules = read('src/features/artwork/rules.ts', globals, {
    '@/features/metadata/rules': read('src/features/metadata/rules.ts', globals),
    '@/features/library/album-library': read('src/features/library/album-library.ts', globals),
  });
  const resultHelpers = read('src/features/library/library-result.ts', globals);
  const sourceLoader = require('./test-source-loader.cjs').loadSource;
  const nativeBoundaries = {
    ...dependencies,
    'react-native': {
      ...dependencies['react-native'],
      Platform: dependencies['react-native']?.Platform ?? { OS: 'android' },
    },
  };
  const modules = {
    ...(dependencies['@/services/google-drive/picker'] ? {
      '@/services/google-drive/library': sourceLoader('src/services/google-drive/library.ts', nativeBoundaries, globals),
      '@/services/playback/metadata': sourceLoader('src/services/playback/metadata.ts', nativeBoundaries, globals),
      '@/services/google-drive/session': sourceLoader('src/services/google-drive/session.ts', nativeBoundaries, globals),
    } : {}),
    './queue': sourceLoader('src/services/playback/queue.ts', nativeBoundaries, globals),
    './section-repeat-controller': dependencies['@/stores/playback']
      ? sourceLoader(
          'src/services/playback/section-repeat-controller.ts',
          nativeBoundaries,
          globals,
        )
      : {},
    '@/services/preferences/storage': sourceLoader(
      'src/services/preferences/storage.ts',
      nativeBoundaries,
      globals,
    ),
    '@/services/async/serial-queue': sourceLoader(
      'src/services/async/serial-queue.ts',
      nativeBoundaries,
      globals,
    ),
    '@/services/google-drive/connection-tasks': sourceLoader(
      'src/services/google-drive/connection-tasks.ts',
      nativeBoundaries,
      globals,
    ),
    '@/services/google-drive/auth': sourceLoader(
      'src/services/google-drive/auth.ts',
      nativeBoundaries,
      globals,
    ),
    '@/services/google-drive/scopes': sourceLoader(
      'src/services/google-drive/scopes.ts',
      nativeBoundaries,
      globals,
    ),
    './scopes': sourceLoader('src/services/google-drive/scopes.ts', nativeBoundaries, globals),
    '@/services/preferences/persistence': sourceLoader(
      'src/services/preferences/persistence.ts',
      nativeBoundaries,
      globals,
    ),
    '@/features/settings/ios-system-settings': {
      isIosSystemSettingsAvailable: false,
      useIosSystemSettingsReady: () => true,
    },
    './ios-system-settings': { isIosSystemSettingsAvailable: false },
    '@/features/settings/ios-system-settings-link': {
      IosSystemSettingsLink: 'IosSystemSettingsLink',
    },
    '@react-native-masked-view/masked-view': { __esModule: true, default: 'MaskedView' },
    'expo-linear-gradient': { LinearGradient: 'LinearGradient' },
    '@/components/playback-glyph': { PlaybackGlyph: 'PlaybackGlyph' },
    '@/features/settings/settings-menu-layout': {
      settingsMenuStyles: { row: {}, icon: {} },
      useSettingsMenuIconStyle: () => ({}),
    },
    './settings-menu-layout': {
      settingsMenuStyles: { row: {}, icon: {} },
      useSettingsMenuIconStyle: () => ({}),
    },
    '@/theme/liquid-glass': {
      useLiquidGlass: () => ({ supported: false, enabled: false, reduceTransparency: false }),
      LiquidGlassProvider: 'LiquidGlassProvider',
    },
    '@/components/glass-backdrop': { GlassBackdrop: 'GlassBackdrop' },
    './glass-backdrop': { GlassBackdrop: 'GlassBackdrop' },
    '@/components/native-tab-frame': { NativeTabFrame: 'NativeTabFrame' },
    '@/components/glass-controls': {
      glassControlStyles: { button: {}, segments: {}, segment: {} },
    },
    '@/stores/drive-documents': { useDriveDocumentsStore },
    '@/features/playback/use-playback-visibility': { usePlaybackVisibility: () => true },
    '@/theme/layout': read('src/theme/layout.ts', globals),
    '@/features/library/library-sidebar': { LibrarySidebar: 'LibrarySidebar' },
    '@/features/library/library-segments': { LibrarySegments: 'LibrarySegments' },
    '@/features/settings/settings-workspace': { SettingsWorkspace: 'SettingsWorkspace' },
    '@/features/settings/settings-sidebar': { SettingsSidebar: 'SettingsSidebar' },
    '@/features/settings/settings-navigation': {
      SETTINGS_GROUPS: [],
      SETTINGS_NAVIGATION: [],
      SETTINGS_NAV_GROUP_LABELS: { connection: '연결', app: '앱 설정', backup: '백업 및 복구', info: '정보' },
      DEFAULT_SETTINGS_CATEGORY_PATH: 'settings/playback',
      normalizeSettingsRouteName: (name) => name || 'settings',
      visibleSettingsCategories: () => [],
      selectedSettingsPath: () => undefined,
      resolveSettingsCategoryPath: () => 'settings/playback',
      isSettingsSubRoute: () => false,
      parentSettingsCategoryPath: () => undefined,
      settingsScreenTitle: () => '설정',
      settingsContentMaxWidth: () => 840,
    },
    '@/features/settings/settings-navigation-state': {
      useSettingsNavigationState: Object.assign(
        (selector) => selector({ lastCategoryPath: 'settings/playback', rememberRoute() {}, reset() {} }),
        { getState: () => ({ lastCategoryPath: 'settings/playback', rememberRoute() {}, reset() {} }) },
      ),
      getInitialTabletSettingsHref: () => '/settings/playback',
    },
    '@/components/tablet-sidebar': {
      TabletSidebar: 'TabletSidebar',
      SidebarAppNavigation: 'SidebarAppNavigation',
    },
    '@/components/sidebar-header': { SidebarHeader: 'SidebarHeader' },
    '@/components/content-title-bar': { ContentTitleBar: 'ContentTitleBar' },
    '@/components/content-transition': { ContentTransition: 'ContentTransition' },
    '@/features/settings/tablet-tab-navigation': read(
      'src/features/settings/tablet-tab-navigation.ts',
      globals,
    ),
    'react-native-safe-area-context': {
      useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
    },
    './use-playback-visibility': { usePlaybackVisibility: () => true },
    '@/stores/appearance-preferences': { useAppearancePreferences },
    '@/theme/appearance': appearanceRules,
    './appearance': appearanceRules,
    '@/theme/use-player-colors': {
      useMiniPlayerColors: () => dependencies['@/theme/tokens']?.useColors?.() ?? {},
      usePlayerAccent: () => appearanceRules.playerAccent(null, ['#111111']),
    },
    '@/components/screen-blur-target': {
      ScreenBlurTargetContext: { Provider: 'ScreenBlurTargetProvider' },
    },
    '@/stores/favorites': { useFavoritesStore },
    '@/stores/blur-preferences': {
      useBlurPreferences,
      useBlurIntensity: (area) => blurRules.blurIntensity(blur, area),
    },
    '@/features/settings/blur-preferences': blurRules,
    './blur-preferences': blurRules,
    '@/features/settings/blur-settings': { BlurSettings: 'BlurSettings' },
    '@/features/playback/seek-playback-settings': { SeekPlaybackSettings: 'SeekPlaybackSettings' },
    '@/stores/playback-preferences': { usePlaybackPreferences },
    '@/stores/favorite-display-preferences': { useFavoriteDisplayPreferences },
    '@/features/favorites/display-preferences': favoriteDisplayRules,
    '@/components/favorite-button': { FavoriteButton: 'FavoriteButton' },
    './favorite-button': { FavoriteButton: 'FavoriteButton' },
    '@/features/favorites/liked-songs-screen': { LikedSongsScreen: 'LikedSongsScreen' },
    './prepare-album-colors': { prepareAlbumColors: async () => {} },
    '@/services/haptics': { playHaptic() {}, prepareHaptics() {} },
    '@/features/haptics/preferences': hapticRules,
    '@/components/text-input': {
      TextInput: dependencies['react-native']?.TextInput ?? 'TextInput',
    },
    '@/stores/song-metadata': { useSongMetadataStore },
    '@/stores/theme-preferences': { useThemePreferences },
    '@/theme/mode': themeRules,
    './mode': themeRules,
    '@/stores/library-detail-preferences': { useLibraryDetailPreferences },
    '@/features/library/detail-preferences': detailRules,
    '@/stores/song-artwork': { useSongArtworkStore },
    '@/features/artwork/rules': artworkRules,
    '../artwork/rules': artworkRules,
    '@/features/metadata/rules': read('src/features/metadata/rules.ts', globals),
    '../metadata/rules': read('src/features/metadata/rules.ts', globals),
    // Older hook fixtures return Query options so they can exercise the real selector.
    // Preserve only those test options; normal Query snapshots use the real result adapter.
    './library-result': {
      libraryResult: (query, options) => {
        const result = resultHelpers.libraryResult(query, options);
        return 'queryKey' in query ? { ...query, ...result } : result;
      },
    },
    './sleep-timer': read('src/services/playback/sleep-timer.ts', globals),
    './section-repeat': read('src/services/playback/section-repeat.ts', globals),
    './playback-rate': read('src/services/playback/playback-rate.ts', globals),
    '@/services/loudness/runtime': {
      normalization: { open: () => 1, close() {}, start() {}, refresh() {} },
    },
    '@/services/loudness/gain': read('src/services/loudness/gain.ts', globals),
    './lossless': read('src/services/playback/lossless.ts', globals),
    ...('expo-file-system/legacy' in dependencies
      ? { './file-copy': read('src/services/local-music/file-copy.ts', globals, dependencies) }
      : {}),
    '@/services/music-source': read('src/services/music-source.ts', globals),
    '@/services/cloud-music/source': read(
      'src/services/cloud-music/source.ts',
      globals,
      dependencies,
    ),
    '@/services/cloud-music/request': read('src/services/cloud-music/request.ts', globals),
    '@/stores/s3': {
      useS3Store,
      s3Source: async () => {
        throw Error('No S3 fixture connected');
      },
    },
    './s3': { useS3Store },
    '@/stores/mybox': { useMyboxStore },
    './mybox': { useMyboxStore },
  };
  const boundaries = { ...modules, ...dependencies };
  boundaries['react-native'] = { ...boundaries['react-native'], Platform: boundaries['react-native']?.Platform ?? { OS: 'web' } };
  boundaries['expo-sqlite'] ??= {};
  boundaries.react = {
    ...boundaries.react,
    useSyncExternalStore:
      boundaries.react?.useSyncExternalStore ?? ((subscribe, snapshot) => snapshot()),
    useEffect: boundaries.react?.useEffect ?? (() => {}),
  };
  const providerModules = require('./test-provider-fixtures.cjs').providerFixtures(
    boundaries,
    globals,
  );
  Object.assign(modules, providerModules);
  Object.assign(boundaries, providerModules);
  modules['@/features/playlists/server-playlists'] = { ServerPlaylists: 'ServerPlaylists' };
  modules['@/services/artwork/source'] = providerModules['@/services/artwork/source'];
  modules['./source'] = providerModules['./source'];
  const localState = { ready: true, songs: [], allSongs: [], source: 'all', load: async () => {} };
  modules['@/stores/local-music'] = dependencies['@/stores/local-music'] ?? {
    useLocalMusicStore: Object.assign((select) => (select ? select(localState) : localState), {
      getState: () => localState,
      subscribe: () => () => {},
    }),
  };
  boundaries['@/stores/local-music'] ??= modules['@/stores/local-music'];
  modules['@/stores/jellyfin'] = dependencies['@/stores/jellyfin'] ?? {
    useJellyfinStore: Object.assign((select) => (select ? select(state) : state), {
      getState: () => state,
      subscribe: () => () => {},
    }),
  };
  const sourceCache = new Map();
  modules['@/services/music-providers/library-policy'] = read('src/services/music-providers/library-policy.ts', globals);
  modules['./use-library-activity'] = { useLibraryActivity: (enabled = true) => enabled };
  modules['@/features/library/use-library-activity'] = modules['./use-library-activity'];
  function lazySource(file) {
    let loaded;
    return new Proxy({}, {
      get: (_, name) => {
        loaded ??= sourceLoader(file, boundaries, globals, sourceCache);
        return loaded[name];
      },
    });
  }
  for (const [name, file] of Object.entries({
    '@/features/startup/use-app-bootstrap': 'src/features/startup/use-app-bootstrap.ts',
    '@/features/startup/use-playback-recovery': 'src/features/startup/use-playback-recovery.ts',
    './refresh-source-libraries': 'src/features/library/refresh-source-libraries.ts',
    './song-library': 'src/features/library/song-library.ts',
    './use-source-libraries': 'src/features/library/use-source-libraries.ts',
    './source-library-selection': 'src/features/library/source-library-selection.ts',
    './load-progress': 'src/features/library/load-progress.ts',
    './nas-library-cache': 'src/features/library/nas-library-cache.ts',
    './refresh-music-library': 'src/features/library/refresh-music-library.ts',
    '@/services/music-providers/library-tasks': 'src/services/music-providers/library-tasks.ts',
    '@/services/music-providers/stored-library-task': 'src/services/music-providers/stored-library-task.ts',
    '@/services/music-providers/nas-library-task': 'src/services/music-providers/nas-library-task.ts',
    '@/services/google-drive/changes': 'src/services/google-drive/changes.ts',
    '@/services/synology/discovery-cache': 'src/services/synology/discovery-cache.ts',
    '@/features/library/use-source-libraries': 'src/features/library/use-source-libraries.ts',
    '@/services/metadata/written-song': 'src/services/metadata/written-song.ts',
    './written-song': 'src/services/metadata/written-song.ts',
    './database': 'src/services/local-music/database.ts',
    './files': 'src/services/local-music/files.ts',
    './metadata-recovery': 'src/services/local-music/metadata-recovery.ts',
    '@/services/async/serial-queue': 'src/services/async/serial-queue.ts',
    '@/services/preferences/secure-slot': 'src/services/preferences/secure-slot.ts',
    '@/services/music-providers/cache': 'src/services/music-providers/cache.ts',
  })) modules[name] = lazySource(file);
  return modules;
};
