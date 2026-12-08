interface SplashScreenProps {
  fadingOut: boolean;
}

const NODES = [
  { cx: 29, cy: 34, r: 9.5, delay: '80ms' },
  { cx: 88, cy: 27, r: 9.5, delay: '200ms' },
  { cx: 58, cy: 61, r: 10.5, delay: '320ms' },
  { cx: 27, cy: 90, r: 9.5, delay: '440ms' },
  { cx: 92, cy: 88, r: 9.5, delay: '560ms' },
];

const EDGES = [
  { x1: 29, y1: 34, x2: 88, y2: 27, delay: '480ms' },
  { x1: 29, y1: 34, x2: 58, y2: 61, delay: '550ms' },
  { x1: 88, y1: 27, x2: 58, y2: 61, delay: '620ms' },
  { x1: 58, y1: 61, x2: 27, y2: 90, delay: '690ms' },
  { x1: 58, y1: 61, x2: 92, y2: 88, delay: '760ms' },
  { x1: 29, y1: 34, x2: 27, y2: 90, delay: '820ms' },
  { x1: 88, y1: 27, x2: 92, y2: 88, delay: '880ms' },
  { x1: 27, y1: 90, x2: 92, y2: 88, delay: '930ms' },
];

export function SplashScreen({ fadingOut }: SplashScreenProps) {
  return (
    <div
      role="status"
      aria-label="Loading Meshly"
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#2B2B2B] text-white select-none transition-opacity duration-500 ease-out ${
        fadingOut ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      <div className="flex flex-col items-center px-6">
        <div className="flex items-center gap-4 sm:gap-5">
          {/* 5-node animated mesh mark */}
          <div className="w-20 h-20 sm:w-24 sm:h-24 meshly-pulse">
            <svg viewBox="0 0 120 120" fill="none" className="w-full h-full overflow-visible">
              <g>
                {EDGES.map((edge, idx) => (
                  <line
                    key={idx}
                    x1={edge.x1}
                    y1={edge.y1}
                    x2={edge.x2}
                    y2={edge.y2}
                    pathLength={100}
                    stroke="#FFFFFF"
                    strokeWidth="4.2"
                    strokeLinecap="round"
                    className="meshly-line"
                    style={{ animationDelay: edge.delay }}
                  />
                ))}
              </g>
              <g>
                {NODES.map((node, idx) => (
                  <circle
                    key={idx}
                    cx={node.cx}
                    cy={node.cy}
                    r={node.r}
                    fill="#1F7A7A"
                    stroke="#2FA4A4"
                    strokeWidth="2.2"
                    className="meshly-node"
                    style={{ animationDelay: node.delay }}
                  />
                ))}
              </g>
            </svg>
          </div>

          {/* Wordmark sliding in from the right */}
          <div className="overflow-hidden">
            <h1 className="meshly-wordmark text-4xl sm:text-5xl font-extrabold tracking-tight text-white">
              Meshly
            </h1>
          </div>
        </div>

        {/* Tagline fading in below */}
        <p className="meshly-tagline mt-4 text-sm sm:text-base font-medium tracking-wide text-zinc-300 text-center">
          Bring what matters together.
        </p>
      </div>
    </div>
  );
}
