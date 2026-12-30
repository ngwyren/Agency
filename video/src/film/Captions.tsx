/* Captions two to four words at a time; the word being said is lit. Words that belong together stay together. */
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";

export type Word = { line: string; text: string; start: number; end: number };

const pages = (words: Word[], breaks: Record<string, number[]>) => {
  const out: Word[][] = [];
  for (const line of [...new Set(words.map((w) => w.line))]) {
    const all = words.filter((w) => w.line === line);
    let i = 0;
    for (const n of breaks[line] ?? [all.length]) {
      out.push(all.slice(i, i + n));
      i += n;
    }
  }
  return out;
};

export const Captions: React.FC<{
  readonly words: Word[];
  readonly breaks: Record<string, number[]>;
  readonly middle: number;
  readonly loopAt: number; // seconds: from here on the caption is the first one again
}> = ({ words, breaks, middle, loopAt }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  // the last frames are the first ones, so the film loops
  const t = frame / fps >= loopAt ? 0 : frame / fps;
  const all = pages(words, breaks);
  const at = all.findIndex((p, i) => {
    const until = Math.min(p[p.length - 1].end + 0.35, all[i + 1]?.[0].start ?? Infinity);
    return t >= (i ? p[0].start - 0.04 : 0) && t < until - 0.04;
  });
  if (at < 0) return null;
  const page = all[at];
  const pop = at === 0 ? 1 : spring({ frame: frame - Math.round((page[0].start - 0.04) * fps), fps, config: { damping: 17, stiffness: 260, mass: 0.6 } });
  return (
    <div style={{ position: "absolute", left: 54, right: 140, top: middle - 120, height: 240, display: "flex", justifyContent: "center", alignItems: "center" }}>
      <div
        style={{
          fontFamily: "BVP",
          fontSize: 92,
          lineHeight: 1.14,
          letterSpacing: "-0.02em",
          textAlign: "center",
          scale: interpolate(pop, [0, 1], [0.86, 1]),
          translate: `0px ${interpolate(pop, [0, 1], [18, 0])}px`,
        }}
      >
        {page.map((w, i) => {
          const on = (t >= w.start - 0.04 || (at === 0 && i === 0)) && t < (page[i + 1] ? page[i + 1].start - 0.04 : Infinity);
          return (
            <span
              key={`${w.line}${w.start}`}
              style={{
                display: "inline-block",
                padding: "0 13px 6px",
                borderRadius: 22,
                color: on ? "#ffffff" : "#0b1f8f",
                background: on ? "#1f45f0" : "transparent",
              }}
            >
              {w.text}
            </span>
          );
        })}
      </div>
    </div>
  );
};
