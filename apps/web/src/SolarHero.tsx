import { useEffect, useState } from "react";
import { EnergyInvoice } from "./EnergyInvoice.js";
import africa from "./africa.svg";
import "./solar-hero.css";

// Simulated funding at real African settlements. The loan API doesn't measure lights served.
interface HeroSite {
  city: string;
  country: string;
  lon: number;
  lat: number;
  lights: number;
}

const googleMapsUrl = (lat: number, lon: number) =>
  `https://www.google.com/maps/@${lat},${lon},20z/data=!3m1!1e3`;

const sites = (
  [
    { city: "Songo", country: "Mali", lon: -5.8278068, lat: 14.6396111, lights: 90 },
    { city: "Saminaka", country: "Nigeria", lon: 8.682789, lat: 10.414033, lights: 140 },
    { city: "Mto wa Mbu", country: "Tanzania", lon: 35.8558004, lat: -3.3767101, lights: 110 },
    { city: "Mfuwe", country: "Zambia", lon: 31.7978162, lat: -13.1106786, lights: 120 },
    { city: "Paga", country: "Ghana", lon: -1.101674, lat: 10.970036, lights: 120 },
    { city: "Kogelo", country: "Kenya", lon: 34.12924, lat: -0.14653, lights: 160 },
    { city: "Buhoma", country: "Uganda", lon: 29.6140451, lat: -0.9661266, lights: 80 },
    { city: "Cuito Cuanavale", country: "Angola", lon: 19.1727434, lat: -15.1630289, lights: 130 },
    { city: "Dorze", country: "Ethiopia", lon: 37.5743447, lat: 6.1948568, lights: 100 },
    { city: "Gaoui", country: "Chad", lon: 15.148682, lat: 12.17938, lights: 110 },
    { city: "Soleb", country: "Sudan", lon: 30.3123373, lat: 20.4723466, lights: 150 },
    { city: "Gorongosa", country: "Mozambique", lon: 34.072827, lat: -18.6792336, lights: 90 },
    { city: "Kafountine", country: "Senegal", lon: -16.736405, lat: 12.927555, lights: 120 },
    { city: "Khumaga", country: "Botswana", lon: 24.5104545, lat: -20.4710507, lights: 130 },
    { city: "Balleyara", country: "Niger", lon: 2.9515071, lat: 13.7841021, lights: 100 },
    { city: "Masisi", country: "DR Congo", lon: 28.8159812, lat: -1.3984294, lights: 150 },
  ] as HeroSite[]
).map((site) => ({
  ...site,
  mapsUrl: googleMapsUrl(site.lat, site.lon),
  x: 178 + site.lon * 5.55,
  y: 236 - site.lat * 5.55,
}));

const initial = sites.length / 2;
const quickCount = Math.ceil(((sites.length - initial) * 2) / 3);
const durations = sites.map((_, index) => (index < initial + quickCount ? 1600 : 3600));
const end = durations.slice(initial).reduce((total, duration) => total + duration, 0);
const reduced = () => window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;

function stageAt(elapsed: number) {
  let start = 0;
  for (let index = initial; index < sites.length; index += 1) {
    const duration = durations[index]!;
    if (elapsed < start + duration || index === sites.length - 1) {
      return { index, time: Math.max(0, Math.min(duration, elapsed - start)), duration };
    }
    start += duration;
  }
  return { index: initial, time: 0, duration: durations[initial]! };
}

// A reusable spiral of small lamps, rotated independently around each kiosk.
const lamps = Array.from({ length: 58 }, (_, i) => {
  const radius = 9 + ((i * 17) % 41);
  return (
    <circle
      key={i}
      cx={Math.cos(i * 2.4) * radius}
      cy={Math.sin(i * 2.4) * radius * 0.8}
      r={i % 4 === 0 ? 1.45 : 0.85}
      opacity={1 - radius / 75}
    />
  );
});

