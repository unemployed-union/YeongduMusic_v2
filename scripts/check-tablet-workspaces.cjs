/* global __dirname */
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), ts = require('typescript');
const root = path.join(__dirname, '..');
function read(file, modules = {}) {
  modules = { './ios-system-settings': { isIosSystemSettingsAvailable: false }, ...modules };
  const exports = {}, code = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  new Function('require', 'exports', code)(name => { assert(name in modules, name); return modules[name]; }, exports);
  return exports;
}
const nodes = tree => Array.isArray(tree) ? tree.flatMap(nodes) : tree && typeof tree === 'object' ? [tree, ...nodes(tree.props?.children)] : [];
const jsx = (type, props, key) => ({ type, props, key });
const geometry = read('src/theme/layout.ts');
const navigation = read('src/features/settings/settings-navigation.ts', { '@/theme/layout': geometry });
let dimensions = { width: 1280, height: 800, fontScale: 1 }, extras = false, focused = true;
const calls = [], backHandlers = [], colors = { background: '#111111', surface: '#222222', text: '#FFFFFF', muted: '#999999', tint: '#FF5C80', separator: '#333333', rowPressed: '#FFFFFF0A', rowSelected: '#FFFFFF14' };
const base = {
  './settings-menu-layout': { settingsMenuStyles: { row: {}, icon: {} }, useSettingsMenuIconStyle: () => ({}) },
  '@/theme/liquid-glass': { useLiquidGlass: () => ({ supported: false, enabled: false, reduceTransparency: false }) },
  '@/components/glass-controls': { glassControlStyles: { button: {}, segments: {}, segment: {} } },
  '@/features/library/library-segments': { LibrarySegments: 'LibrarySegments' },
  '@/components/glass-backdrop': { GlassBackdrop: 'GlassBackdrop' },
  './glass-backdrop': { GlassBackdrop: 'GlassBackdrop' },
  'react/jsx-runtime': { jsx, jsxs: jsx }, '@/theme/layout': geometry,
  'react-native': {
    Platform: { OS: 'android' },
    View: 'View',
    Pressable: 'Button',
    ScrollView: 'Scroll',
    StyleSheet: { create: value => value, hairlineWidth: 1 },
    useWindowDimensions: () => dimensions,
    BackHandler: {
      addEventListener: (event, handler) => {
        if (event === 'hardwareBackPress') backHandlers.push(handler);
        return { remove: () => { const idx = backHandlers.indexOf(handler); if (idx >= 0) backHandlers.splice(idx, 1); } };
      },
    },
  },
  '@expo/vector-icons/Ionicons': { __esModule: true, default: 'Icon' }, '@/components/text': { Text: 'Text' },
  '@/theme/tokens': { useColors: () => colors }, '@/services/haptics': { playHaptic() {} },
  'react-native-safe-area-context': { useSafeAreaInsets: () => ({ left: 0, right: 0, bottom: 20, top: 24 }) },
  'expo-router': {
    router: {
      navigate: href => calls.push(['navigate', href]),
      replace: href => calls.push(['replace', href]),
      back: () => calls.push(['back']),
      canGoBack: () => true,
    },
    useIsFocused: () => focused,
  },
  '@/components/sidebar-header': { SidebarHeader: 'SidebarHeader' },
  '@/components/content-title-bar': { ContentTitleBar: 'ContentTitleBar' },
  '@/components/content-transition': { ContentTransition: 'ContentTransition' },
  '@/components/tablet-sidebar': { TabletSidebar: 'TabletSidebar', SidebarAppNavigation: 'SidebarAppNavigation' },
};
for (const [width, height, expanded] of [[390, 844, false], [540, 900, false], [768, 1024, true], [1280, 800, true], [844, 390, false]]) {
  const result = geometry.workspaceLayout(width, height);
  assert.equal(result.expanded, expanded);
  assert.equal(result.sidebarWidth + result.contentWidth, width);
  if (expanded) assert(result.contentWidth >= 480);
}
assert.equal(geometry.workspaceLayout(900, 800, 2).expanded, false, 'Large text gets the full reading width');
assert.deepEqual(geometry.settingsLayout(1032), {
  frameMaxWidth: 840,
  readingMaxWidth: 840,
  availableWidth: 840,
  horizontalPadding: 22,
  sectionGap: 24,
  columns: 1,
});
assert.equal(geometry.settingsLayout(540).availableWidth, 540, 'Narrow detail panes shrink naturally below maxWidth');
assert.deepEqual(geometry.SETTINGS_CONTENT_FRAME, {
  width: '100%',
  maxWidth: 840,
  alignSelf: 'center',
  paddingHorizontal: 22,
});

