import { Composition } from "remotion";
import { S001 } from "./S001/S001";

export const RemotionRoot: React.FC = () => (
  <Composition id="S001" component={S001} durationInFrames={810} fps={30} width={1080} height={1920} defaultProps={{ samples: 24 }} />
);
