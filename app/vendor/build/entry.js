/* Entry of the three.js bundle the app loads as vendor/three-r188dev-webgpu.min.js: what the app uses, as window.THREE. */
import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { MapControls } from 'three/addons/controls/MapControls.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { ssr } from 'three/addons/tsl/display/SSRNode.js';
import { traa } from 'three/addons/tsl/display/TRAANode.js';
import { taau } from 'three/addons/tsl/display/TAAUNode.js';
import { smaa } from 'three/addons/tsl/display/SMAANode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
window.THREE = Object.assign({}, THREE, { TSL, MeshoptDecoder, MapControls, OrbitControls, GLTFLoader, RoundedBoxGeometry, BufferGeometryUtils, SkeletonUtils, FX: { ao, ssr, traa, taau, smaa, bloom } });
