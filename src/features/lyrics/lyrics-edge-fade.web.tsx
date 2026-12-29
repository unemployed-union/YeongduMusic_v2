import type { ReactNode } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';

// CSS keeps the web preview independent of the native mask implementation.
const DEFAULT_EDGE_HEIGHT = 28;
function buildMask(edgeHeight: number): ViewStyle & { maskImage: string; WebkitMaskImage: string } {
  const image = `linear-gradient(to bottom, transparent 0%, #000 min(${edgeHeight}px, 33%), #000 calc(100% - min(${edgeHeight}px, 33%)), transparent 100%)`;
  return {
    maskImage: image,
    WebkitMaskImage: image,
  };
}
const defaultMask = buildMask(DEFAULT_EDGE_HEIGHT);
const styles = StyleSheet.create({ viewport: { flex: 1, minHeight: 0, overflow: 'hidden' } });

export function LyricsEdgeFade({
  children,
  edgeHeight = DEFAULT_EDGE_HEIGHT,
}: {
  children: ReactNode;
  edgeHeight?: number;
}) {
  const mask = edgeHeight === DEFAULT_EDGE_HEIGHT ? defaultMask : buildMask(edgeHeight);
  return <View style={[styles.viewport, mask]}>{children}</View>;
}
