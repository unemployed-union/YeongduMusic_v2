import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import MaskedView from '@react-native-masked-view/masked-view';
import { LinearGradient } from 'expo-linear-gradient';

const DEFAULT_EDGE_HEIGHT = 28;

const styles = StyleSheet.create({
  viewport: { flex: 1, minHeight: 0, overflow: 'hidden' },
  mask: { flex: 1 },
  edge: { height: DEFAULT_EDGE_HEIGHT, maxHeight: '33%' },
  middle: { flex: 1, backgroundColor: '#FFFFFF' },
});
// Only alpha is applied to the lyrics. The white mask never paints the player.
// Keep it static and mounted so scrolling needs no mask animation or mode switch.
const defaultMask = (
  <View
    pointerEvents="none"
    accessibilityElementsHidden
    importantForAccessibility="no-hide-descendants"
    style={styles.mask}
  >
    <LinearGradient colors={['#FFFFFF00', '#FFFFFF']} dither={false} style={styles.edge} />
    <View style={styles.middle} />
    <LinearGradient colors={['#FFFFFF', '#FFFFFF00']} dither={false} style={styles.edge} />
  </View>
);

export function LyricsEdgeFade({
  children,
  edgeHeight = DEFAULT_EDGE_HEIGHT,
}: {
  children: ReactNode;
  edgeHeight?: number;
}) {
  const maskElement =
    edgeHeight === DEFAULT_EDGE_HEIGHT ? (
      defaultMask
    ) : (
      <View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={styles.mask}
      >
        <LinearGradient
          colors={['#FFFFFF00', '#FFFFFF']}
          dither={false}
          style={[styles.edge, { height: edgeHeight }]}
        />
        <View style={styles.middle} />
        <LinearGradient
          colors={['#FFFFFF', '#FFFFFF00']}
          dither={false}
          style={[styles.edge, { height: edgeHeight }]}
        />
      </View>
    );
  return (
    <MaskedView androidRenderingMode="hardware" style={styles.viewport} maskElement={maskElement}>
      {children}
    </MaskedView>
  );
}
