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

/** Real systems that Victron shares publicly, with the names VRM shows for them. */
const VICTRON_DEMO_SYSTEMS: Record<string, string> = {
  "209689": "Off-grid",
  "219742": "ESS System",
  "374891": "Multiple EV Chargers",
};

const KIT = "Solar panels, battery bank, charging points, and Victron charge controller.";

/** Marketplace details for a loan created by the scripts. Simulated sites need a known profile. */
export function metadataFor(siteId: string, dataSource: EnergyDataSource): LoanMetadataInput {
  const shared = {
    operator_name: "Testnet demo operator",
    photo_url: "",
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
      kit_description: KIT,
    };
  }
  const system = VICTRON_DEMO_SYSTEMS[siteId];
  if (system) {
    return {
      ...shared,
      display_name: `Victron demo: ${system}`,
      town: "",
      country: "",
      description:
        "Test loan repaid from a real system that Victron shares publicly for demonstrations. It is not one of our kiosks.",
      kit_description: "See the equipment list Victron reports for this site.",
    };
  }
  return {
    ...shared,
    display_name: `Solar kiosk on VRM site ${siteId}`,
    town: "",
    country: "",
    description: "A solar battery-charging kiosk repaid from Victron energy production.",
    kit_description: KIT,
  };
}
