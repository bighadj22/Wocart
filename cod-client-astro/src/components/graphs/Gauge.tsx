import { useId } from "react";

const TICKS = 31;
const MIDDLE = { x: 120, y: 125 };
const at = (share: number, radius: number) => ({ x: MIDDLE.x - radius * Math.cos(share * Math.PI), y: MIDDLE.y - radius * Math.sin(share * Math.PI) });
const TRACK = "M30 125A90 90 0 0 1 210 125";

function Dial({ percent }: { percent: number | null }) {
  const id = useId();
  const share = (percent ?? 0) / 100;
  const knob = at(share, 90);
  return (
    <svg viewBox="0 0 240 138" aria-hidden="true" className="block h-auto w-full overflow-visible">
      <defs>
        <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="30" x2="210" y1="0" y2="0">
          <stop offset="0" stopColor="var(--tile-4)" />
          <stop offset="0.5" stopColor="var(--tile-3)" />
          <stop offset="1" stopColor="var(--tile-2)" />
        </linearGradient>
      </defs>
      {Array.from({ length: TICKS }, (_, index) => {
        const part = index / (TICKS - 1);
        const [from, to] = [at(part, 104), at(part, index % 5 === 0 ? 114 : 109)];
        return <line key={index} x1={from.x} y1={from.y} x2={to.x} y2={to.y} stroke="var(--foreground)" strokeOpacity={percent !== null && part <= share ? 0.9 : 0.24} strokeWidth="2" strokeLinecap="round" />;
      })}
      <path d={TRACK} fill="none" stroke="var(--subtle)" strokeWidth="16" strokeLinecap="round" />
      {share > 0 && <path d={TRACK} pathLength={1} strokeDasharray={`${share} 1`} fill="none" stroke={`url(#${id})`} strokeWidth="16" strokeLinecap="round" className="cf-graph-line" />}
      {percent !== null && (
        <>
          <circle cx={knob.x} cy={knob.y} r="10" fill="var(--dock)" stroke="var(--foreground)" strokeWidth="3" />
          <circle cx={knob.x} cy={knob.y} r="4" fill="var(--foreground)" />
        </>
      )}
    </svg>
  );
}

/** A share as a half circle around its number, on a dark card (`cf-dock`); null when there is nothing to take a share of. */
export function Gauge({ percent }: { percent: number | null }) {
  return (
    <div dir="ltr" className="relative mx-auto w-full max-w-[280px]">
      <Dial percent={percent} />
      <p className="absolute inset-x-0 bottom-0 text-center text-[36px] font-semibold leading-none tabular-nums tracking-[-0.035em]">{percent === null ? "—" : `${percent}%`}</p>
    </div>
  );
}
