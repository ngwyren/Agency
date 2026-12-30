import { Audio } from "@remotion/media";
import { AbsoluteFill, staticFile } from "remotion";
import { Captions } from "../film/Captions";
import { Film } from "../film/Film";
import { build } from "./scenes";
import words from "./words.json";

// how many words each caption holds, line by line
const BREAKS = {
  L1: [3, 3],
  L2: [3],
  L3: [3, 2, 3, 1],
  L4: [3, 2, 3, 3, 3, 3],
  L5: [3, 2, 2],
  L6: [3, 3, 1, 2],
  L7: [3, 2, 2, 2],
  L8: [2, 3, 2, 2],
  L9: [2],
};

export const S001: React.FC<{ readonly samples: number }> = ({ samples }) => (
  <AbsoluteFill style={{ backgroundColor: "#e9f0ff" }}>
    <style>{`@font-face{font-family:BVP;src:url(${staticFile("BeVietnamPro-ExtraBold.ttf")})}`}</style>
    <Film build={build} samples={samples} loopAt={26.7} />
    <Captions words={words} breaks={BREAKS} middle={1344} loopAt={26.7} />
    <Audio name="Voice, music and effects" src={staticFile("S001/mix.wav")} />
  </AbsoluteFill>
);