const tabInfo = read('src/features/settings/tablet-tab-navigation.ts').tabletTabInfo;
assert.equal(tabInfo({ name: '(library)', state: { index: 0, routes: [{ name: 'index' }] } }).isDetail, false);
assert.equal(tabInfo({ name: '(playlists)', state: { index: 0, routes: [{ name: 'playlists/index' }] } }).isDetail, false);
assert.equal(tabInfo({ name: 'search', state: { index: 0, routes: [{ name: 'index' }] } }).isDetail, false);
assert.equal(tabInfo({ name: '(library)', state: { index: 0, routes: [{ name: 'album/[id]' }] } }).isDetail, true);
assert.equal(tabInfo({ name: '(library)', state: { index: 0, routes: [{ name: 'artist/[id]' }] } }).isDetail, true);
assert.equal(tabInfo({ name: '(library)', state: { index: 0, routes: [{ name: 'favorites' }] } }).isDetail, true);
assert.equal(tabInfo({ name: '(playlists)', state: { index: 0, routes: [{ name: 'playlists/[id]' }] } }).isDetail, true);

const sidebarHeader = read('src/components/sidebar-header.tsx', { ...base, './text': { Text: 'Text' }, './glass-backdrop': { GlassBackdrop: 'GlassBackdrop' } });
assert.equal(sidebarHeader.resolveAppBrandName('ko-KR'), '영두뮤직');
assert.equal(sidebarHeader.resolveAppBrandName(undefined), '영두뮤직');
assert.equal(sidebarHeader.resolveAppBrandName('en-US'), 'YeongduMusic');
const brandHeaderTree = sidebarHeader.SidebarHeader({ showBack: false });
assert.equal(nodes(brandHeaderTree).filter(node => node.type === 'Button').length, 0, 'Root sidebar header shows non-interactive brand name');
assert(nodes(brandHeaderTree).some(node => node.type === 'Text' && node.props.accessibilityRole === 'header'), 'Brand header uses header accessibility role');
const backHeaderTree = sidebarHeader.SidebarHeader({ showBack: true });
assert.equal(nodes(backHeaderTree).find(node => node.type === 'Button').props.accessibilityLabel, '뒤로 가기', 'Detail/settings sidebar header preserves back button');

