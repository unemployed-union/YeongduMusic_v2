import { Platform, Pressable, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { playerScreenStyles as styles } from './player-screen-styles';

type Props = {
  width: number;
  split: boolean;
  splitPanelHidden?: boolean;
  showQueue: boolean;
  onClose(): void;
  onShowLyrics(): void;
  onToggleQueue(): void;
};
export function PlayerHeader({
  width,
  split,
  splitPanelHidden = false,
  showQueue,
  onClose,
  onShowLyrics,
  onToggleQueue,
}: Props) {
  const ios = Platform.OS === 'ios';
  const lyricsSelected = split && !splitPanelHidden && !showQueue;
  const queueSelected = split ? !splitPanelHidden && showQueue : showQueue;
  let queueColor = 'white';
  if (split && !queueSelected) {
    queueColor = '#FFFFFF88';
  }
  return (
    <View style={[styles.top, { width: width, alignSelf: 'center' }, split && { minHeight: 44 }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="플레이어 닫기"
        hitSlop={ios ? undefined : 4}
        onPress={onClose}
        style={[styles.topButton, ios && styles.iosTopButton]}
      >
        <Ionicons name="chevron-down" size={26} color="white" />
      </Pressable>
      {split && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="가사 보기"
          hitSlop={ios ? undefined : 4}
          accessibilityState={{ selected: lyricsSelected }}
          onPress={onShowLyrics}
          style={[
            styles.topButton,
            ios && styles.iosTopButton,
            { marginLeft: 'auto', marginRight: 12 },
          ]}
        >
          <Ionicons
            name="chatbox-ellipses-outline"
            size={24}
            color={lyricsSelected ? 'white' : '#FFFFFF88'}
          />
        </Pressable>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="대기열"
        hitSlop={ios ? undefined : 4}
        accessibilityState={{ selected: queueSelected }}
        onPress={onToggleQueue}
        style={[styles.topButton, ios && styles.iosTopButton]}
      >
        <Ionicons name={queueSelected ? 'albums' : 'list'} size={26} color={queueColor} />
      </Pressable>
    </View>
  );
}
