// The horizontal margin of the compact iOS large-title navigation bar.
export const IOS_TAB_CONTENT_INSET = 16;

export type WindowSizeClass = 'compact' | 'medium' | 'expanded' | 'large';

export const LAYOUT_MAX_WIDTH = {
  library: 1160,
  playlists: 1080,
  search: 960,
  detail: 1160,
  reading: 840,
  overview: 1160,
  form: 520,
  miniPlayer: 720,
  sheet: 560,
  wideSheet: 680,
  playerContent: 1240,
  playerPrimarySplit: 440,
  playerPrimaryPortrait: 480,
  playerControls: 380,
  playerSecondary: 620,
} as const;

type Insets = { top: number; bottom: number; left: number; right: number };

export function windowSizeClass(width: number): WindowSizeClass {
  if (width >= 1200) {
    return 'large';
  }
  if (width >= 760) {
    return 'expanded';
  }
  if (width >= 600) {
    return 'medium';
  }
  return 'compact';
}

export function workspaceLayout(width: number, height = 800, fontScale = 1) {
  const safeHeight = height ?? 800;
  const safeFontScale = Math.max(1, fontScale ?? 1);
  const sidebarWidth = width >= 1100 ? 248 : 208;
  const expanded =
    width >= Math.max(760, sidebarWidth + 480 * safeFontScale) && safeHeight >= 520;
  const effectiveSidebarWidth = expanded ? sidebarWidth : 0;

  return {
    sizeClass: windowSizeClass(width),
    screenPadding: expanded ? 24 : 22,
    expanded,
    sidebarWidth: effectiveSidebarWidth,
    contentWidth: width - effectiveSidebarWidth,
  };
}

export function detailSplitLayout(contentWidth: number, height = 800, fontScale = 1) {
  const safeHeight = height ?? 800;
  const safeFontScale = Math.max(1, fontScale ?? 1);
  const split = contentWidth >= 720 && safeHeight >= 500 && safeFontScale < 1.5;
  const maxWidth = Math.min(LAYOUT_MAX_WIDTH.detail, Math.max(0, contentWidth));
  const gap = split ? 28 : 0;
  const paneWidth = split
    ? Math.min(360, Math.max(280, Math.round((maxWidth - 44 - gap) * 0.36)))
    : maxWidth;
  const artworkSize = split
    ? Math.max(160, Math.min(260, paneWidth - 48, safeHeight - 340))
    : Math.max(100, Math.min(contentWidth - 100, 292));

  return {
    split,
    maxWidth,
    paneWidth,
    gap,
    artworkSize,
  };
}

export function miniPlayerLayout(contentWidth: number) {
  const width = Math.min(LAYOUT_MAX_WIDTH.miniPlayer, Math.max(0, contentWidth - 16));
  const expanded = width >= 500;

  return {
    width,
    expanded,
  };
}

export function sheetLayout(width: number, height = 800, wide = false) {
  const safeHeight = height ?? 800;
  const centered = width >= 600;
  const targetWidth = wide ? LAYOUT_MAX_WIDTH.wideSheet : LAYOUT_MAX_WIDTH.sheet;
  const maxWidth = centered ? Math.min(targetWidth, Math.max(320, width - 48)) : undefined;
  const pickerHeight = centered ? Math.min(safeHeight * 0.68, 640) : safeHeight * 0.68;

  return {
    centered,
    maxWidth,
    pickerHeight,
  };
}

export function playlistGrid(width: number, contentInset = 22) {
  const containerWidth = Math.min(LAYOUT_MAX_WIDTH.playlists, Math.max(0, width));
  const contentWidth = Math.max(0, containerWidth - contentInset * 2);

  let columns = 1;
  if (contentWidth >= 900) {
    columns = 3;
  } else if (contentWidth >= 600) {
    columns = 2;
  }

  const gap = columns > 1 ? 14 : 0;
  const itemWidth = Math.max(0, (contentWidth - gap * (columns - 1)) / columns);

  return {
    containerWidth,
    columns,
    gap,
    itemWidth,
  };
}

/** Use the current window, including split-screen resizing, rather than device type. */
export function playerLayout(width: number, height: number, insets: Insets, fontScale = 1) {
  const left = insets.left ?? 0;
  const right = insets.right ?? 0;
  const top = insets.top ?? 0;
  const bottom = insets.bottom ?? 0;
  const safeFontScale = Math.max(1, fontScale ?? 1);

  let padding = 29;
  if (width >= 900) {
    padding = 40;
  } else if (width >= 600) {
    padding = 36;
  }

  const contentWidth = Math.max(
    0,
    Math.min(LAYOUT_MAX_WIDTH.playerContent, width - left - right - padding * 2),
  );
  const split = width > height && contentWidth >= 600;
  const gap = split ? Math.min(56, Math.max(24, contentWidth * 0.045)) : 0;

  let primaryWidth: number;
  if (split) {
    primaryWidth = Math.min(
      LAYOUT_MAX_WIDTH.playerPrimarySplit,
      Math.max(260, (contentWidth - gap) * 0.42),
    );
  } else if (width >= 600) {
    primaryWidth = Math.min(LAYOUT_MAX_WIDTH.playerPrimaryPortrait, contentWidth);
  } else {
    primaryWidth = Math.min(600, contentWidth);
  }

  const availableHeight = height - top - bottom - 84;

  let artworkSize: number;
  if (split) {
    const splitMaxArt = primaryWidth >= 340 ? primaryWidth - 36 : primaryWidth;
    artworkSize = Math.max(
      96,
      Math.min(splitMaxArt, availableHeight - 285 * safeFontScale, 360),
    );
  } else if (width >= 600) {
    artworkSize = Math.max(
      96,
      Math.min(primaryWidth, height * 0.36, height - top - bottom - 360, 400),
    );
  } else {
    artworkSize = Math.max(
      96,
      Math.min(primaryWidth, height * 0.43, height - top - bottom - 350, 390),
    );
  }

  const stageArtworkSize = Math.max(
    160,
    Math.min(400, (contentWidth - gap) * 0.46, availableHeight - 40),
  );

  return {
    padding,
    contentWidth,
    split,
    gap,
    primaryWidth,
    artworkSize,
    stageArtworkSize,
    controlsMaxWidth: LAYOUT_MAX_WIDTH.playerControls,
    secondaryMaxWidth: LAYOUT_MAX_WIDTH.playerSecondary,
    compact: availableHeight < 480 * safeFontScale,
  };
}

export function libraryGrid(
  width: number,
  albums: boolean,
  spacious = false,
  contentInset = 22,
) {
  let gap: number;
  let minCell: number;

  if (spacious) {
    if (width >= 1000) {
      gap = 24;
    } else {
      gap = 20;
    }
    minCell = albums ? 152 : 380;
  } else if (width >= 600) {
    gap = 16;
    minCell = albums ? 156 : 380;
  } else {
    gap = 8;
    minCell = albums ? 180 : 400;
  }

  const contentWidth = Math.max(0, width - contentInset * 2);
  const columns = albums
    ? Math.max(2, Math.min(8, Math.floor((contentWidth + gap) / (minCell + gap))))
    : Math.max(1, Math.min(3, Math.floor((contentWidth + gap) / (minCell + gap))));

  return {
    columns,
    gap,
    itemWidth: Math.max(0, (contentWidth - gap * (columns - 1)) / columns),
  };
}