assert.equal(navigation.normalizeSettingsRouteName('settings/index'), 'settings');
assert.equal(navigation.normalizeSettingsRouteName('settings/modules/index'), 'settings/modules');
assert.equal(navigation.selectedSettingsPath('settings/cloud/google-drive'), 'settings/cloud');
assert.equal(navigation.selectedSettingsPath('settings/modules'), 'settings/modules');
assert.equal(navigation.selectedSettingsPath('settings/modules/index'), 'settings/modules');
assert.equal(navigation.selectedSettingsPath('settings/modules/example.mod'), 'settings/modules');
assert.equal(navigation.selectedSettingsPath('settings/translation'), 'settings/playback');
assert.equal(navigation.isSettingsSubRoute('settings/translation'), true);
assert.equal(navigation.settingsContentMaxWidth('settings/translation'), navigation.settingsContentMaxWidth('settings/about'));
assert.equal(navigation.selectedSettingsPath('settings/lyrics'), 'settings/playback');
assert.equal(navigation.isSettingsSubRoute('settings/lyrics'), true);
assert.equal(navigation.settingsContentMaxWidth('settings/lyrics'), navigation.settingsContentMaxWidth('settings/about'));
assert.equal(navigation.selectedSettingsPath('settings/colors'), 'settings/playback');
assert.equal(navigation.selectedSettingsPath('settings/player-menu'), 'settings/playback');
assert.equal(navigation.selectedSettingsPath('settings/licenses'), 'settings/about');
assert.equal(navigation.selectedSettingsPath('settings/quick-hide-preset'), 'settings/other');
assert.equal(navigation.isSettingsSubRoute('settings/playback'), false);
assert.equal(navigation.isSettingsSubRoute('settings/modules/index'), false);
assert.equal(navigation.isSettingsSubRoute('settings/about'), false);
assert.equal(navigation.isSettingsSubRoute('settings/licenses'), true);
assert.equal(navigation.isSettingsSubRoute('settings/cloud/synology'), true);
assert.equal(navigation.isSettingsSubRoute('settings/colors'), true);
assert.equal(navigation.parentSettingsCategoryPath('settings/licenses'), 'settings/about');
assert.equal(navigation.parentSettingsCategoryPath('settings/cloud/synology'), 'settings/cloud');
assert.equal(navigation.settingsContentMaxWidth('settings/playback'), 840);
assert.equal(navigation.settingsContentMaxWidth('settings/modules'), 840);
assert.equal(navigation.settingsContentMaxWidth('settings/about'), 840);
assert.equal(navigation.settingsContentMaxWidth('settings/backup'), 840);
assert.equal(navigation.settingsContentMaxWidth('settings/colors'), 840);
assert.equal(navigation.settingsContentMaxWidth('settings/licenses'), 840);
assert(!navigation.SETTINGS_NAVIGATION.some(item => item.title === '설정 전체' || item.path === 'settings'), 'Tablet settings registry drops duplicate overview entry');
assert(navigation.SETTINGS_NAVIGATION.some(item => item.title === '보관함 설정' && item.path === 'settings/library'));
assert(navigation.SETTINGS_NAVIGATION.some(item => item.title === '플레이리스트 백업 및 복구' && item.path === 'settings/playlist-backup'));
assert(navigation.SETTINGS_NAVIGATION.some(item => item.title === '확장 모듈' && item.path === 'settings/modules'));
assert(navigation.SETTINGS_NAVIGATION.some(item => item.title === '앱 정보' && item.path === 'settings/about'));

const { useSettingsNavigationState, getInitialTabletSettingsHref } = read('src/features/settings/settings-navigation-state.ts', {
  zustand: {
    create: initializer => {
      let state;
      const set = patch => { state = { ...state, ...(typeof patch === 'function' ? patch(state) : patch) }; };
      const get = () => state;
      state = initializer(set, get);
      const hook = selector => selector ? selector(state) : state;
      hook.getState = get;
      return hook;
    },
  },
  './settings-navigation': navigation,
});
assert.equal(getInitialTabletSettingsHref({ hiddenEnabled: false, iosSystemSettings: false }), '/settings/playback');
useSettingsNavigationState.getState().rememberRoute('settings/licenses');
assert.equal(useSettingsNavigationState.getState().lastCategoryPath, 'settings/about', 'Sub-routes remember their parent category');
assert.equal(getInitialTabletSettingsHref({ hiddenEnabled: false, iosSystemSettings: false }), '/settings/about');
useSettingsNavigationState.getState().rememberRoute('settings/other');
assert.equal(getInitialTabletSettingsHref({ hiddenEnabled: false, iosSystemSettings: false }), '/settings/playback', 'Hidden category falls back when disabled');
assert.equal(getInitialTabletSettingsHref({ hiddenEnabled: true, iosSystemSettings: false }), '/settings/other', 'Hidden category restores when enabled');
useSettingsNavigationState.getState().reset();
assert.equal(getInitialTabletSettingsHref({ hiddenEnabled: false, iosSystemSettings: false }), '/settings/playback');

