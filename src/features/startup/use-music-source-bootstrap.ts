import { useEffect } from 'react';
import { musicProviders } from '@/services/music-providers/registry';
import { useModuleStore } from '@/services/modules/module-manager';
import { useProviderStates } from '@/features/library/use-source-libraries';
import { reconcilePlaybackVisibility } from '@/services/playback/controller';

export function useMusicSourceBootstrap() {
  const states = useProviderStates();
  const modulesReady = useModuleStore((state) => state.ready);
  useEffect(() => {
    for (const provider of musicProviders) {
      void provider.bootstrap().catch(() => {});
    }
    void useModuleStore.getState().bootstrap().catch(() => {});
  }, []);
  useEffect(() => {
    reconcilePlaybackVisibility((song) => {
      const source = song.source ?? 'nas';
      const provider = musicProviders.find((item) => item.id === source);
      if (!provider) {
        return source.startsWith('module:') && modulesReady;
      }
      return provider.id !== 'nas' && provider.getState().ready && !provider.restore(song);
    });
  }, [states, modulesReady]);
  const state = (id: string) => states[musicProviders.findIndex((provider) => provider.id === id)];
  return {
    localReady: state('local')?.ready ?? false,
    driveReady: state('drive')?.ready ?? false,
    driveAccountId: state('drive')?.connected ? state('drive').scope : undefined,
    s3Ready: state('s3')?.ready ?? false,
    myboxReady: state('mybox')?.ready ?? false,
    jellyfinReady: state('jellyfin')?.ready ?? false,
    modulesReady,
  };
}
