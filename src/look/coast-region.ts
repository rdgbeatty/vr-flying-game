/** The part of the map Hollow Coast's painted ground covers, in metres. Beyond it lies open sea. */
export const coastRegion = { west: -8192, north: -6144, width: 16384, length: 12288 } as const;
/** The ground map's alpha holds the height across this range, for the shoreline. */
export const seaRange = { low: -18, high: 12 } as const;