const { SettingsSidebar } = read('src/features/settings/settings-sidebar.tsx', { ...base, './settings-navigation': navigation });
const sidebarSelections = [], sidebarExits = [];
const settingsSidebarTree = SettingsSidebar({
  width: 248,
  selectedPath: 'settings/playback',
  hiddenEnabled: false,
  iosSystemSettings: false,
  onSelectCategory: path => sidebarSelections.push(path),
  onExitSettings: () => sidebarExits.push(true),
});
assert(!nodes(settingsSidebarTree).some(node => node.type === 'SidebarAppNavigation'), 'Dedicated settings sidebar omits main navigation');
assert(!nodes(settingsSidebarTree).some(node => node.props?.children === '설정 전체'), 'Dedicated settings sidebar omits overview entry');
assert(nodes(settingsSidebarTree).some(node => node.type === 'Text' && node.props.accessibilityRole === 'header' && node.props.children === '설정'), 'Settings sidebar displays its own header title');
assert.deepEqual(
  nodes(settingsSidebarTree).filter(node => node.type === 'Text' && node.props.accessibilityRole === 'header').map(node => node.props.children),
  ['설정', '연결', '앱 설정', '백업 및 복구', '정보'],
  'Settings sidebar renders title and grouped headings',
);
nodes(settingsSidebarTree).find(node => node.type === 'Button' && node.props.accessibilityLabel === '설정 닫기').props.onPress();
assert.equal(sidebarExits.length, 1);

const effectHooks = { useEffect: fn => fn() };
const { SettingsWorkspace } = read('src/features/settings/settings-workspace.tsx', {
  ...base,
  react: effectHooks,
  './settings-navigation': navigation,
  './settings-navigation-state': { useSettingsNavigationState, getInitialTabletSettingsHref },
  './settings-sidebar': { SettingsSidebar },
  '@/stores/hidden-feature-access': { useHiddenFeatureAccess: select => select({ ready: true, enabled: extras }) },
});
const content = { type: 'StatefulSettings', props: {} };
const exited = [];
const renderWorkspace = (routeName, previousRouteName) => SettingsWorkspace({
  routeName,
  previousRouteName,
  onExitSettings: () => exited.push(routeName),
  children: content,
});
calls.length = 0;
backHandlers.length = 0;
let tree = renderWorkspace('settings');
assert.deepEqual(calls.at(-1), ['replace', '/settings/playback'], 'Expanded tablet redirects overview route to default category');
calls.length = 0;
backHandlers.length = 0;
tree = renderWorkspace('settings/colors', 'settings/playback');
assert.equal(nodes(tree).filter(node => node.type === 'SidebarAppNavigation').length, 0, 'Settings workspace contains no main app sidebar navigation');
assert.equal(tree.props.children[1].type, 'ContentTransition');
assert.equal(tree.props.children[1].props.enabled, true);
assert.equal(tree.props.children[1].props.children[1], content, 'The detail screen keeps a fixed child position');
assert.equal(tree.props.children[1].props.children[0].props.title, '색상 설정');
assert.equal(tree.props.children[1].props.children[0].props.maxWidth, 840, 'All settings detail titles share the reference reading width');
assert.equal(typeof tree.props.children[1].props.children[0].props.onBack, 'function', 'Sub-routes expose a detail back button');
assert.equal(backHandlers.at(-1)(), false, 'Android hardware back pops sub-route to parent category first');
tree.props.children[1].props.children[0].props.onBack();
assert.deepEqual(calls.at(-1), ['back'], 'Detail back button pops sub-route cleanly');
calls.length = 0;
backHandlers.length = 0;
tree = renderWorkspace('settings/about', 'settings');
assert.equal(tree.props.children[1].props.children[0].props.maxWidth, 840, 'Single-column detail titles align with reading width');
assert.equal(tree.props.children[1].props.children[0].props.onBack, undefined, 'Top-level category screens omit detail back button');
assert.equal(backHandlers.at(-1)(), true, 'Android hardware back exits settings directly instead of looping to overview');
assert.deepEqual(exited.at(-1), 'settings/about');
assert.equal(renderWorkspace('settings/licenses', 'settings/about').props.children[1].props.children[0].props.maxWidth, 840, 'Open-source licenses share the unified settings title width');
assert(!nodes(tree.props.children[0]).some(node => node.type === 'ContentTitleBar'), 'The title bar belongs only to the content pane');
const renderedSidebar = SettingsSidebar(tree.props.children[0].props);
assert.equal(nodes(renderedSidebar).filter(node => node.type === 'Scroll').length, 1);
let buttons = nodes(renderedSidebar).filter(node => node.type === 'Button');
assert(!buttons.some(node => nodes(node).some(child => child.props?.children === '기타')));
calls.length = 0;
const playbackButton = buttons.find(node => nodes(node).some(child => child.props?.children === '재생 및 화면'));
playbackButton.props.onPress();
assert.deepEqual(calls.at(-1), ['replace', '/settings/playback'], 'Category switching uses replace instead of stacking history');
calls.length = 0;
tree = renderWorkspace('settings/playback', 'settings');
const playbackSidebar = SettingsSidebar(tree.props.children[0].props);
nodes(playbackSidebar).find(node => node.type === 'Button' && node.props.accessibilityState?.selected).props.onPress();
assert.equal(calls.length, 0, 'Selecting the current route does not add history entries');
extras = true;
tree = renderWorkspace('settings/other', 'settings');
assert(nodes(SettingsSidebar(tree.props.children[0].props)).some(node => node.type === 'Button' && nodes(node).some(child => child.props?.children === '기타')));
dimensions = { ...dimensions, width: 540 };
tree = renderWorkspace('settings/colors', 'settings/playback');
assert.equal(tree.props.children[0], false, 'Phone settings hide the tablet sidebar');
assert.equal(nodes(tree).filter(node => node.type === 'Scroll').length, 0);
assert.equal(tree.props.children[1].props.children[1], content, 'Resizing preserves the settings subtree');
assert(!nodes(tree).some(node => node.type === 'ContentTitleBar'), 'Phone settings retain their native header');
assert.equal(tree.props.children[1].props.enabled, false, 'Phone screens retain their native transition');

