const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const react = require('react');
const { loadSource } = require('./test-source-loader.cjs');

const root = path.resolve(__dirname, '..');

// Inspect the actual bundled fonts rather than trusting their filenames.
function readFont(file) {
  const data = fs.readFileSync(path.join(root, 'assets/fonts', file));
  const tables = {};
  for (let index = 0; index < data.readUInt16BE(4); index++) {
    const record = 12 + index * 16;
    tables[data.toString('ascii', record, record + 4)] = data.readUInt32BE(record + 8);
  }
  const cmap = tables.cmap;
  let unicodeMap;
  let bmpMap;
  for (let index = 0; index < data.readUInt16BE(cmap + 2); index++) {
    const offset = cmap + data.readUInt32BE(cmap + 8 + index * 8);
    if (data.readUInt16BE(offset) === 12) {
      unicodeMap = offset;
    }
    if (data.readUInt16BE(offset) === 4) {
      bmpMap = offset;
    }
  }
  assert(unicodeMap || bmpMap, 'Expected a Unicode character map in ' + file);
  const groups = [];
  const groupCount = unicodeMap ? data.readUInt32BE(unicodeMap + 12) : 0;
  for (let index = 0; index < groupCount; index++) {
    const offset = unicodeMap + 16 + index * 12;
    groups.push({ start: data.readUInt32BE(offset), end: data.readUInt32BE(offset + 4), glyph: data.readUInt32BE(offset + 8) });
  }
  function glyph(character) {
    const point = character.codePointAt(0);
    if (unicodeMap) {
      const group = groups.find(item => point >= item.start && point <= item.end);
      return group ? group.glyph + point - group.start : 0;
    }
    const segmentCount = data.readUInt16BE(bmpMap + 6) / 2;
    const endCodes = bmpMap + 14;
    const startCodes = endCodes + 2 * (segmentCount + 1);
    const deltas = startCodes + 2 * segmentCount;
    const offsets = deltas + 2 * segmentCount;
    for (let index = 0; index < segmentCount; index++) {
      const start = data.readUInt16BE(startCodes + 2 * index);
      const end = data.readUInt16BE(endCodes + 2 * index);
      if (point >= start && point <= end) {
        const delta = data.readInt16BE(deltas + 2 * index);
        const offsetAddress = offsets + 2 * index;
        const offset = data.readUInt16BE(offsetAddress);
        if (offset === 0) {
          return (point + delta) & 0xffff;
        }
        const glyphId = data.readUInt16BE(offsetAddress + offset + 2 * (point - start));
        return glyphId === 0 ? 0 : (glyphId + delta) & 0xffff;
      }
    }
    return 0;
  }
  return {
    glyph,
    units: data.readUInt16BE(tables.head + 18),
    weight: data.readUInt16BE(tables['OS/2'] + 4),
    width(character) {
      const metric = Math.min(glyph(character), data.readUInt16BE(tables.hhea + 34) - 1);
      return data.readUInt16BE(tables.hmtx + metric * 4);
    },
  };
}

const originalFont = readFont('PretendardVariable.ttf');
const previousFont = readFont('PretendardJPVariable.ttf');
assert.equal(previousFont.units, originalFont.units);
for (const character of '가나다라마바사아자차카타파하한글ABCabc0123456789') {
  assert(originalFont.glyph(character), 'Retain Korean/Latin coverage: ' + character);
  assert.equal(previousFont.width(character), originalFont.width(character), 'Retain Korean/Latin advance width: ' + character);
}
const fontConfig = require('../app.json').expo.plugins.find(item => Array.isArray(item) && item[0] === 'expo-font')[1];
assert.equal(fontConfig.android.fonts[0].fontFamily, 'Pretendard Variable');
assert.equal(fontConfig.android.fonts[0].path, './assets/fonts/PretendardVariable.ttf');
const faces = { Regular: 400, Medium: 500, Bold: 700, Black: 900 };
assert.deepEqual(
  fontConfig.android.fonts.slice(1),
  Object.keys(faces).map(face => './assets/fonts/ZenKakuGothicNew-' + face + '.ttf'),
);
for (const [face, weight] of Object.entries(faces)) {
  const font = readFont('ZenKakuGothicNew-' + face + '.ttf');
  assert.equal(font.weight, weight);
  for (const character of 'あいうえおアイウエオｶﾀｶﾅ東京日本語髙橋渡邊辻・、。') {
    assert(font.glyph(character), face + ' needs the Japanese glyph ' + character);
  }
  for (const character of 'あアイゃ夜駆残酷天使群青米津玄師') {
    assert(font.glyph(character), face + ' needs the Japanese glyph ' + character);
    assert.equal(font.width(character), font.units, face + ' uses a full-em advance for ' + character);
  }
}
assert.equal(fontConfig.ios?.fonts?.length ?? 0, 0, 'Do not embed custom fonts on iOS');
assert.equal(fontConfig.fonts?.length ?? 0, 0, 'Do not embed shared custom fonts on iOS');
assert(fs.readFileSync(path.join(root, 'plugins/with-android-text-theme.js'), 'utf8').includes('@font/pretendard_variable'));

