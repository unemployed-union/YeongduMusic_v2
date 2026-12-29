import { FlatList, Platform, Pressable, View, useWindowDimensions, type StyleProp, type TextStyle } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Artwork } from '@/components/artwork';
import { ScrollEdgeFade } from '@/components/scroll-edge-fade';
import { Text } from '@/components/text';
import { japaneseMetadataLocale } from '@/theme/typography';
import type { Song } from '@/types/music';
import { playerScreenStyles as styles } from './player-screen-styles';

type Props = {
  queue: Song[];
  index: number;
  controlColors: { selected: string; accent: string };
  onSelect(index: number): void;
  split?: boolean;
  largeText?: boolean;
  verticalInset?: number;
  maxWidth?: number;
};
export function PlayerQueue({
  queue,
  index,
  controlColors,
  onSelect,
  split = false,
  largeText: largeSplitText = false,
  verticalInset,
  maxWidth,
}: Props) {
  const ios = Platform.OS === 'ios';
  const { fontScale } = useWindowDimensions();
  const largeText = ios && fontScale >= 1.3;
  let containerStyle: { paddingTop: number; paddingBottom: number; maxWidth: number } | undefined;
  if (split) {
    containerStyle = { paddingTop: 0, paddingBottom: 0, maxWidth: maxWidth ?? 680 };
  } else if (verticalInset !== undefined) {
    containerStyle = {
      paddingTop: verticalInset,
      paddingBottom: verticalInset,
      maxWidth: maxWidth ?? 620,
    };
  }
  let headingStyle: StyleProp<TextStyle> = styles.queueHeading;
  if (split) {
    headingStyle = [
      styles.queueHeading,
      largeSplitText ? { fontSize: 23, lineHeight: 28 } : { lineHeight: 26 },
    ];
  }
  const listContentStyle =
    split || verticalInset !== undefined ? { paddingTop: 12, paddingBottom: 24 } : styles.queueContent;
  return (
    <View style={[styles.queue, containerStyle]}>
      <Text numberOfLines={1} style={headingStyle}>
        다음 재생 · {queue.length}곡
      </Text>
      <ScrollEdgeFade tint="dark">
        <FlatList
          contentContainerStyle={listContentStyle}
          data={queue}
          keyExtractor={(item, itemIndex) => `${item.id}-${itemIndex}`}
          renderItem={({ item, index: row }) => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${item.title} · ${item.artist}`}
              accessibilityState={{ selected: row === index }}
              onPress={() => onSelect(row)}
              style={[
                styles.queueRow,
                ios && { height: undefined, minHeight: 64, paddingVertical: 8 },
              ]}
            >
              <Artwork item={item} size={42} radius={6} />
              <View style={{ flex: 1 }}>
                <Text
                  musicTitle
                  textLocale={japaneseMetadataLocale(item.artist, item.albumArtist, item.album)}
                  numberOfLines={largeText ? 2 : 1}
                  style={[styles.queueTitle, row === index && { color: controlColors.selected }]}
                >
                  {item.title}
                </Text>
                <Text
                  numberOfLines={largeText ? 2 : 1}
                  style={styles.queueArtist}
                  musicMetadata
                  textLocale={japaneseMetadataLocale(item.albumArtist)}
                >
                  {item.artist}
                </Text>
              </View>
              {row === index && (
                <Ionicons name="volume-high" color={controlColors.accent} size={20} />
              )}
            </Pressable>
          )}
        />
      </ScrollEdgeFade>
    </View>
  );
}