const childrenApi = { toArray: value => [value].flat(Infinity).filter(Boolean) };
const { SettingsPage } = read('src/features/settings/settings-ui.tsx', { ...base, react: { Children: childrenApi },
  './settings-menu-layout': { useSettingsMenuIconStyle: () => ({}), settingsMenuStyles: {} }, 'react-native-keyboard-controller': { KeyboardAwareScrollView: 'KeyboardScroll' }, '@/components/scroll-edge-fade': { ScrollEdgeFade: 'Fade' },
});
const sections = [1, 2, 3, 4].map(id => ({ type: 'Section', props: { id } }));
dimensions = { ...dimensions, width: 1280 };
tree = SettingsPage({ overview: true, children: sections });
assert(!nodes(tree).some(node => node.props?.style?.flexDirection === 'row' && node.props?.style?.gap === 24), 'Unified tablet settings use a single centered column');
let scrollView = nodes(tree).find(node => node.type === 'KeyboardScroll');
assert.equal(scrollView.props.contentContainerStyle[0].maxWidth, 840);
assert.equal(scrollView.props.contentContainerStyle[0].alignSelf, 'center');
assert.equal(scrollView.props.contentContainerStyle[0].paddingHorizontal, 22);
assert.deepEqual(nodes(tree).filter(node => node.type === 'Section').map(node => node.props.id), [1, 2, 3, 4]);
dimensions = { ...dimensions, width: 540, height: 900 };
tree = SettingsPage({ children: sections });
scrollView = nodes(tree).find(node => node.type === 'KeyboardScroll');
assert.equal(scrollView.props.contentContainerStyle[0].maxWidth, 840, 'Phone settings retain reading maxWidth');

