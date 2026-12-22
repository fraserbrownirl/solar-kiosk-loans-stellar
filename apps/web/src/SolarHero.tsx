import { useEffect, useState } from "react";
import africa from "./africa.svg";
import "./solar-hero.css";

// Illustrative sites only. The loan API doesn't measure lights served.
interface HeroSite {
  city: string;
  country: string;
  lon: number;
  lat: number;
  lights: number;
  mapsUrl?: string;
}

const googleMapsUrl = (lat: number, lon: number) =>
  `https://www.google.com/maps/@${lat},${lon},18z/data=!3m1!1e3`;

const sites = ([
  { city: "Bamako", country: "Mali", lon: -8, lat: 12.6, lights: 90 },
  { city: "Kano", country: "Nigeria", lon: 8.5, lat: 12, lights: 140 },
  { city: "Dodoma", country: "Tanzania", lon: 35.7, lat: -6.2, lights: 110 },
  { city: "Lusaka", country: "Zambia", lon: 28.3, lat: -15.4, lights: 120 },
  { city: "Kumasi", country: "Ghana", lon: -1.6, lat: 6.7, lights: 120 },
  { city: "Nakuru", country: "Kenya", lon: 36.1, lat: -0.3, lights: 160, mapsUrl: googleMapsUrl(-0.3, 36.1) },
  { city: "Gulu", country: "Uganda", lon: 32.3, lat: 2.8, lights: 80 },
  { city: "Huambo", country: "Angola", lon: 15.7, lat: -12.8, lights: 130 },
  { city: "Mekelle", country: "Ethiopia", lon: 39.5, lat: 13.5, lights: 100 },
  { city: "Moundou", country: "Chad", lon: 16.1, lat: 8.6, lights: 110 },
  { city: "Kassala", country: "Sudan", lon: 36.4, lat: 15.5, lights: 150 },
  { city: "Tete", country: "Mozambique", lon: 33.6, lat: -16.2, lights: 90 },
  { city: "Kolda", country: "Senegal", lon: -14.9, lat: 12.9, lights: 120 },
  { city: "Gaborone", country: "Botswana", lon: 25.9, lat: -24.6, lights: 130 },
  { city: "Agadez", country: "Niger", lon: 8, lat: 17, lights: 100 },
  { city: "Kananga", country: "DR Congo", lon: 22.4, lat: -5.9, lights: 150 },
] as HeroSite[]).map(site => ({ ...site, x: 178 + site.lon * 5.55, y: 236 - site.lat * 5.55 }));

const initial = 4;
const step = 4200;
const end = (sites.length - initial) * step;
const reduced = () => window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;

// A reusable spiral of small lamps, rotated independently around each kiosk.
const lamps = Array.from({ length: 58 }, (_, i) => {
  const radius = 9 + (i * 17 % 41);
  return <circle key={i} cx={Math.cos(i * 2.4) * radius} cy={Math.sin(i * 2.4) * radius * .8}
    r={i % 4 === 0 ? 1.45 : .85} opacity={1 - radius / 75} />;
});

