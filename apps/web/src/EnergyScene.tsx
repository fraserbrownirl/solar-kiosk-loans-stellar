import { formatKwh } from "@solar/shared";

const FULL_KWH = 40;

// Each battery leaves the kiosk, reaches its home, and the lights come on.
const homes = [
  { x: 792, y: 246, scale: 0.86, leaves: 4, arrives: 12 },
  { x: 884, y: 254, scale: 1.16, leaves: 16, arrives: 24 },
  { x: 1004, y: 247, scale: 0.92, leaves: 28, arrives: 36 },
];

function Acacia({ x, y, scale }: { x: number; y: number; scale: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`} fill="#0f3734">
      <path d="M-3 0C-1-20-2-30-14-46l3-2C-3-39 0-34 1-28 4-36 9-42 16-48l3 2C7-34 4-20 5 0Z" />
      <path d="M-44-46c4-13 22-17 34-16 10-9 34-8 41 2 12 0 20 6 21 14-26 5-70 5-96 0Z" />
    </g>
  );
}

function SolarModule({ x }: { x: number }) {
  return (
    <g transform={`translate(${x} 0)`}>
      <rect
        width="62"
        height="88"
        rx="2"
        fill="url(#scene-panel)"
        stroke="#d5e5df"
        strokeWidth="2.5"
      />
      <path
        d="M21 1v86M41 1v86M1 18h60M1 36h60M1 53h60M1 71h60"
        stroke="#8fc4cf"
        strokeOpacity=".45"
      />
      <path d="M6 88L38 0h15L21 88Z" fill="#fff" opacity=".09" />
    </g>
  );
}

function Battery({ level }: { level: number }) {
  return (
    <>
      <rect x="4" y="-3" width="6" height="4" rx="1" fill="#c7dad6" />
      <rect width="14" height="25" rx="2.5" fill="#0e2930" stroke="#c7dad6" strokeWidth="1.3" />
      <rect x="2.5" y={22.5 - 20 * level} width="9" height={20 * level} rx="1" fill="#55c99a" />
    </>
  );
}

export function EnergyScene({
  wh,
  label,
  charging,
}: {
  wh: bigint;
  label: string;
  charging: boolean;
}) {
  const kwh = Number(wh) / 1000;
  const reading = formatKwh(wh, 3);
  return (
    <div className="scene-canvas">
      <svg viewBox="0 0 1100 304" role="img" aria-label={label}>
        <defs>
          <linearGradient id="scene-sky" x2="0" y2="1">
            <stop stopColor="#113940" />
            <stop offset=".55" stopColor="#2a6660" />
            <stop offset="1" stopColor="#d79a4c" />
          </linearGradient>
          <radialGradient id="scene-sun">
            <stop stopColor="#ffe28f" stopOpacity=".85" />
            <stop offset=".35" stopColor="#ffc34c" stopOpacity=".32" />
            <stop offset="1" stopColor="#ffc34c" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="scene-lamp">
            <stop stopColor="#fff0b0" stopOpacity=".95" />
            <stop offset=".4" stopColor="#ffc34c" stopOpacity=".4" />
            <stop offset="1" stopColor="#ffc34c" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="scene-panel" x2="1" y2="1">
            <stop stopColor="#2b6c93" />
            <stop offset="1" stopColor="#12344f" />
          </linearGradient>
          <linearGradient id="scene-earth" x2="0" y2="1">
            <stop stopColor="#8a4a2b" />
            <stop offset="1" stopColor="#4c2a20" />
          </linearGradient>
          <linearGradient id="scene-wall" x2="1">
            <stop stopColor="#f3e8cf" />
            <stop offset="1" stopColor="#d9c7a3" />
          </linearGradient>
          <linearGradient id="scene-thatch" x2="0" y2="1">
            <stop stopColor="#d9ab61" />
            <stop offset="1" stopColor="#94652f" />
          </linearGradient>
          <clipPath id="scene-clip">
            <rect width="1100" height="304" rx="14" />
          </clipPath>
        </defs>
        <g clipPath="url(#scene-clip)">
          <rect width="1100" height="304" fill="url(#scene-sky)" />
          <circle cx="86" cy="82" r="150" fill="url(#scene-sun)" />
          <circle cx="86" cy="82" r="27" fill="#ffd267" />
          <path
            d="M0 214C120 190 210 204 320 178 390 162 420 138 470 128l34-3c60 14 100 52 190 62 110 10 190-26 270-22 60 3 100 16 136 24v90H0Z"
            fill="#225954"
          />
          <path
            d="M0 236c150-26 290-14 430-26 170-14 320 14 440 0 90-10 170-8 230 4v70H0Z"
            fill="#17474a"
          />
          <Acacia x={392} y={240} scale={1.05} />
          <Acacia x={752} y={236} scale={0.8} />
          <Acacia x={1072} y={240} scale={1.1} />
          <path d="M0 250c180-8 360-4 560-5 220-1 380-5 540 4v55H0Z" fill="url(#scene-earth)" />

          <g className="solar-panels">
            <path
              d="M172 214v40M250 214v40M318 214v40M172 254l24-40M250 254l24-40"
              stroke="#a9bdb8"
              strokeWidth="4"
              strokeLinecap="round"
            />
            <g transform="translate(160 128) skewX(-13)">
              <SolarModule x={0} />
              <SolarModule x={65} />
              <SolarModule x={130} />
            </g>
          </g>

          <path
            d="M318 248v16h138v-14"
            fill="none"
            stroke="#2c1a15"
            strokeWidth="7"
            strokeLinejoin="round"
          />
          <path className={`scene-cable ${charging ? "is-active" : ""}`} d="M318 248v16h138v-14" />

          <g className="kiosk" transform="translate(440 94)">
            <ellipse cx="121" cy="160" rx="132" ry="7" fill="#2c1a15" opacity=".45" />
            <rect x="10" y="44" width="222" height="114" fill="url(#scene-wall)" />
            <path d="M10 128h222v30H10Z" fill="#167c64" />
            <rect x="24" y="58" width="128" height="58" fill="#4a3017" />
            <rect
              x="24"
              y="58"
              width="128"
              height="58"
              fill="#ffc34c"
              opacity={0.12 + (0.28 * kwh) / FULL_KWH}
            />
            {[34, 53, 72, 91].map((x, index) => (
              <g key={x} transform={`translate(${x} 88)`}>
                <Battery level={Math.min(1, 0.12 + kwh / (24 + index * 5))} />
              </g>
            ))}
            <path d="M113 116c0-16 5-22 17-22s17 6 17 22Z" fill="#f4b83f" />
            <path d="M126 86h8v10l-4 3-4-3Z" fill="#5a3522" />
            <circle cx="130" cy="80" r="8.5" fill="#6d432b" />
            <path d="M121 79c-1-13 19-13 18 0-5-5-13-5-18 0Z" fill="#20130e" />
            <rect x="17" y="114" width="142" height="8" rx="2" fill="#7b4a2a" />
            {[0, 1, 2, 3, 4, 5, 6, 7].map((stripe) => (
              <path
                key={stripe}
                d={`M${20 + stripe * 17} 52h17v13a8.5 7 0 0 1-17 0Z`}
                fill={stripe % 2 ? "#fff6df" : "#f4b83f"}
              />
            ))}
            <path d="M-8 52L16 14h210l24 38Z" fill="#a9502d" />
            <path
              d="M34 14L16 52M64 14L52 52M94 14L87 52M121 14v38M148 14l7 38M178 14l12 38M208 14l18 38"
              stroke="#7d3820"
              strokeWidth="2"
            />
            <path d="M-8 52h258" stroke="#6b301c" strokeWidth="4" />
            <rect x="62" y="20" width="118" height="24" rx="4" fill="#0e2930" />
            <text className="kiosk-sign" x="121" y="36.5" textAnchor="middle">
              SOLAR KIOSK
            </text>
            <path d="M193 106v50" stroke="#53676a" strokeWidth="4" />
            <rect
              x="168"
              y="66"
              width="52"
              height="42"
              rx="5"
              fill="#2368a8"
              stroke="#164a7b"
              strokeWidth="1.5"
            />
            <rect x="174" y="72" width="40" height="17" rx="2" fill="#dff3e6" />
            <text className="controller-reading" x="194" y="84.5" textAnchor="middle">
              {kwh.toFixed(1)}
            </text>
            <circle cx="180" cy="99" r="3" fill="#55c99a" />
            <path d="M190 99h22" stroke="#a9cdec" strokeWidth="2.5" strokeLinecap="round" />
          </g>

          <path d="M660 181h42V84" fill="none" stroke="#fff6df" strokeWidth="1.5" />
          <circle cx="660" cy="181" r="3.5" fill="#fff6df" />
          <g transform="translate(690 34)">
            <rect
              width="172"
              height="50"
              rx="9"
              fill="#0b242a"
              stroke="#ffce68"
              strokeOpacity=".55"
            />
            <text className="callout-label" x="14" y="20">
              Victron controller
            </text>
            <text className="callout-value" x="14" y="39">
              {reading} kWh
            </text>
          </g>

          <path
            d="M690 268c80 4 240 4 360 0"
            fill="none"
            stroke="#e0a878"
            strokeOpacity=".5"
            strokeWidth="3"
            strokeDasharray="2 9"
            strokeLinecap="round"
          />
          {homes.map((home) => {
            const lit = kwh >= home.arrives;
            return (
              <g
                key={home.x}
                className={`household ${lit ? "is-lit" : ""}`}
                transform={`translate(${home.x} ${home.y}) scale(${home.scale})`}
              >
                <ellipse cx="38" cy="1" rx="48" ry="5" fill="#2c1a15" opacity=".4" />
                <path d="M4-46h68V0H4Z" fill="#cdbf98" />
                <path d="M4-10h68V0H4Z" fill="#a0593a" />
                <rect x="14" y="-34" width="18" height="34" rx="2" fill="#5b3623" />
                <rect className="home-window" x="44" y="-33" width="18" height="16" rx="2" />
                <path d="M53-33v16M44-25h18" stroke="#5b3623" strokeWidth="1.5" />
                <path
                  d="M-12-42C8-62 26-84 38-92 50-84 68-62 88-42 60-36 16-36-12-42Z"
                  fill="url(#scene-thatch)"
                />
                <path
                  d="M38-90L10-42M38-90L26-39M38-90l12 51M38-90l28 48"
                  stroke="#7c5226"
                  strokeOpacity=".55"
                  strokeWidth="1.5"
                />
                <circle className="home-glow" cx="53" cy="-25" r="46" fill="url(#scene-lamp)" />
              </g>
            );
          })}
          {homes.map((home) => {
            const progress = Math.max(
              0,
              Math.min(1, (kwh - home.leaves) / (home.arrives - home.leaves)),
            );
            const target = home.x + 80 * home.scale;
            return (
              <g
                key={home.x}
                className="delivered-battery"
                opacity={progress > 0 ? 1 : 0}
                style={{
                  transform: `translate(${690 + (target - 690) * progress}px, ${245 - Math.sin(progress * Math.PI * 6) ** 2 * 3}px)`,
                }}
              >
                <Battery level={1} />
              </g>
            );
          })}

          <g className="scene-labels" textAnchor="middle">
            <text x="240" y="288">
              Solar panels
            </text>
            <text x="561" y="288">
              Kiosk operator charges batteries
            </text>
            <text x="930" y="288">
              Households take batteries home
            </text>
          </g>
        </g>
      </svg>
    </div>
  );
}