const { LicensesSettings } = read('src/features/settings/licenses-settings.tsx', {
  ...base,
  react: { useMemo: fn => fn(), useState: initial => [initial, () => {}] },
  'react-native': { ...base['react-native'], FlatList: 'FlatList' },
  '@/components/text-input': { TextInput: 'TextInput' },
  '@/components/scroll-edge-fade': { ScrollEdgeFade: 'Fade' },
  '@/assets/legal/notices.json': { entries: [], texts: {} },
});
const licensesTree = LicensesSettings();
const licensesSearch = licensesTree.props.children[0];
assert.equal(licensesSearch.props.style.maxWidth, 840, 'License search shares the reference content maxWidth');
assert.equal(licensesSearch.props.style.alignSelf, 'center');
assert.equal(licensesSearch.props.style.paddingHorizontal, 22);
const licensesList = nodes(licensesTree).find(node => node.type === 'FlatList');
assert.equal(licensesList.props.contentContainerStyle[0].maxWidth, 840, 'License list shares the reference content maxWidth');
assert.equal(licensesList.props.contentContainerStyle[0].alignSelf, 'center');
assert.equal(licensesList.props.contentContainerStyle[0].paddingHorizontal, 22);

const sourceDefinitions = read('src/services/music-source.ts'), menuRules = read('src/features/settings/menu-layout.ts');
let source = 'nas', selectedTab;
let visibleSources = ['all', 'nas', 'local'];
const { LibrarySidebar } = read('src/features/library/library-sidebar.tsx', { ...base,
  '@/services/music-source': sourceDefinitions, '@/features/settings/menu-layout': menuRules,
  '@/stores/local-music': { useLocalMusicStore: select => select({ source, setSource: value => { source = value; } }) },
  './use-music-sources': { useMusicSources: () => visibleSources },
});
const sidebarProps = { tabs: ['artists', 'songs', 'favorites'], selected: 'songs', width: 248, onSelect: value => { selectedTab = value; } };
tree = LibrarySidebar(sidebarProps);
assert.equal(tree.props.showSettings, false, 'The library settings action moves to the title bar');
assert.deepEqual(nodes(tree).filter(node => node.props?.accessibilityRole === 'tab').map(node => nodes(node).find(child => child.type === 'Text').props.children), ['아티스트', '노래', '좋아요']);
assert.deepEqual(nodes(tree).filter(node => node.props?.accessibilityRole === 'button').map(node => nodes(node).find(child => child.type === 'Text').props.children), ['전체 음악', 'NAS 음악', '이 기기 음악'], 'The tablet hides unconnected sources');
visibleSources = ['all', 'nas', 'local', 'drive']; tree = LibrarySidebar(sidebarProps);
nodes(tree).find(node => node.type === 'Button' && nodes(node).some(child => child.props?.children === 'Google Drive')).props.onPress(); assert.equal(source, 'drive');
nodes(tree).find(node => node.props?.accessibilityRole === 'tab').props.onPress(); assert.equal(selectedTab, 'artists');
tree = LibrarySidebar({ ...sidebarProps, selected: 'favorites' });
assert.equal(nodes(tree).filter(node => node.props?.accessibilityRole === 'button').length, 0, 'Favorites do not pretend to follow source filters');

