// The horizontal margin of the compact iOS large-title navigation bar.
export const IOS_TAB_CONTENT_INSET = 16;

export type WindowSizeClass = 'compact' | 'medium' | 'expanded' | 'large';

export const LAYOUT_MAX_WIDTH = {
  library: 1160,
  playlists: 1080,
  search: 960,
  detail: 1160,
  reading: 840,
  overview: 1240,
  form: 520,
  miniPlayer: 720,
  sheet: 560,
  wideSheet: 680,
  playerContent: 1480,
  playerPrimarySplit: 600,
  playerPrimaryPortrait: 480,
  playerControls: 380,
  playerControlsTablet: 480,
  playerSecondary: 680,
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

export const SETTINGS_CONTENT_HORIZONTAL_PADDING = 22;

export const SETTINGS_CONTENT_FRAME = {
  width: '100%' as const,
  maxWidth: LAYOUT_MAX_WIDTH.reading,
  alignSelf: 'center' as const,
  paddingHorizontal: SETTINGS_CONTENT_HORIZONTAL_PADDING,
};

export function settingsLayout(contentWidth: number) {
  const maxWidth = LAYOUT_MAX_WIDTH.reading;
  const availableWidth = Math.min(maxWidth, Math.max(0, contentWidth));

  return {
    frameMaxWidth: maxWidth,
    readingMaxWidth: maxWidth,
    availableWidth,
    horizontalPadding: SETTINGS_CONTENT_HORIZONTAL_PADDING,
    sectionGap: 24,
    columns: 1 as const,
  };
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

function splitPlayerLayout(
  width: number,
  height: number,
  left: number,
  right: number,
  top: number,
  bottom: number,
  padding: number,
  safeFontScale: number,
) {
  const contentWidth = Math.max(
    0,
    Math.min(LAYOUT_MAX_WIDTH.playerContent, width - left - right - padding * 2),
  );
  const gap = Math.round(Math.min(96, Math.max(28, contentWidth * 0.065)));
  const primaryBudget = Math.round((contentWidth - gap) * 0.48);

  // Measure against the full Safe Area height so top (toolbar + bodyTopPadding)
  // matches bottom (bodyBottomPadding) on tablets instead of shifting downward.
  const safeHeight = Math.max(0, height - top - bottom);
  const toolbarTopInset = safeHeight >= 640 ? 12 : 8;
  const toolbarHeight = 44;
  const toolbarZone = toolbarTopInset + toolbarHeight;
  const availableHeight = Math.max(0, safeHeight - toolbarZone);

  let bodyTopPadding: number;
  let bodyBottomPadding: number;
  if (safeHeight >= 640) {
    const minToolbarGap = safeHeight >= 860 ? 24 : 16;
    const symmetricOuterMargin = Math.round(
      Math.max(toolbarZone + minToolbarGap, Math.min(92, safeHeight * 0.085)),
    );
    bodyTopPadding = symmetricOuterMargin - toolbarZone;
    bodyBottomPadding = symmetricOuterMargin;
  } else {
    bodyTopPadding = Math.round(Math.max(10, Math.min(16, safeHeight * 0.025)));
    bodyBottomPadding = Math.round(Math.max(16, Math.min(toolbarZone + 12, safeHeight * 0.06)));
  }

  const sharedContentHeight = Math.max(0, availableHeight - bodyTopPadding - bodyBottomPadding);
  const tabletScale = contentWidth >= 960 && availableHeight >= 600 && safeFontScale < 1.3;
  const estimatedControlsHeight = tabletScale ? 232 : 216 * safeFontScale;
  const artToControlsMinGap = tabletScale ? 22 : 16;
  const maxArtWidth = Math.min(LAYOUT_MAX_WIDTH.playerPrimarySplit, Math.max(180, primaryBudget));
  const maxArtHeight = sharedContentHeight - estimatedControlsHeight - artToControlsMinGap;
  const artworkSize = Math.round(Math.max(96, Math.min(maxArtWidth, maxArtHeight)));
  const primaryColumnWidth = Math.round(
    Math.min(primaryBudget, Math.max(artworkSize, Math.min(360, primaryBudget))),
  );
  const secondaryColumnWidth = Math.round(
    Math.min(LAYOUT_MAX_WIDTH.playerSecondary, Math.max(0, contentWidth - primaryColumnWidth - gap)),
  );
  const splitGroupWidth = primaryColumnWidth + gap + secondaryColumnWidth;
  const controlsMaxWidth = tabletScale
    ? Math.min(LAYOUT_MAX_WIDTH.playerControlsTablet, primaryColumnWidth)
    : Math.min(LAYOUT_MAX_WIDTH.playerControls, primaryColumnWidth);
  const stageArtworkSize = Math.round(
    Math.max(160, Math.min(560, (contentWidth - gap) * 0.46, sharedContentHeight)),
  );

  return {
    padding,
    contentWidth,
    split: true,
    gap,
    primaryWidth: primaryColumnWidth,
    primaryPaneWidth: primaryColumnWidth,
    primaryColumnWidth,
    secondaryPaneWidth: secondaryColumnWidth,
    splitGroupWidth,
    toolbarTopInset,
    bodyTopPadding,
    bodyBottomPadding,
    safeOuterVerticalMargin: bodyBottomPadding,
    sharedVerticalInset: bodyBottomPadding,
    sharedContentHeight,
    secondaryVerticalInset: bodyBottomPadding,
    tabletScale,
    artworkSize,
    stageArtworkSize,
    controlsMaxWidth,
    secondaryMaxWidth: LAYOUT_MAX_WIDTH.playerSecondary,
    compact: availableHeight < 480 * safeFontScale,
  };
}

/** Use the current window, including split-screen resizing, rather than device type. */
export function playerLayout(width: number, height: number, insets: Insets, fontScale = 1) {
  const left = insets.left ?? 0;
  const right = insets.right ?? 0;
  const top = insets.top ?? 0;
  const bottom = insets.bottom ?? 0;
  const safeFontScale = Math.max(1, fontScale ?? 1);

  const landscape = width > height;
  let landscapePadding = 32;
  if (width >= 1200) {
    landscapePadding = 48;
  } else if (width >= 900) {
    landscapePadding = 40;
  }

  let portraitPadding = 29;
  if (width >= 900) {
    portraitPadding = 40;
  } else if (width >= 600) {
    portraitPadding = 36;
  }

  const split = landscape && width - left - right - landscapePadding * 2 >= 600;
  if (split) {
    return splitPlayerLayout(width, height, left, right, top, bottom, landscapePadding, safeFontScale);
  }

  const padding = portraitPadding;
  const contentWidth = Math.max(
    0,
    Math.min(LAYOUT_MAX_WIDTH.playerContent, width - left - right - padding * 2),
  );
  const gap = 0;

  let primaryWidth: number;
  if (width >= 600) {
    primaryWidth = Math.min(LAYOUT_MAX_WIDTH.playerPrimaryPortrait, contentWidth);
  } else {
    primaryWidth = Math.min(600, contentWidth);
  }

  const availableHeight = height - top - bottom - 84;

  let artworkSize: number;
  if (width >= 600) {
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
    primaryPaneWidth: primaryWidth,
    primaryColumnWidth: primaryWidth,
    secondaryPaneWidth: contentWidth,
    splitGroupWidth: primaryWidth,
    toolbarTopInset: 8,
    bodyTopPadding: 0,
    bodyBottomPadding: 0,
    safeOuterVerticalMargin: 16,
    sharedVerticalInset: 16,
    sharedContentHeight: availableHeight,
    secondaryVerticalInset: 16,
    tabletScale: false,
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
