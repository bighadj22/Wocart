import { useState, type KeyboardEvent } from "react";
import { useLocale } from "@/i18n/react";

export interface Bar {
  key: string;
  value: number;
  /** Under the bar. */
  label: string;
  /** The days it holds, in full. */
  title: string;
  /** What those days came to, line by line. */
  lines: { label: string; value: string }[];
  /** What it is made of, from the bottom up, each by the class that fills it; without them it is one striped bar. */
  parts?: { value: number; fill: string }[];
}

const MOST_LABELS = 7;
/** The chart's height on a phone, in pixels: what a bar's card has to fit in to stand above it. */
const LEAST_HEIGHT = 200;

/**
 * One measure over time as striped bars, one of them solid with its card: the
 * last that holds something, until the pointer or the arrow keys read
 * another; a few bars keep their card for the one that is read, as it would
 * hide the others. Bars made of parts show them one on the other, and the ones
 * not read turn paler. The card stands above its bar, or beside one too tall. A hidden table carries every value for screen readers.
 */
export function BarsChart({ bars, grid, formatTick, average, caption }: { bars: Bar[]; grid: number[]; formatTick: (value: number) => string; average?: { value: number; label: string }; caption: string }) {
  const words = useLocale() === "ar" ? "rtl" : "ltr";
  const [read, setRead] = useState<number | null>(null);
  const last = bars.length - 1;
  const latest = bars.findLastIndex((bar) => bar.value > 0);
  const active = Math.min(read ?? (latest < 0 ? last : latest), last);
  const every = Math.ceil(bars.length / MOST_LABELS);
  const top = grid[grid.length - 1];
  const height = (value: number) => (value / top) * 100;
  const inParts = bars.some((bar) => bar.parts);
  const lit = read !== null || !inParts;
  const shown = read !== null || (lit && bars.length >= MOST_LABELS);
  const before = active > last / 2;
  const card = 34 + 20 * bars[active].lines.length;
  const beside = inParts || (height(bars[active].value) / 100) * LEAST_HEIGHT + 10 + card > LEAST_HEIGHT + 16;

  function step(event: KeyboardEvent) {
    const to = { ArrowLeft: active - 1, ArrowRight: active + 1, Home: 0, End: last }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    setRead(shown ? Math.max(0, to) : active);
  }

  return (
    <div dir="ltr" className="select-none">
      <div role="img" aria-label={caption} tabIndex={0} onKeyDown={step} onBlur={() => setRead(null)} onPointerLeave={() => setRead(null)} className="relative rounded-lg pb-7 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-card">
        <div className="relative h-[200px] sm:h-[236px]">
          {grid.map((line) => (
            <div key={line} className="absolute inset-x-0 h-0" style={{ bottom: `${height(line)}%` }}>
              <span className="absolute left-0 w-11 -translate-y-1/2 whitespace-nowrap text-end text-[11px] tabular-nums text-muted-foreground">
                <bdi dir={words}>{formatTick(line)}</bdi>
              </span>
              <span className={`absolute left-[52px] right-0 border-t border-border ${line === 0 ? "" : "border-dashed"}`} />
            </div>
          ))}
          <div className="absolute inset-y-0 left-[52px] right-0 flex">
            {bars.map((bar, index) => {
              const solid = lit && index === active;
              return (
                <div key={bar.key} data-bar={bar.key} data-active={solid || undefined} onPointerEnter={() => setRead(index)} onPointerDown={() => setRead(index)} className="relative flex min-w-0 flex-1 items-end justify-center">
                  <span className="cf-graph-bar relative block w-[76%] max-w-[34px]" style={{ height: `${height(bar.value)}%`, minHeight: 4, ["--i" as string]: index }}>
                    {bar.value === 0 ? (
                      <span className="absolute inset-0 rounded-full bg-border" />
                    ) : bar.parts ? (
                      <span className={`absolute inset-0 flex flex-col-reverse gap-0.5 overflow-hidden rounded-[10px] transition-opacity duration-200 ${solid || !lit ? "" : "opacity-45"}`}>
                        {bar.parts.map(({ value, fill }) => value > 0 && <span key={fill} className={`min-h-0.5 basis-0 ${fill}`} style={{ flexGrow: value }} />)}
                      </span>
                    ) : (
                      <>
                        <span className="cf-hatch absolute inset-0 rounded-full" />
                        <span className={`cf-solid absolute inset-0 rounded-full transition-opacity duration-200 ${solid ? "" : "opacity-0"}`} />
                      </>
                    )}
                  </span>
                  {(last - index) % every === 0 && (
                    <span className={`absolute top-full mt-2 whitespace-nowrap text-[10px] sm:text-[11px] ${index === last && bars.length > MOST_LABELS ? "max-sm:right-0" : ""} ${bars.length > MOST_LABELS && ((last - index) / every) % 2 === 1 ? "max-sm:hidden" : ""} ${solid ? "font-semibold text-foreground" : "text-muted-foreground"}`}>
                      <bdi dir={words}>{bar.label}</bdi>
                    </span>
                  )}
                </div>
              );
            })}
          </div>
          {average && (
            <div aria-hidden="true" className="pointer-events-none absolute left-[52px] right-0 border-t-[1.5px] border-dashed border-[var(--chart-to_prepare)]" style={{ bottom: `${height(average.value)}%` }}>
              <span dir={words} className="absolute bottom-1 left-0 rounded-md bg-card/90 px-1.5 py-px text-[11px] font-semibold text-foreground shadow-card">
                {average.label}
              </span>
            </div>
          )}
          <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-[52px] right-0">
            {shown && (
              <div
                dir={words}
                className="cf-dock cf-dock-fixed absolute z-10 min-w-[150px] whitespace-nowrap rounded-[14px] px-3 py-2.5 text-xs transition-[left,bottom] duration-200 motion-reduce:transition-none"
                style={
                  beside
                    ? { left: `${((active + (before ? 0 : 1)) / bars.length) * 100}%`, top: 0, transform: before ? "translateX(-100%)" : undefined }
                    : { left: `${((active + 0.5) / bars.length) * 100}%`, bottom: `calc(${height(bars[active].value)}% + 10px)`, transform: `translateX(-${8 + (active / Math.max(1, last)) * 84}%)` }
                }
              >
                <span className="mb-1 block font-semibold">{bars[active].title}</span>
                {bars[active].lines.map((line) => (
                  <span key={line.label} className="flex justify-between gap-5 leading-5">
                    <span className="text-muted-foreground">{line.label}</span>
                    <b className="font-semibold tabular-nums">{line.value}</b>
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
      <table className="sr-only">
        <caption>{caption}</caption>
        <tbody>
          {bars.map((bar) => (
            <tr key={bar.key}>
              <th scope="row">{bar.title}</th>
              <td>{bar.lines.map((line) => `${line.label}: ${line.value}`).join(", ")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