const slots = []; let cursor = 0;
const hooks = { useMemo: fn => fn(), useEffect() {}, useCallback: fn => fn, useRef: initial => slots[cursor++] ??= { current: initial }, useState: initial => {
  const index = cursor++; if (!(index in slots)) slots[index] = initial;
  return [slots[index], value => { slots[index] = typeof value === 'function' ? value(slots[index]) : value; }];
} };
const enabledQueries = {}, preferences = menuRules.defaultMenuLayout();
const leafNames = { '@/components/native-settings-toolbar': 'NativeSettingsToolbar', '@/components/screen-header': 'ScreenHeader', '@/components/settings-button': 'SettingsButton', '@/features/library/library-sidebar': 'LibrarySidebar', '@/features/library/library-pager': 'LibraryPager', '@/features/library/library-page': 'LibraryPage', '@/features/library/local-music-controls': 'LocalMusicControls', '@/features/library/library-sort-control': 'LibrarySortControl', '@/features/favorites/liked-songs-screen': 'LikedSongsScreen' };
const modules = Object.fromEntries(Object.entries(leafNames).map(([name, component]) => [name, { [component]: component }]));
const Screen = read('src/app/(tabs)/(library)/index.tsx', { ...base, ...modules, react: hooks,
  'expo-router/react-navigation': { useHeaderHeight: () => 0 },
  'react-native-reanimated': { __esModule: true, default: { View: 'AnimatedView' } },
  '@/features/library/use-library-controls': { useLibraryControls: () => ({ selectPage() {} }) },
  '@/features/library/use-refresh-library': { useRefreshLibrary: () => ({ refreshing: false }) },
  '@/features/library/library-load-status': { LibraryLoadStatus: 'LibraryLoadStatus' },
  '@/stores/menu-preferences': { useMenuPreferences: select => select({ layout: preferences }) },
  '@/features/settings/menu-layout': menuRules,
  '@/features/library/queries': Object.fromEntries(['Albums', 'Songs', 'Artists'].map(name => ['use' + name, enabled => { enabledQueries[name] = enabled; return {}; }])),
}).default;
const renderLibrary = () => { cursor = 0; return Screen(); };
dimensions = { width: 1280, height: 800, fontScale: 1 }; tree = renderLibrary();
let pager = nodes(tree).find(node => node.type === 'LibraryPager'); assert.equal(pager.props.width, 984);
assert(pager.props.children.every(page => page.props.width === 984 && page.props.spacious));
nodes(tree).find(node => node.type === 'LibrarySidebar').props.onSelect('songs'); tree = renderLibrary();
assert.deepEqual(enabledQueries, { Albums: false, Songs: true, Artists: false });
assert(!nodes(tree).some(node => node.type === 'ScreenHeader'), 'The phone header stays hidden on tablets');
const libraryRow = tree.props.children[1], libraryTransition = libraryRow.props.children[1], libraryPane = libraryTransition.props.children;
assert.equal(libraryTransition.type, 'ContentTransition');
assert.equal(libraryTransition.props.enabled, true);
assert.equal(libraryPane.props.style.width, 984);
assert.equal(libraryPane.props.style.alignSelf, 'center');
assert.equal(libraryPane.props.children[0].type, 'ContentTitleBar');
assert.equal(libraryPane.props.children[0].props.title, '보관함');
assert.equal(libraryPane.props.children[0].props.action.type, 'SettingsButton');
assert.equal(libraryPane.props.children[1].type, 'LocalMusicControls', 'Import, connections and sort appear immediately below the title');
assert.equal(libraryPane.props.children[1].props.menuLabel, '가져오기·연결');
assert(!nodes(libraryPane).some(node => node.type === 'LibrarySidebar'), 'Library title bars do not span the sidebar');
assert(!nodes(tree).some(node => node.type === 'AnimatedView'), 'Horizontal library tabs are unmounted on tablets');
const sort = nodes(tree).find(node => node.type === 'LocalMusicControls').props.sortControl;
sort.props.onChange('descending');

dimensions = { width: 1920, height: 1080, fontScale: 1 }; tree = renderLibrary();
assert.equal(nodes(tree).find(node => node.type === 'LibraryPager').props.width, 1112, 'Wide tablets cap and center the library instead of stretching cards edge to edge');
dimensions = { width: 540, height: 900, fontScale: 1 }; tree = renderLibrary();
pager = nodes(tree).find(node => node.type === 'LibraryPager'); assert.equal(pager.props.width, 540);
assert(pager.props.children.every(page => !page.props.spacious));
assert(!nodes(tree).some(node => node.type === 'LibrarySidebar'));
assert.equal(pager.props.children.find(page => page.props.tab === 'songs').props.active, true);
assert.equal(nodes(tree).find(node => node.type === 'LocalMusicControls').props.sortControl.props.order, 'descending');
console.log('PASS: responsive library/settings sidebars, pane widths, source filters, favorite scope, hidden menu protection, nested route selection, card columns and selection/sort retention across resizing. Native rendering is mocked.');