for (const globals of [{}, { Intl: undefined }]) {
  const { getTextRuns, hasJapaneseContext } = loadSource('src/theme/japanese-text.ts', {}, globals);
  assert(hasJapaneseContext(['宇多田ヒカル', 'First Love']));
  assert(!hasJapaneseContext(['YOASOBI', '群青']));
  assert(!hasJapaneseContext(['アイドル', '아이돌']));
  for (const text of ['한국어 한글', 'First Love 2026', '群青', '米津玄師', '髙橋・渡邊・辻', '2026年12月9日']) {
    assert.deepEqual(getTextRuns(text), [], 'Use the base font without Japanese evidence: ' + text);
  }
  assert.deepEqual(getTextRuns('漢字', 'zh-CN'), []);
  const japanese = text => ({ text, font: 'japanese' });
  const base = text => ({ text, font: 'base' });
  const emoji = text => ({ text, font: 'emoji' });
  for (const text of ['夜に駆ける', '宇多田ヒカル', '残酷な天使のテーゼ', '「夜に駆ける」', 'ｶﾀｶﾅﾊﾟ', 'は\u309A', 'ㇰㇱ']) {
    assert.deepEqual(getTextRuns(text), [japanese(text)]);
  }
  const samples = [
    ['群青', 'ja', [japanese('群青')]],
    ['米津玄師', 'ja-JP', [japanese('米津玄師')]],
    ['髙橋・渡邊・辻\u{E0100}', 'ja', [japanese('髙橋・渡邊・辻\u{E0100}')]],
    ['2026年12月9日', 'ja', [base('2026'), japanese('年'), base('12'), japanese('月'), base('9'), japanese('日')]],
    ['アイドル (아이돌)', undefined, [japanese('アイドル'), base(' (아이돌)')]],
    ['First Love / 宇多田ヒカル', undefined, [base('First Love / '), japanese('宇多田ヒカル')]],
    ['YOASOBI - 夜に駆ける', undefined, [base('YOASOBI - '), japanese('夜に駆ける')]],
    ['오늘도君のことを想う', undefined, [base('오늘도'), japanese('君のことを想う')]],
    ['한국어 韓國 / あした', 'ja', [base('한국어 韓國 / '), japanese('あした')]],
    ['繁體中文。カナ', undefined, [base('繁體中文。'), japanese('カナ')]],
    ['愛を伝えたいだとか ❤️', undefined, [japanese('愛を伝えたいだとか'), base(' '), emoji('❤️')]],
    ['は\u309A\u200C\ncafe\u0301👩🏽‍🎤🇯🇵1️⃣', undefined, [japanese('は\u309A\u200C'), base('\ncafe\u0301'), emoji('👩🏽‍🎤🇯🇵1️⃣')]],
  ];
  for (const [text, locale, expected] of samples) {
    const runs = getTextRuns(text, locale);
    assert.deepEqual(runs, expected);
    assert.equal(runs.map(run => run.text).join(''), text);
    assert.equal(getTextRuns(text, locale), runs, 'Reuse analysis of the same text and locale');
  }
  assert.deepEqual(getTextRuns('群青', undefined, true), [japanese('群青')]);
  assert.deepEqual(getTextRuns('群青 / アイドル', undefined, true), [
    japanese('群青'), base(' / '), japanese('アイドル'),
  ]);
  assert.deepEqual(getTextRuns('米津玄師 · 이 기기 음악', undefined, true), [
    japanese('米津玄師'), base(' · 이 기기 음악'),
  ]);
  assert.deepEqual(getTextRuns('한국어 (韓國)', undefined, true), []);
  assert.deepEqual(getTextRuns('繁體中文', 'zh-Hant', true), []);
}