function ImpactMap() {
  const [elapsed, setElapsed] = useState(() => (reduced() ? end : 0));
  const [paused, setPaused] = useState(false);
  const finished = elapsed >= end;
  useEffect(() => {
    if (paused || finished) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) setElapsed((time) => Math.min(end, time + 100));
    }, 100);
    return () => window.clearInterval(timer);
  }, [paused, finished]);

  const stage = stageAt(elapsed);
  const index = stage.index;
  const site = sites[index]!;
  const progress = finished
    ? 100
    : Math.min(100, 35 + Math.floor((stage.time / stage.duration) * 100));
  const online = progress === 100;
  const count = index + Number(online);
  const lights = sites.slice(0, count).reduce((total, item) => total + item.lights, 0);
  const left = site.x < 280;
  const labelX = left ? Math.max(44, site.x - 210) : Math.min(352, site.x + 48);
  const labelY = left ? Math.min(296, site.y + 44) : site.y - 118;
  const action = finished ? "Replay" : paused ? "Play" : "Pause";
  const activeMarker = (
    <g transform={`translate(${site.x} ${site.y})`}>
      <circle r="21" fill="#ffc348" opacity=".2" />
      <circle r="14" fill="#102e32" stroke="#50716b" strokeWidth="3" />
      <circle
        r="14"
        fill="none"
        stroke="#ffbf38"
        strokeWidth="3"
        strokeLinecap="round"
        pathLength="100"
        strokeDasharray={`${progress} 100`}
        transform="rotate(-90)"
      />
      {online ? (
        <path d="M-6 0l4 4 8-9" fill="none" stroke="#ffcd56" strokeWidth="2.5" />
      ) : (
        <circle r="5" fill="#ffbf38" />
      )}
    </g>
  );

  return (
    <div className="impact-map" role="group" aria-label="Simulated solar kiosk funding">
      <svg
        viewBox="0 0 560 460"
        role="img"
        aria-label={`Africa simulation. ${count} kiosks serving ${lights} lights. ${site.city}, ${site.country}, ${progress}% funded.`}
      >
        <defs>
          <radialGradient id="sunlight">
            <stop stopColor="#fff49b" />
            <stop offset=".18" stopColor="#ffbd35" stopOpacity=".86" />
            <stop offset=".53" stopColor="#ff9b16" stopOpacity=".35" />
            <stop offset="1" stopColor="#ff9d13" stopOpacity="0" />
          </radialGradient>
          <g id="lamps" fill="#ffe590">
            {lamps}
          </g>
          <mask
            id="land-mask"
            maskUnits="userSpaceOnUse"
            x="0"
            y="0"
            width="560"
            height="460"
            style={{ maskType: "alpha" }}
          >
            <image href={africa} width="560" height="460" />
          </mask>
        </defs>
        <g fill="none" stroke="#9cdcc1" strokeOpacity=".13" strokeWidth=".8">
          {[213, 241, 300, 375].map((r) => (
            <circle key={r} cx="275" cy="225" r={r} />
          ))}
        </g>
        <image href={africa} width="560" height="460" />
        <g id="kiosk-lights" mask="url(#land-mask)">
          {sites.slice(0, count).map(({ x, y, city, lights }, i) => (
            <g key={city} transform={`translate(${x} ${y}) rotate(${i * 72})`}>
              <g className={i >= initial && !finished ? "new-light" : ""}>
                <circle r="54" fill="url(#sunlight)" />
                <use href="#lamps" />
              </g>
              <title>
                {city} · {lights} lights
              </title>
            </g>
          ))}
        </g>
        {sites.slice(0, count).map((site) => {
          const marker = (
            <g key={site.city} transform={`translate(${site.x} ${site.y})`}>
              <circle r="8" fill="#ffbf38" stroke="#ffedac" />
              <circle r="3" fill="#10272d" />
            </g>
          );
          return site.mapsUrl ? (
            <a
              key={site.city}
              href={site.mapsUrl}
              target="_blank"
              rel="noreferrer"
              aria-label={`Open ${site.city}, ${site.country} in Google Maps satellite view`}
              style={{ cursor: "pointer" }}
            >
              <title>{`Open ${site.city}, ${site.country} in Google Maps satellite view`}</title>
              {marker}
            </a>
          ) : (
            marker
          );
        })}
        {!finished && (
          <>
            <path
              d={`M${site.x} ${site.y} L${labelX + (left ? 128 : 36)} ${labelY + 36}`}
              stroke="#ffdb82"
              strokeWidth="1.5"
            />
            {site.mapsUrl ? (
              <a
                href={site.mapsUrl}
                target="_blank"
                rel="noreferrer"
                aria-label={`Open ${site.city}, ${site.country} in Google Maps satellite view`}
                style={{ cursor: "pointer" }}
              >
                <title>{`Open ${site.city}, ${site.country} in Google Maps satellite view`}</title>
                {activeMarker}
              </a>
            ) : (
              activeMarker
            )}
            <g transform={`translate(${labelX} ${labelY})`}>
              <rect width="164" height="74" rx="12" fill="#0c272b" stroke="#738875" />
              <text x="14" y="24" fill="#fff" fontSize="14" fontWeight="700">
                {site.city}, {site.country}
              </text>
              <text x="14" y="45" fill="#ffd06a" fontSize="13">
                {online ? `Kiosk · ${site.lights} lights` : `${progress}% funded`}
              </text>
              <rect x="14" y="56" width="136" height="5" rx="2.5" fill="#365054" />
              <rect x="14" y="56" width={1.36 * progress} height="5" rx="2.5" fill="#f4b83f" />
            </g>
          </>
        )}
      </svg>
      <div className="map-hint">
        Click any kiosk to explore its village <span aria-hidden="true">↗</span>
      </div>
      <div className="impact-count">
        <span>Simulation</span>
        <strong>{count} kiosks</strong> · {lights.toLocaleString("en-US")} lights
      </div>
      <button
        type="button"
        aria-label={`${action} simulation`}
        onClick={() => {
          if (finished) setElapsed(0);
          else setPaused(!paused);
        }}
      >
        <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
          {finished ? (
            <path
              d="M4 10a8 8 0 1 1 1 7M4 4v6h6"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            />
          ) : (
            <path d={paused ? "M6 3v18l14-9Z" : "M6 4h4v16H6zM14 4h4v16h-4z"} />
          )}
        </svg>
      </button>
    </div>
  );
}

export function SolarHero({
  code = "USDC",
  onShowHow,
  showHow = false,
}: {
  code?: string;
  onShowHow?: () => void;
  showHow?: boolean;
}) {
  return (
    <section className="solar-hero">
      <div className="solar-copy">
        <p className="eyebrow">Solar lending on Stellar</p>
        <h1>
          Fund solar kiosks.
          <br />
          <span>Light up Africa.</span>
        </h1>
        <p>
          Help a local operator bring electricity to homes with rechargeable batteries. Solar
          production sets the weekly bill. When the operator pays, you can claim your share.
        </p>
        <EnergyInvoice code={code} />
        <div className="hero-actions">
          <a href="#opportunities">
            Explore loans <span aria-hidden="true">↓</span>
          </a>
          <button
            type="button"
            className="how-it-works-button"
            aria-expanded={showHow}
            aria-controls="energy-repayment"
            onClick={onShowHow}
          >
            See how it works
          </button>
        </div>
      </div>
      <ImpactMap />
    </section>
  );
}
