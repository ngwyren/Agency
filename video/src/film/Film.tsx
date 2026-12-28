/* A three.js film as a Remotion layer: drawn afresh for every frame from the time alone.
   The picture is copied into a plain canvas: the browser's screenshot sometimes tears a live WebGL one. */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { continueRender, delayRender, staticFile, useCurrentFrame, useVideoConfig } from "remotion";
import { makeKit } from "./kit";

type Pose = (t: number, view: unknown) => void;
type Kit = Awaited<ReturnType<typeof makeKit>>;
export type Build = (kit: Kit) => Pose;

export const Film: React.FC<{ readonly build: Build; readonly samples: number; readonly loopAt: number }> = ({ build, samples, loopAt }) => {
  const now = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const frame = now >= Math.round(loopAt * fps) ? 0 : now; // from here on it is the first frame again
  const host = useRef<HTMLCanvasElement>(null);
  const [film, setFilm] = useState<{ kit: Kit; pose: Pose } | null>(null);
  const [handle] = useState(() => delayRender("building the 3D set", { timeoutInMilliseconds: 60000 }));

  useEffect(() => {
    let gone = false;
    makeKit(staticFile("BeVietnamPro-ExtraBold.ttf")).then((kit) => {
      if (gone) return kit.r.dispose();
      setFilm({ kit, pose: build(kit) });
      continueRender(handle);
    });
    return () => {
      gone = true;
    };
  }, [build, handle]);

  useLayoutEffect(() => {
    if (!film) return;
    film.kit.render(frame / fps, film.pose, { n: samples, seed: frame % 97, shutter: 0.5 / fps });
    host.current?.getContext("2d", { willReadFrequently: true })?.drawImage(film.kit.r.domElement, 0, 0);
  }, [film, fps, frame, samples]);

  return <canvas ref={host} width={width} height={height} style={{ position: "absolute", inset: 0 }} />;
};
