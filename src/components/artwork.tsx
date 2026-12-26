import { Image, StyleSheet, View } from 'react-native';
import { useEffect, useState } from 'react';
import { cachedResolvedArtworkUri, resolveArtworkUri } from '@/services/artwork/source';
import { LinearGradient } from 'expo-linear-gradient';
import { useDisplayPreferences } from '@/stores/display-preferences';
import type { Album, Song } from '@/types/music';
import { fullArtworkUrl } from '@/services/artwork/image-url';

type Props = { item: Album | Song; size: number; radius?: number; fullResolution?: boolean };
function ProtectedArtworkImage({ uri, onFail }: { uri: string; onFail: () => void }) {
  const cached = cachedResolvedArtworkUri(uri);
  const [resolved, setResolved] = useState<{ source: string; uri: string } | null>(null);
  useEffect(() => {
    if (cached) {
      return;
    }
    let active = true;
    void resolveArtworkUri(uri)
      .then((value) => {
        if (active) {
          setResolved({ source: uri, uri: value });
        }
      })
      .catch(() => {
        if (active) {
          onFail();
        }
      });
    return () => {
      active = false;
    };
  }, [uri, cached, onFail]);
  const displayUri = cached ?? (resolved?.source === uri ? resolved.uri : null);
  return displayUri ? (
    <ArtworkImage uri={displayUri} fullResolution={false} onFail={onFail} />
  ) : null;
}

function ArtworkImage({
  uri,
  fullResolution,
  onFail,
}: {
  uri: string;
  fullResolution: boolean;
  onFail: () => void;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const full = fullResolution ? fullArtworkUrl(uri) : uri;
  const source = failed === full ? uri : full;
  if (source.startsWith('jellyfin-artwork:')) {
    return <ProtectedArtworkImage uri={source} onFail={onFail} />;
  }
  return (
    <Image
      source={{ uri: source }}
      style={StyleSheet.absoluteFill}
      resizeMode="cover"
      onError={source !== uri ? () => setFailed(full) : onFail}
    />
  );
}
export function Artwork({ item, size, radius = 10, fullResolution = false }: Props) {
  const hidden = useDisplayPreferences((state) => state.hideArtwork || !state.ready);
  const [failedUri, setFailedUri] = useState<string | null>(null);
  const colors = !hidden && item.palette ? item.palette : ['#77466D', '#25345A'];
  const showImage = !hidden && !!item.artworkUrl && failedUri !== item.artworkUrl;
  return (
    <View
      style={[
        styles.frame,
        { width: size, height: size, borderRadius: radius, backgroundColor: colors[0] },
      ]}
    >
      {showImage ? (
        <ArtworkImage
          uri={item.artworkUrl!}
          fullResolution={fullResolution}
          onFail={() => setFailedUri(item.artworkUrl ?? null)}
        />
      ) : (
        <>
          <LinearGradient
            colors={[colors[0], colors[1]]}
            style={StyleSheet.absoluteFill}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
          />
          <View
            style={[styles.orbit, { width: size * 0.68, height: size * 0.68, borderRadius: size }]}
          />
          <View
            style={[styles.disc, { width: size * 0.38, height: size * 0.38, borderRadius: size }]}
          />
        </>
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  frame: {
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#35354D',
  },
  orbit: {
    position: 'absolute',
    borderWidth: 1,
    borderColor: '#FFFFFF55',
    transform: [{ translateX: 18 }, { translateY: -14 }],
  },
  disc: {
    position: 'absolute',
    backgroundColor: '#FFFFFF24',
    transform: [{ translateX: -20 }, { translateY: 17 }],
  },
});
