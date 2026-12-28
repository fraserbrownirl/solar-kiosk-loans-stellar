import type { EnergyDataSource, LoanMetadataInput } from "@solar/shared";

type Profile = Pick<
  LoanMetadataInput,
  "display_name" | "town" | "country" | "latitude" | "longitude"
>;

/** The registered synthetic VRM installations described in simulation/README.md. */
const SIMULATION_PROFILES: Record<string, Profile> = {
  "1089342": {
    display_name: "Nakuru — Synthetic Solar Kiosk",
    town: "Nakuru",
    country: "Kenya",
    latitude: -0.3031,
    longitude: 36.08,
  },
  "1089340": {
    display_name: "Kogelo — Synthetic Solar Kiosk",
    town: "Kogelo",
    country: "Kenya",
    latitude: -0.14653,
    longitude: 34.12924,
  },
  "1089341": {
    display_name: "Mto wa Mbu — Synthetic Solar Kiosk",
    town: "Mto wa Mbu",
    country: "Tanzania",
    latitude: -3.3767101,
    longitude: 35.8558004,
  },
};

export function parseDataSource(name: string, value: string | undefined): EnergyDataSource {
  if (value === undefined || value === "vrm") return "vrm";
  if (value === "simulation") return "simulation";
  throw new Error(`${name} must be vrm or simulation`);
}

/** Marketplace details for a loan created by the scripts. Simulated sites need a known profile. */
export function metadataFor(
  siteId: string,
  name: string,
  dataSource: EnergyDataSource,
): LoanMetadataInput {
  const shared = {
    operator_name: "VRM demo operator",
    photo_url: "",
    kit_description: "Solar panels, battery bank, charging points, and Victron charge controller.",
    vrm_site_id: siteId,
    data_source: dataSource,
  };
  if (dataSource === "simulation") {
    const profile = SIMULATION_PROFILES[siteId];
    if (!profile) throw new Error(`No simulation metadata profile for VRM site ${siteId}`);
    return {
      ...shared,
      ...profile,
      description: "Synthetic VRM installation used for demonstration; telemetry is simulated.",
    };
  }
  return {
    ...shared,
    display_name: name,
    town: "Demo Township",
    country: "Kenya",
    description: "A solar battery-charging kiosk repaid from verified Victron energy production.",
  };
}
