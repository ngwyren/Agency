import { Audio } from "@remotion/media";
import { AbsoluteFill, staticFile } from "remotion";
import { Captions } from "../film/Captions";
import { Film } from "../film/Film";
import { build } from "./scenes";
import words from "./words.json";

// from here on the film is its first frame again; "Me?" has been said by then (27.12)
const LOOP_AT = 27.2;

// how many words each caption holds, line by line
const BREAKS = {
  L1: [3, 4, 4],
  L2: [2, 3, 2, 2],
  L3: [2, 3, 2, 2],
  L4: [4, 3],
  L5: [2, 2, 2, 2],
  L6: [3, 3],
  L7: [2, 2, 2],
  L8: [2, 2],
  L9: [3, 2, 2, 2, 3, 2],
  L10: [1],
};

export const S003: React.FC<{ readonly samples: number }> = ({ samples }) => (
  <AbsoluteFill style={{ backgroundColor: "#e9f0ff" }}>
    <style>{`@font-face{font-family:BVP;src:url(${staticFile("BeVietnamPro-ExtraBold.ttf")})}`}</style>
    <Film build={build} samples={samples} loopAt={LOOP_AT} />
    <Captions words={words} breaks={BREAKS} middle={1344} loopAt={LOOP_AT} />
    <Audio name="Voice, music and effects" src={staticFile("S003/mix.wav")} />
  </AbsoluteFill>
);
