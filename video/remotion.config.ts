import { Config } from "@remotion/cli/config";
import { existsSync } from "node:fs";

Config.setRspack(true);
Config.setVideoImageFormat("jpeg");
Config.setJpegQuality(96);
Config.setOverwriteOutput(true);
Config.setChromiumOpenGlRenderer("swangle"); // machines without a graphics card
// the cloud machine cannot download Remotion's own browser; it has this one
const chromium = "/opt/pw-browsers/chromium_headless_shell";
if (process.env.FILM_BROWSER) Config.setBrowserExecutable(process.env.FILM_BROWSER);
else if (existsSync(chromium)) Config.setBrowserExecutable("/opt/pw-browsers/chromium");