for (const os of ['android', 'ios', 'web']) {
  const flatten = value => Object.assign({}, ...[value].flat(Infinity).filter(Boolean));
  const native = { Platform: { OS: os }, Text: 'NativeText', StyleSheet: { flatten } };
  const typography = loadSource('src/theme/typography.ts', { 'react-native': native });
  const expected = os === 'android' ? { fontFamily: 'Pretendard Variable' } : undefined;
  assert.deepEqual(typography.androidTextStyle, expected);
  const { Text } = loadSource('src/components/text.tsx', {
    'react-native': native,
    react: { Children: react.Children, isValidElement: react.isValidElement, forwardRef: render => render, useMemo: calculate => calculate() },
    'react/jsx-runtime': { jsx: (type, props) => ({ type, props }) },
    '@/theme/typography': typography,
    './character-wrap': { characterWrap: text => text },
  });
  const ref = {};
  const node = Text({ children: ['東京 ', '한국어'], variant: 'headline', numberOfLines: 1 }, ref);
  const style = Object.assign({}, ...[node.props.style].flat().filter(Boolean));
  assert.equal(style.fontFamily, expected?.fontFamily);
  assert.equal(node.props.accessibilityLabel, '東京 한국어');
  assert.equal(node.props.ref, ref);
  assert.deepEqual(node.props.children, ['東京 ', '한국어']);
  if (os === 'ios') {
    assert.equal(style.fontWeight, '600');
    assert.equal(node.props.dynamicTypeRamp, 'headline');
  }
  const custom = Text({ children: '東京', style: { fontFamily: 'Custom Font' } });
  assert.equal(Object.assign({}, ...[custom.props.style].flat().filter(Boolean)).fontFamily, 'Custom Font');
  for (const [weight, musicTitle, face] of [
    [undefined, false, 'Regular'],
    ['400', true, 'Medium'],
    ['500', false, 'Medium'],
    ['600', true, 'Medium'],
    ['600', false, 'Bold'],
    ['bold', false, 'Bold'],
    ['800', false, 'Black'],
    ['900', false, 'Black'],
  ]) {
    const node = Text({ children: '群青', textLocale: 'ja', musicTitle, style: { fontWeight: weight, fontSize: 30, lineHeight: 40, letterSpacing: -0.5 } });
    const mediaStyle = flatten(node.props.style);
    assert.equal(mediaStyle.fontFamily, os === 'android' ? 'ZenKakuGothicNew-' + face : undefined);
    assert.equal(mediaStyle.fontWeight, os === 'android' ? 'normal' : weight);
    assert.equal(mediaStyle.fontSize, 30);
    assert.equal(mediaStyle.lineHeight, 40);
    assert.equal(mediaStyle.letterSpacing, os === 'android' ? -0.8 : -0.5);
  }
  const kana = Text({ children: '夜に駆ける' });
  assert.equal(flatten(kana.props.style).letterSpacing, os === 'android' ? -0.3 : undefined);
  const mixedTitle = Text({ children: '夜に駆ける', musicTitle: true });
  const hanTitle = Text({ children: '群青', musicTitle: true });
  const hanArtist = Text({ children: '米津玄師', musicMetadata: true });
  assert.deepEqual(flatten(hanTitle.props.style), flatten(mixedTitle.props.style));
  assert.equal(flatten(hanTitle.props.style).fontFamily, os === 'android' ? 'ZenKakuGothicNew-Medium' : undefined);
  assert.deepEqual(flatten(hanArtist.props.style), flatten(kana.props.style));
  const mixed = Text({
    children: ['First Love / 宇多田', 'ヒカル', ' (한국어) ❤️'],
    style: { letterSpacing: -0.5 },
    numberOfLines: 1,
    ellipsizeMode: 'tail',
    allowFontScaling: true,
  });
  assert.equal(mixed.props.accessibilityLabel, 'First Love / 宇多田ヒカル (한국어) ❤️');
  assert.equal(mixed.props.numberOfLines, 1);
  assert.equal(mixed.props.ellipsizeMode, 'tail');
  assert.equal(mixed.props.allowFontScaling, true);
  assert.equal(flatten(mixed.props.style).letterSpacing, -0.5);
  if (os === 'android') {
    const [english, japanese, korean, emoji] = mixed.props.children;
    assert.equal(english, 'First Love / ');
    assert.equal(korean, ' (한국어) ');
    assert.equal(japanese.props.children, '宇多田ヒカル');
    assert.equal(japanese.props.style.fontFamily, 'ZenKakuGothicNew-Regular');
    assert.equal(japanese.props.style.letterSpacing, -0.8);
    assert.equal(emoji.props.children, '❤️');
    assert.equal(emoji.props.style.fontFamily, 'sans-serif');
    assert.equal(emoji.props.style.letterSpacing, undefined);
  } else {
    assert.deepEqual(mixed.props.children, ['First Love / 宇多田', 'ヒカル', ' (한국어) ❤️']);
  }

  const { TextInput } = loadSource('src/components/text-input.tsx', {
    'react-native': {
      ...native,
      View: 'View', TextInput: 'NativeInput', Pressable: 'Button',
      StyleSheet: { create: value => value, flatten: value => value },
    },
    react: {
      forwardRef: render => render,
      useRef: () => ({ current: null }),
      useState: initial => [initial, () => {}],
      useImperativeHandle() {},
    },
    'react/jsx-runtime': { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) },
    '@/theme/typography': typography,
    '@/theme/tokens': { useColors: () => ({ muted: '#888' }) },
    '@expo/vector-icons/Ionicons': { default: 'Icon', __esModule: true },
  });
  for (const props of [{ value: '東京 한국어' }, { defaultValue: '日本語' }, { placeholder: '検索' }]) {
    const field = TextInput(props, ref).props.children[0];
    assert.equal(Object.assign({}, ...field.props.style.filter(Boolean)).fontFamily, expected?.fontFamily);
  }
}
console.log('PASS: bundled glyphs and physical weights, Unicode runs with and without Intl, contextual Han, Android styles, iOS system fonts, accessibility, ellipsis, input, and Dynamic Type.');