function ImpactMap() {
  const [elapsed, setElapsed] = useState(() => reduced() ? end : 0);
  const [paused, setPaused] = useState(false);
  const finished = elapsed >= end;
  useEffect(() => {
    if (paused || finished) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) setElapsed(time => Math.min(end, time + 100));
    }, 100);
    return () => window.clearInterval(timer);
  }, [paused, finished]);

  const index = Math.min(initial + Math.floor(elapsed / step), sites.length - 1);
  const site = sites[index]!;
  const time = finished ? step : elapsed % step;
  const progress = Math.min(100, 35 + Math.floor(time / 40));
  const online = progress === 100;
  const count = index + Number(online);
  const lights = sites.slice(0, count).reduce((total, item) => total + item.lights, 0);
  const left = site.x < 280;
  const labelX = left ? Math.max(44, site.x - 210) : Math.min(352, site.x + 48);
  const labelY = left ? Math.min(296, site.y + 44) : site.y - 118;
  const action = finished ? "Replay" : paused ? "Play" : "Pause";
  const activeMarker = <g transform={`translate(${site.x} ${site.y})`}>
    <circle r="21" fill="#ffc348" opacity=".2" />
    <circle r="14" fill="#102e32" stroke="#50716b" strokeWidth="3" />
    <circle r="14" fill="none" stroke="#ffbf38" strokeWidth="3" strokeLinecap="round" pathLength="100"
      strokeDasharray={`${progress} 100`} transform="rotate(-90)" />
    {online ? <path d="M-6 0l4 4 8-9" fill="none" stroke="#ffcd56" strokeWidth="2.5" /> :
      <circle r="5" fill="#ffbf38" />}
  </g>;

  return (
    <div className="impact-map" role="group" aria-label="Simulated solar kiosk funding">
      <svg viewBox="0 0 560 460" role="img" aria-label={`Africa simulation. ${count} kiosks serving ${lights} lights. ${site.city}, ${site.country}, ${progress}% funded.`}>
        <defs>
          <radialGradient id="sunlight">
            <stop stopColor="#fff49b" />
            <stop offset=".18" stopColor="#ffbd35" stopOpacity=".86" />
            <stop offset=".53" stopColor="#ff9b16" stopOpacity=".35" />
            <stop offset="1" stopColor="#ff9d13" stopOpacity="0" />
          </radialGradient>
          <g id="lamps" fill="#ffe590">{lamps}</g>
        </defs>
        <g fill="none" stroke="#9cdcc1" strokeOpacity=".13" strokeWidth=".8">
          {[213, 241, 300, 375].map(r => <circle key={r} cx="275" cy="225" r={r} />)}
        </g>
        <image href={africa} width="560" height="460" />
        {sites.slice(0, count).map(({ x, y, city, lights }, i) => (
          <g key={city} transform={`translate(${x} ${y}) rotate(${i * 72})`}>
            <g className={i >= initial && !finished ? "new-light" : ""}>
              <circle r="54" fill="url(#sunlight)" />
              <use href="#lamps" />
            </g>
            <title>{city} · {lights} lights</title>
          </g>
        ))}
        {sites.slice(0, count).map(site => {
          const marker = <g key={site.city} transform={`translate(${site.x} ${site.y})`}>
            <circle r="8" fill="#ffbf38" stroke="#ffedac" />
            <circle r="3" fill="#10272d" />
          </g>;
          return site.mapsUrl ? <a key={site.city} href={site.mapsUrl} target="_blank" rel="noreferrer"
            aria-label={`Open ${site.city}, ${site.country} in Google Maps satellite view`} style={{ cursor: "pointer" }}>
            <title>{`Open ${site.city}, ${site.country} in Google Maps satellite view`}</title>
            {marker}
          </a> : marker;
        })}
        {!finished && (<>
          <path d={`M${site.x} ${site.y} L${labelX + (left ? 128 : 36)} ${labelY + 36}`} stroke="#ffdb82" strokeWidth="1.5" />
          {site.mapsUrl ? <a href={site.mapsUrl} target="_blank" rel="noreferrer"
            aria-label={`Open ${site.city}, ${site.country} in Google Maps satellite view`} style={{ cursor: "pointer" }}>
            <title>{`Open ${site.city}, ${site.country} in Google Maps satellite view`}</title>
            {activeMarker}
          </a> : activeMarker}
          <g transform={`translate(${labelX} ${labelY})`}>
            <rect width="164" height="74" rx="12" fill="#0c272b" stroke="#738875" />
            <text x="14" y="24" fill="#fff" fontSize="14" fontWeight="700">{site.city}, {site.country}</text>
            <text x="14" y="45" fill="#ffd06a" fontSize="13">{online ? `Kiosk · ${site.lights} lights` : `${progress}% funded`}</text>
            <rect x="14" y="56" width="136" height="5" rx="2.5" fill="#365054" />
            <rect x="14" y="56" width={1.36 * progress} height="5" rx="2.5" fill="#f4b83f" />
          </g>
        </>)}
      </svg>
      <div className="impact-count"><span>Simulation</span><strong>{count} kiosks</strong> · {lights.toLocaleString("en-US")} lights</div>
      <button type="button" aria-label={`${action} simulation`} onClick={() => {
        if (finished) setElapsed(0);
        else setPaused(!paused);
      }}>
        <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true">
          {finished ? <path d="M4 10a8 8 0 1 1 1 7M4 4v6h6" fill="none" stroke="currentColor" strokeWidth="2"/> :
            <path d={paused ? "M6 3v18l14-9Z" : "M6 4h4v16H6zM14 4h4v16h-4z"} />}
        </svg>
      </button>
    </div>
  );
}

export function SolarHero() {
  return (
    <section className="solar-hero">
      <div className="solar-copy">
        <p className="eyebrow">Solar lending on Stellar</p>
        <h1>Fund solar kiosks.<br /><span>Light up Africa.</span></h1>
        <p>Fund local kiosks that charge solar lanterns. Track energy production and earn a return as operators repay their loans.</p>
        <a href="#opportunities">Explore loans <span aria-hidden="true">↓</span></a>
      </div>
      <ImpactMap />
    </section>
  );
}
