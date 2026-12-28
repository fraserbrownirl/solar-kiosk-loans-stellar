/**
 * Read-only links from Share in the VRM portal, by VRM site ID. The token is the last part of the
 * link, so it is public. Add a site here when its operator shares it.
 */
const SHARE_TOKENS = new Map([
  ["1089340", "0223d35e"], // Kogelo
  ["1089341", "65344d92"], // Mto wa Mbu
  ["1089342", "eeaab52f"], // Nakuru
]);

/** Victron opens these systems to everyone through "Try our free demo" on its login page. */
const DEMO_SITES = new Set(["209689", "219742", "374891"]);

export function victronShareToken(siteId: string): string | null {
  return SHARE_TOKENS.get(siteId) ?? null;
}

export function isVictronDemoSite(siteId: string): boolean {
  return DEMO_SITES.has(siteId);
}

/** Where anyone can open the system on Victron's own site, or null when it is private. */
export function victronDashboardUrl(siteId: string): string | null {
  const installation = `https://vrm.victronenergy.com/installation/${siteId}`;
  const token = victronShareToken(siteId);
  if (token) return `${installation}/share/${token}`;
  return isVictronDemoSite(siteId) ? `${installation}/dashboard` : null;
}
