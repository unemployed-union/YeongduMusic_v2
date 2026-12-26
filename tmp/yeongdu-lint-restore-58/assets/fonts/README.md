# App fonts

Android embeds **Pretendard Variable 1.3.9** for Korean, Latin, digits, navigation and native text controls, and **Zen Kaku Gothic New 1.002** for Japanese runs in the app's shared Text. The files are unmodified and distributed under the SIL Open Font License 1.1. The full licenses are in `Pretendard-OFL.txt`, `ZenKakuGothicNew-OFL.txt`, and Settings → Open-source licenses. [Pretendard release](https://github.com/orioncactus/pretendard/releases/tag/v1.3.9) · [Pinned Google Fonts distribution](https://github.com/google/fonts/tree/ba225958c40ae6268a256861d80355a84b26e535/ofl/zenkakugothicnew)

| Zen face | Weight | SHA-256 |
| --- | --- | --- |
| Regular | 400 | `b840cd07a67d89cacca44249ae49aa99ee7640eb5ce623be8d8983d6aabac801` |
| Medium | 500 | `651a3f7280b7f36262601ee76d8388a8dc4372dcc67aff025a608939a562b525` |
| Bold | 700 | `0081cedabc4921982fcd061f845a005664ac7fb642af2dd34b4007bc63ccd235` |
| Black | 900 | `795819a979184981842994d8f4eb9e14ce443d687bd5e731d6ca67ded8f92261` |

The app maps 100–400 to Regular, 500 to Medium, 600–700 to Bold, and 800–900 to Black. Music titles at weight 400–600 use Medium to balance Zen's strokes with the neighboring Pretendard text in compact song and album lists.

Expo links the fonts at Android build time. React Native selects a physical Zen face by asset filename and subtracts 0.3 from the screen's letter spacing for Japanese runs. Text size, line height, font padding and vertical alignment follow the screen style. Paragraph layout aligns mixed faces on the native baseline. Text inputs retain their native editing behavior and use Pretendard with platform fallback. Emoji and characters missing from the embedded fonts use Android fallback, which can vary with the OS, locale and vendor. Android renders notifications and system media controls. The app currently has no home-screen widget. iOS uses system fonts and its existing Dynamic Type styles.

Kana, adjacent kanji and CJK punctuation form Japanese runs. Kana in related music metadata and the language selected for a displayed lyrics translation help disambiguate Han-only text. Untagged music names such as `群青` and `米津玄師` also use Zen so their letter spacing matches kana titles. This choice applies to display. Known non-Japanese labels and Han within a Hangul label use the base chain unless there is local kana evidence. Spaces, Latin text and digits keep the base face. React Native handles line wrapping and truncation on the original paragraph.

In a 16/28 px outline sample, Zen and Noto Sans JP used 1 em advances for the sampled Japanese kana and kanji. Pretendard JP used 0.938 em. Zen showed taller `あ` and a narrower `ア` than Noto in that sample. Both covered the sampled name characters `髙`, `渡`, `邊` and `辻`. Zen was chosen for its open kana and full-width spacing at both sizes. The comparison used the public font outlines, with Hiragino Sans as the iOS reference for a future matched screenshot. A device comparison should cover Hiragino's curves, stroke density, descenders, rare IVS glyphs, and the baseline and line spacing of mixed lyrics. [Zen design notes](https://github.com/googlefonts/zen-kakugothic) · [Apple system font list](https://developer.apple.com/fonts/system-fonts/)

`node scripts/check-typography.cjs` checks the files and rendered style props, Hangul and Latin advances, Unicode runs, language hints, native TextInput, and iOS Dynamic Type. The existing Pretendard JP files are retained as comparison references in this directory.
