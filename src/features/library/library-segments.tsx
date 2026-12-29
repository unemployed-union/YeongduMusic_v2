import type { ReactNode } from 'react';
import type { LibraryTab } from './library-page';

export type LibrarySegmentsProps<T extends LibraryTab | 'folders' = LibraryTab> = {
  contentInset?: number;
  tabs: T[];
  selected: T;
  onSelect: (tab: T) => void;
  label?: string;
  labels?: Record<T, string>;
  fallback: ReactNode;
};

export function LibrarySegments<T extends LibraryTab | 'folders'>({ fallback }: LibrarySegmentsProps<T>) {
  return fallback;
}
