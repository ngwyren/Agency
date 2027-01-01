import { Composition } from "remotion";
import { S001 } from "./S001/S001";
import { S003 } from "./S003/S003";

export const RemotionRoot: React.FC = () => (
  <>
    <Composition id="S001" component={S001} durationInFrames={810} fps={30} width={1080} height={1920} defaultProps={{ samples: 24 }} />
    <Composition id="S003" component={S003} durationInFrames={825} fps={30} width={1080} height={1920} defaultProps={{ samples: 24 }} />
  </>
);
