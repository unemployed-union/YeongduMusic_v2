import { useLocalSearchParams } from 'expo-router';
import { PlayerScreen } from '@/features/playback/player-screen';

export default function PlayerRoute() {
  const { panel } = useLocalSearchParams<{ panel?: string }>();
  let initialPanel: 'queue' | 'lyrics' | undefined;
  if (panel === 'queue' || panel === 'lyrics') {
    initialPanel = panel;
  }
  return <PlayerScreen initialPanel={initialPanel} />;
}
