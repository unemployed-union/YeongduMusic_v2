import { Platform, Pressable, View, useWindowDimensions } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { MarqueeText } from '@/components/marquee-text';
import { Text } from '@/components/text';
import { japaneseMetadataLocale } from '@/theme/typography';
import { FavoriteButton } from '@/components/favorite-button';
import { LosslessBadge } from './lossless-badge';
import type { Song } from '@/types/music';
import { playerScreenStyles as styles } from './player-screen-styles';

type Props = {
  song: Song;
  artist: string;
  highlight: string;
  menu: 'playback' | 'details' | null;
  onOpenMenu(menu: 'playback' | 'details'): void;
  split?: boolean;
  tabletScale?: boolean;
};
export function PlayerSongDetails({
  song,
  artist,
  highlight,
  menu,
  onOpenMenu,
  split = false,
  tabletScale = false,
}: Props) {
  const ios = Platform.OS === 'ios';
  const { fontScale } = useWindowDimensions();
  const largeText = ios && fontScale >= 1.3;
  let containerStyle: { paddingTop: number; marginBottom: number };
  if (split) {
    containerStyle = { paddingTop: 0, marginBottom: tabletScale ? 8 : 5 };
  } else {
    containerStyle = { paddingTop: 14, marginBottom: 5 };
  }
  const titleStyle = tabletScale
    ? [styles.title, { fontSize: 27, lineHeight: 33, letterSpacing: -0.7 }]
    : styles.title;
  const artistStyle = tabletScale ? [styles.artist, { fontSize: 19, lineHeight: 24 }] : styles.artist;
  const actionIconSize = tabletScale ? 28 : 26;
  const favoriteIconSize = tabletScale ? 26 : 23;
  return (
    <View style={containerStyle}>
      <View style={[styles.identity, { marginBottom: 0 }]}>
        <View style={{ flex: 1 }}>
          {largeText ? (
            <Text
              numberOfLines={2}
              style={titleStyle}
              musicTitle
              textLocale={japaneseMetadataLocale(song.artist, song.albumArtist, song.album)}
            >
              {song.title}
            </Text>
          ) : (
            <MarqueeText
              key={song.id + song.title}
              text={song.title}
              textLocale={japaneseMetadataLocale(song.artist, song.albumArtist, song.album)}
              style={titleStyle}
              fadeEdges
            />
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={artist + ' 메뉴 열기'}
            accessibilityState={{ expanded: menu === 'details' }}
            hitSlop={{ top: 10, bottom: 10 }}
            onPress={() => onOpenMenu('details')}
            style={[styles.artistButton, ios && { marginTop: 1 }]}
          >
            <Text
              numberOfLines={largeText ? 2 : 1}
              style={artistStyle}
              musicMetadata
              textLocale={japaneseMetadataLocale(song.albumArtist)}
            >
              {artist}
            </Text>
          </Pressable>
        </View>
        <FavoriteButton
          key={song.id}
          song={song}
          location="player"
          accentColor={highlight}
          dark
          iconSize={favoriteIconSize}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="재생 메뉴 열기"
          accessibilityState={{ expanded: menu === 'playback' }}
          onPress={() => onOpenMenu('playback')}
          style={[styles.menuButton, ios && styles.iosMenuButton]}
        >
          <Ionicons
            name={ios ? 'ellipsis-horizontal' : 'ellipsis-horizontal-circle'}
            size={actionIconSize}
            color="#FFFFFFBB"
          />
        </Pressable>
      </View>
      <LosslessBadge color={styles.title.color} />
    </View>
  );
}
