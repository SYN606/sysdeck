interface AreaSparklineProps {
  data: number[];
  max?: number;
  strokeColor: string;
  fillId: string;
  gradientFrom: string;
  gradientTo: string;
}

export default function AreaSparkline({
  data,
  max = 100,
  strokeColor,
  fillId,
  gradientFrom,
  gradientTo,
}: AreaSparklineProps) {
  const width = 360;
  const height = 100;
  const safeData = data.length >= 2 ? data : [0, ...data];
  const stepX = width / Math.max(1, safeData.length - 1);

  const points = safeData.map((val, idx) => {
    const clamped = Math.max(0, Math.min(max, val));
    const x = idx * stepX;
    const y = height - (clamped / max) * (height - 10) - 5;
    return { x, y };
  });

  const linePath = points
    .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(" ");

  const areaPath = `${linePath} L ${width} ${height} L 0 ${height} Z`;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className="h-28 w-full overflow-visible"
    >
      <defs>
        <linearGradient id={fillId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={gradientFrom} stopOpacity="0.45" />
          <stop offset="100%" stopColor={gradientTo} stopOpacity="0.0" />
        </linearGradient>
      </defs>

      {/* Subtle horizontal reference lines */}
      <line x1="0" y1="25" x2={width} y2="25" stroke="rgba(255,255,255,0.06)" strokeDasharray="4 4" />
      <line x1="0" y1="55" x2={width} y2="55" stroke="rgba(255,255,255,0.06)" strokeDasharray="4 4" />
      <line x1="0" y1="85" x2={width} y2="85" stroke="rgba(255,255,255,0.06)" strokeDasharray="4 4" />

      <path d={areaPath} fill={`url(#${fillId})`} />
      <path
        d={linePath}
        fill="none"
        stroke={strokeColor}
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
