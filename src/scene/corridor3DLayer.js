import * as THREE from 'three';
import maplibregl from 'maplibre-gl';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { withAssetVer } from './assetVersion.js';

/**
 * Real Revit 2025 LOD 400 GLB Custom Layer for MapLibre GL.
 * - Host scene uses Right-Handed ENU meters (+X East, +Y North, +Z Up) relative to Master Origin (E0=509550, N0=2411910).
 * - Uses exact ENU Mercator Jacobian scaling + grid convergence at PS and OF anchors (< 7 mm tie-in alignment).
 * - All 6 model wrappers share a UNIFIED Z = -3.02 m grounded datum in BOTH modes (0.000 m vertical shear).
 * - In Surface Mode (corridor_xray), groundClipPlane (Z >= -0.08 m) selectively clips basements, shafts, and foundations
 *   on PS, OF, AV, and TB while keeping 1-FM & 2-FMa force mains unclipped along the subsurface corridor.
 */
export function createCorridor3DLayer(bundleMeta, onProgress, onReady) {
  const originLngLat = [bundleMeta.origin_utm.lng, bundleMeta.origin_utm.lat];
  const originMerc = maplibregl.MercatorCoordinate.fromLngLat(originLngLat, 0);
  const meterScale = originMerc.meterInMercatorCoordinateUnits();

  const lngLatToEnuXY = (lng, lat) => {
    const mc = maplibregl.MercatorCoordinate.fromLngLat([lng, lat], 0);
    return [(mc.x - originMerc.x) / meterScale, (originMerc.y - mc.y) / meterScale, mc];
  };

  let mapRef = null;
  let renderer = null;
  let envRT = null;
  let animHandle = null;
  let isDisposed = false;
  let currentElevMode = 'corridor_xray';

  const scene = new THREE.Scene();
  const camera = new THREE.Camera();

  // Jeddah Architectural Daylight Rig
  const hemi = new THREE.HemisphereLight(0xf8fafc, 0x334155, 1.35);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfffbeb, 2.2);
  sun.position.set(1.2, -0.9, 1.8);
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0xbae6fd, 0.75);
  fill.position.set(-1.1, 1.0, 1.1);
  scene.add(fill);

  // Horizontal ground clipping plane in ENU Z-up: keeps everything at/above ground (Z >= -0.08 m)
  const groundClipPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0.08);
  const clippableMats = [];

  // Exact WGS84 anchor coordinates derived from verified UTM anchors + Mercator ENU Jacobian
  const psAnchor = lngLatToEnuXY(39.092908322, 21.811146574);
  const ofAnchor = lngLatToEnuXY(39.027931334, 21.804420939);
  const ofScale = ofAnchor[2].meterInMercatorCoordinateUnits() / meterScale;

  const UNIFIED_GROUND_Z = -3.02;

  // Grounding & Layer Root Wrappers (ALL unified at -3.02 m so PS, FM, TB, and OF have 0.000 m vertical shear)
  const siteAnchor = new THREE.Group();
  siteAnchor.position.set(0, 0, UNIFIED_GROUND_Z);
  scene.add(siteAnchor);

  const psWorldGroup = new THREE.Group();
  psWorldGroup.position.set(psAnchor[0], psAnchor[1], UNIFIED_GROUND_Z);
  psWorldGroup.scale.set(0.9999366, 1.0057485, 1.0);
  scene.add(psWorldGroup);

  const psAnchorGroup = new THREE.Group();
  psAnchorGroup.rotation.z = THREE.MathUtils.degToRad(2.064 - 0.0349);
  psWorldGroup.add(psAnchorGroup);

  const fmAnchorGroup = new THREE.Group();
  fmAnchorGroup.position.set(0, 0, UNIFIED_GROUND_Z);
  scene.add(fmAnchorGroup);

  const avWorldGroup = new THREE.Group();
  avWorldGroup.position.set(0, 0, UNIFIED_GROUND_Z);
  scene.add(avWorldGroup);
  const avYupWrapper = new THREE.Group();
  avYupWrapper.rotation.x = Math.PI / 2;
  avWorldGroup.add(avYupWrapper);

  const tbWorldGroup = new THREE.Group();
  tbWorldGroup.position.set(0, 0, UNIFIED_GROUND_Z);
  scene.add(tbWorldGroup);
  const tbYupWrapper = new THREE.Group();
  tbYupWrapper.rotation.x = Math.PI / 2;
  tbWorldGroup.add(tbYupWrapper);

  const ofWorldGroup = new THREE.Group();
  ofWorldGroup.position.set(ofAnchor[0], ofAnchor[1], UNIFIED_GROUND_Z);
  ofWorldGroup.scale.set(0.9999380 * ofScale, 1.0057504 * ofScale, 1.0);
  scene.add(ofWorldGroup);

  const ofAnchorGroup = new THREE.Group();
  ofAnchorGroup.rotation.z = THREE.MathUtils.degToRad(35.7814 - 0.01062);
  ofWorldGroup.add(ofAnchorGroup);

  // Animated hydraulic flow pulses along 1-FM & 2-FMa (compact r=1.15m inside DN2800 bore)
  const flowPulses = [];
  const flowGroup = new THREE.Group();
  fmAnchorGroup.add(flowGroup);

  const setupFlowPulses = (pipelines) => {
    const pulseGeo = new THREE.SphereGeometry(1.15, 12, 12);
    const pulseMat1 = new THREE.MeshBasicMaterial({ color: 0xfef08a });
    const pulseMat2 = new THREE.MeshBasicMaterial({ color: 0xfde047 });
    [
      ['1FM', pulseMat1],
      ['2FMa', pulseMat2],
    ].forEach(([key, mat]) => {
      const nodes = pipelines[key]?.nodes;
      if (!nodes || nodes.length < 2) return;
      const pts = nodes.map((n) => {
        const [ex, ny] = lngLatToEnuXY(n[0], n[1]);
        return new THREE.Vector3(ex, ny, n[2]);
      });
      const segLens = [];
      let total = 0;
      for (let i = 0; i < pts.length - 1; i++) {
        const L = pts[i].distanceTo(pts[i + 1]);
        segLens.push(L);
        total += L;
      }
      const numPulses = 14;
      for (let p = 0; p < numPulses; p++) {
        const m = new THREE.Mesh(pulseGeo, mat);
        flowGroup.add(m);
        flowPulses.push({ mesh: m, pts, segLens, total, offset: p / numPulses, key });
      }
    });
  };

  const samplePolyline = (pts, segLens, targetDist) => {
    let acc = 0;
    for (let i = 0; i < segLens.length; i++) {
      const L = segLens[i];
      if (acc + L >= targetDist || i === segLens.length - 1) {
        const t = L > 1e-4 ? Math.max(0, Math.min(1, (targetDist - acc) / L)) : 0;
        return new THREE.Vector3().lerpVectors(pts[i], pts[i + 1], t);
      }
      acc += L;
    }
    return pts[0];
  };

  // Visibility registry mapped by node names inside GLBs
  const namedNodes = {
    site: null,
    ps: null,
    fm1: null,
    fm2: null,
    av: null,
    tb: null,
    of_permanent: null,
    of_side_wings: null,
    of_secant: null,
    of_seabed: null,
    of_water: null,
  };

  const syncClippingState = () => {
    const activePlanes = currentElevMode === 'corridor_xray' ? [groundClipPlane] : [];
    for (const mat of clippableMats) {
      mat.clippingPlanes = activePlanes;
      mat.needsUpdate = true;
    }
  };

  const hasAncestorNamed = (obj, names) => {
    let cur = obj;
    while (cur) {
      if (cur.name && names.includes(cur.name)) return true;
      cur = cur.parent;
    }
    return false;
  };

  const loader = new GLTFLoader();
  const loadedModels = {}; // name -> gltf.scene

  const loadAllModels = async () => {
    const specs = [
      { key: 'site', url: withAssetVer('./models/site_compound.glb'), parent: siteAnchor, label: 'مباني وساحات المحطة', clip: false },
      { key: 'of',   url: withAssetVer('./models/outfall_lod400.glb'), parent: ofAnchorGroup, label: 'المصب البحري LOD 400', clip: true },
      { key: 'fm',   url: withAssetVer('./models/fm_corridor_lod400.glb'), parent: fmAnchorGroup, label: 'خطوط الطرد وغرف الهواء', clip: true },
      { key: 'ps',   url: withAssetVer('./models/ps_lod400.glb'), parent: psAnchorGroup, label: 'محطة الضخ LOD 400 (7,263 عنصراً)', clip: true },
    ];

    let doneCount = 0;
    if (onProgress) onProgress(`جاري تحميل 4 مجسمات Revit LOD 400...`);
    await Promise.all(
      specs.map(async (sp) => {
        const gltf = await loader.loadAsync(sp.url);
        if (isDisposed) return;

        const modelRoot = gltf.scene;
        // Rotate Y-up glTF (+90 deg around X) into Z-up Right-Handed ENU
        modelRoot.rotation.x = Math.PI / 2;
        modelRoot.traverse((obj) => {
          if (obj.isMesh && obj.material) {
            obj.material.side = THREE.DoubleSide;
            obj.frustumCulled = false;
            // Clip PS, OF, AV, and TB below surface NGL; keep 1-FM & 2-FMa unclipped so subsurface corridor ties in 1:1
            const isForceMainPipe = sp.key === 'fm' && hasAncestorNamed(obj, ['fm1', 'fm2']);
            if (sp.clip && !isForceMainPipe) {
              clippableMats.push(obj.material);
              if (currentElevMode === 'corridor_xray') {
                obj.material.clippingPlanes = [groundClipPlane];
              }
            }
          }
          if (obj.name && obj.name in namedNodes) {
            namedNodes[obj.name] = obj;
          }
        });

        if (sp.key === 'site') namedNodes.site = modelRoot;
        if (sp.key === 'ps') namedNodes.ps = modelRoot;

        sp.parent.add(modelRoot);

        // Reparent AV chambers and Thrust Blocks into dedicated ground-level groups
        if (sp.key === 'fm') {
          if (namedNodes.av) avYupWrapper.add(namedNodes.av);
          if (namedNodes.tb) tbYupWrapper.add(namedNodes.tb);
        }

        loadedModels[sp.key] = gltf;
        doneCount += 1;
        if (onProgress) onProgress(`تم تحميل ${sp.label} (${doneCount}/${specs.length})`);
        if (mapRef) mapRef.triggerRepaint();
      })
    );

    // Default-hide all underground / buried / synthetic elements on the surface map
    if (namedNodes.tb) namedNodes.tb.visible = false;
    if (namedNodes.of_secant) namedNodes.of_secant.visible = false;
    if (namedNodes.of_seabed) namedNodes.of_seabed.visible = false;
    if (namedNodes.of_water) namedNodes.of_water.visible = false;
    if (namedNodes.of_side_wings) namedNodes.of_side_wings.visible = false;

    if (onReady && !isDisposed) onReady(loadedModels);
    if (mapRef) mapRef.triggerRepaint();
  };

  const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let t0 = performance.now();

  const customLayer = {
    id: 'swri-corridor-3d',
    type: 'custom',
    renderingMode: '3d',

    onAdd(map, gl) {
      mapRef = map;
      renderer = new THREE.WebGLRenderer({
        canvas: map.getCanvas(),
        context: gl,
        antialias: true,
      });
      renderer.autoClear = false;
      renderer.localClippingEnabled = true;
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.15;

      try {
        renderer.resetState();
        const pmrem = new THREE.PMREMGenerator(renderer);
        envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
        scene.environment = envRT.texture;
        scene.environmentIntensity = 0.85;
        pmrem.dispose();
        renderer.resetState();
      } catch (e) {
        console.warn('PMREM fallback to direct lights:', e);
      }

      loadAllModels().catch((err) => {
        console.error('GLB Load Error:', err);
        if (onProgress) onProgress(`تعذر تحميل ملفات 3D: ${err.message}`);
      });

      if (!reducedMotion) {
        const tick = () => {
          if (isDisposed) return;
          if (flowPulses.length > 0 && flowGroup.visible) {
            const elapsed = (performance.now() - t0) * 0.000045;
            for (const fp of flowPulses) {
              const frac = (fp.offset + elapsed) % 1.0;
              const p = samplePolyline(fp.pts, fp.segLens, frac * fp.total);
              fp.mesh.position.copy(p);
            }
            if (mapRef) mapRef.triggerRepaint();
          }
          animHandle = requestAnimationFrame(tick);
        };
        animHandle = requestAnimationFrame(tick);
      }
    },

    render(gl, options) {
      if (!renderer || isDisposed) return;
      const mvp = options?.defaultProjectionData?.mainMatrix ?? options?.modelViewProjectionMatrix ?? options;
      const projMat = new THREE.Matrix4().fromArray(mvp);
      // Right-Handed ENU mapping (+X=East, +Y=North=-South_Mercator, +Z=Up)
      const modelMat = new THREE.Matrix4()
        .makeTranslation(originMerc.x, originMerc.y, 0)
        .scale(new THREE.Vector3(meterScale, -meterScale, meterScale));
      camera.projectionMatrix = projMat.multiply(modelMat);
      renderer.resetState();
      renderer.render(scene, camera);
    },

    onRemove() {
      isDisposed = true;
      if (animHandle) cancelAnimationFrame(animHandle);
      scene.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
      if (envRT) envRT.dispose();
      if (renderer) renderer.dispose();
    },

    setPipelinesForFlow(pipelines) {
      setupFlowPulses(pipelines);
    },

    setElevationMode(mode) {
      currentElevMode = mode;
      // All 6 groups remain on unified Z = -3.02 m (zero vertical shear in both modes);
      // true_datum disables ground clipping to reveal full 1:1 underground tie-ins, foundations & thrust blocks.
      syncClippingState();
      if (mapRef) mapRef.triggerRepaint();
    },

    setLayerVisible(key, visible) {
      const v = Boolean(visible);
      if (key === 'ps') {
        if (namedNodes.ps) namedNodes.ps.visible = v;
      } else if (key === 'site') {
        if (namedNodes.site) namedNodes.site.visible = v;
      } else if (key === 'of') {
        if (namedNodes.of_permanent) namedNodes.of_permanent.visible = v;
      } else if (key === 'secant') {
        if (namedNodes.of_secant) namedNodes.of_secant.visible = v;
        if (namedNodes.of_side_wings) namedNodes.of_side_wings.visible = v;
      } else if (key === 'fm1') {
        if (namedNodes.fm1) namedNodes.fm1.visible = v;
        flowPulses.filter((p) => p.key === '1FM').forEach((p) => { p.mesh.visible = v; });
      } else if (key === 'fm2') {
        if (namedNodes.fm2) namedNodes.fm2.visible = v;
        flowPulses.filter((p) => p.key === '2FMa').forEach((p) => { p.mesh.visible = v; });
      } else if (key === 'av' && namedNodes.av) {
        namedNodes.av.visible = v;
      } else if (key === 'tb' && namedNodes.tb) {
        namedNodes.tb.visible = v;
      }
      if (mapRef) mapRef.triggerRepaint();
    },
  };

  return customLayer;
}
