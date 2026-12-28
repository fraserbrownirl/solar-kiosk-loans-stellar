/** Google Maps in satellite view, with a pin on the place and the village around it in view. */
export function pinnedMapUrl(latitude: number, longitude: number): string {
  return `https://www.google.com/maps?q=${latitude},${longitude}&t=k&z=18`;
}

/** The map link for a loan, or null when its coordinates are missing or invalid. */
export function satelliteMapUrl(latitude: number | null, longitude: number | null): string | null {
  if (
    latitude === null ||
    longitude === null ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    Math.abs(latitude) > 90 ||
    Math.abs(longitude) > 180
  )
    return null;
  return pinnedMapUrl(latitude, longitude);
}
