import * as THREE from 'three';
import maplibregl from 'maplibre-gl';

/**
 * Merged geometry accumulator building one BufferGeometry per material group
 * to keep WebGL draw calls under ~18 across the entire 6.72 km corridor.
 */
class MeshBatch {
  constructor() {
    this.pos = [];
    this.norm = [];
    this.idx = [];
  }

  addTri(a, b, c) {
    const base = this.pos.length / 3;
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl; ny /= nl; nz /= nl;
    this.pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    this.norm.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    this.idx.push(base, base + 1, base + 2);
  }

  addQuad(a, b, c, d) {
    this.addTri(a, b, c);
    this.addTri(a, c, d);
  }

  addPrism(quadXY, z0, z1) {
    if (!quadXY || quadXY.length < 4) return;
    const b = quadXY.map((p) => [p[0], p[1], z0]);
    const t = quadXY.map((p) => [p[0], p[1], z1]);
    this.addQuad(b[0], b[1], b[2], b[3]);
    this.addQuad(t[0], t[1], t[2], t[3]);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      this.addQuad(b[i], b[j], t[j], t[i]);
    }
  }

  addCylinder(p0, p1, radius, sides = 12) {
    const dx = p1[0] - p0[0], dy = p1[1] - p0[1], dz = p1[2] - p0[2];
    const L = Math.hypot(dx, dy, dz);
    if (L < 0.02) return;
    const ax = [dx / L, dy / L, dz / L];
    const ref = Math.abs(ax[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    const ux = ax[1] * ref[2] - ax[2] * ref[1];
    const uy = ax[2] * ref[0] - ax[0] * ref[2];
    const uz = ax[0] * ref[1] - ax[1] * ref[0];
    const ul = Math.hypot(ux, uy, uz) || 1;
    const u = [ux / ul, uy / ul, uz / ul];
    const v = [
      ax[1] * u[2] - ax[2] * u[1],
      ax[2] * u[0] - ax[0] * u[2],
      ax[0] * u[1] - ax[1] * u[0],
    ];
    const r0 = [];
    const r1 = [];
    for (let k = 0; k < sides; k++) {
      const th = (2 * Math.PI * k) / sides;
      const cr = Math.cos(th) * radius;
      const sr = Math.sin(th) * radius;
      const ox = u[0] * cr + v[0] * sr;
      const oy = u[1] * cr + v[1] * sr;
      const oz = u[2] * cr + v[2] * sr;
      r0.push([p0[0] + ox, p0[1] + oy, p0[2] + oz]);
      r1.push([p1[0] + ox, p1[1] + oy, p1[2] + oz]);
    }
    for (let k = 0; k < sides; k++) {
      const kn = (k + 1) % sides;
      this.addQuad(r0[k], r0[kn], r1[kn], r1[k]);
    }
  }

  toMesh(material, name) {
    if (this.idx.length === 0) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.norm, 3));
    geo.setIndex(this.idx);
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, material);
    mesh.name = name;
    mesh.frustumCulled = false;
    return mesh;
  }
}

export function createCorridor3DLayer(bundle) {
  const originLngLat = [bundle.meta.origin_utm.lng, bundle.meta.origin_utm.lat];
  const originMerc = maplibregl.MercatorCoordinate.fromLngLat(originLngLat, 0);
  const meterScale = originMerc.meterInMercatorCoordinateUnits();

  // Convert WGS84 [lng, lat, z_m] into Mercator-metric scene coordinates (+X=East, +Y=South, +Z=Up)
  const toScene = (lng, lat, z = 0) => {
    const mc = maplibregl.MercatorCoordinate.fromLngLat([lng, lat], z);
    return [
      (mc.x - originMerc.x) / meterScale,
      (mc.y - originMerc.y) / meterScale,
      z,
    ];
  };

  let mapRef = null;
  let renderer = null;
  const scene = new THREE.Scene();
  const camera = new THREE.Camera();
  const rootGroup = new THREE.Group();
  rootGroup.position.z = 6.5; // Default X-Ray lift (+6.5m) so underground pipes/foundations sit visibly above tiles
  scene.add(rootGroup);

  const layerGroups = {
    ps: new THREE.Group(),
    fm1: new THREE.Group(),
    fm2: new THREE.Group(),
    av: new THREE.Group(),
    tb: new THREE.Group(),
    of: new THREE.Group(),
    secant: new THREE.Group(),
  };
  Object.values(layerGroups).forEach((g) => rootGroup.add(g));

  // Lighting (adjusted for scene coordinates where +X=East, +Y=South, +Z=Up)
  const hemi = new THREE.HemisphereLight(0xf1f5f9, 0x334155, 1.35);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfffbeb, 1.9);
  sun.position.set(1, 0.85, 1.6);
  scene.add(sun);
  const fillLight = new THREE.DirectionalLight(0xbae6fd, 0.65);
  fillLight.position.set(-1.0, -0.7, 0.9);
  scene.add(fillLight);

  const materials = [];
  const makeMat = (opts) => {
    const m = new THREE.MeshStandardMaterial({
      side: THREE.DoubleSide,
      ...opts,
    });
    materials.push(m);
    return m;
  };

  const buildPipeline = (nodesWgs, group, mat) => {
    const batch = new MeshBatch();
    const pts = nodesWgs.map((n) => toScene(n[0], n[1], n[2]));
    const rOut = 1.41;
    const segs = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
      const L = Math.hypot(dx, dy, dz) || 1;
      segs.push({ u: [dx / L, dy / L, dz / L], L });
    }
    const pull = new Array(pts.length).fill(0);
    const bendR = new Array(pts.length).fill(0);
    const alphas = new Array(pts.length).fill(0);
    for (let i = 1; i < pts.length - 1; i++) {
      const u1 = segs[i - 1].u, u2 = segs[i].u;
      const dot = Math.max(-1, Math.min(1, u1[0] * u2[0] + u1[1] * u2[1] + u1[2] * u2[2]));
      const alpha = Math.acos(dot);
      alphas[i] = alpha;
      if (alpha >= 0.048) {
        const th = Math.tan(0.5 * alpha);
        const maxT = 0.4 * Math.min(segs[i - 1].L, segs[i].L);
        const rb = Math.min(4.2, maxT / Math.max(1e-6, th));
        bendR[i] = rb;
        pull[i] = rb * th;
      }
    }
    for (let i = 0; i < pts.length - 1; i++) {
      const u = segs[i].u;
      const p0 = [
        pts[i][0] + u[0] * pull[i],
        pts[i][1] + u[1] * pull[i],
        pts[i][2] + u[2] * pull[i],
      ];
      const p1 = [
        pts[i + 1][0] - u[0] * pull[i + 1],
        pts[i + 1][1] - u[1] * pull[i + 1],
        pts[i + 1][2] - u[2] * pull[i + 1],
      ];
      batch.addCylinder(p0, p1, rOut, 12);
    }
    // Smooth elbow arcs
    for (let i = 1; i < pts.length - 1; i++) {
      const alpha = alphas[i], rb = bendR[i];
      if (alpha < 0.048 || rb <= 0.1) continue;
      const u1 = segs[i - 1].u, u2 = segs[i].u;
      const tLen = rb * Math.tan(0.5 * alpha);
      const ps = [pts[i][0] - u1[0] * tLen, pts[i][1] - u1[1] * tLen, pts[i][2] - u1[2] * tLen];
      let bz = [
        u1[1] * u2[2] - u1[2] * u2[1],
        u1[2] * u2[0] - u1[0] * u2[2],
        u1[0] * u2[1] - u1[1] * u2[0],
      ];
      const bzl = Math.hypot(bz[0], bz[1], bz[2]) || 1;
      bz = [bz[0] / bzl, bz[1] / bzl, bz[2] / bzl];
      const bx = [
        u1[1] * bz[2] - u1[2] * bz[1],
        u1[2] * bz[0] - u1[0] * bz[2],
        u1[0] * bz[1] - u1[1] * bz[0],
      ];
      const ac = [ps[0] - bx[0] * rb, ps[1] - bx[1] * rb, ps[2] - bx[2] * rb];
      const steps = 6;
      const arcPts = [];
      for (let k = 0; k <= steps; k++) {
        const th = (alpha * k) / steps;
        const c = Math.cos(th), s = Math.sin(th);
        arcPts.push([
          ac[0] + rb * (bx[0] * c + u1[0] * s),
          ac[1] + rb * (bx[1] * c + u1[1] * s),
          ac[2] + rb * (bx[2] * c + u1[2] * s),
        ]);
      }
      for (let k = 0; k < steps; k++) {
        batch.addCylinder(arcPts[k], arcPts[k + 1], rOut, 12);
      }
    }
    const m = batch.toMesh(mat, 'pipeline');
    if (m) group.add(m);
  };

  // Build 1-FM & 2-FMa DN2800 pipelines
  buildPipeline(
    bundle.pipelines['1FM'].nodes,
    layerGroups.fm1,
    makeMat({ color: 0x1e88e5, roughness: 0.35, metalness: 0.18 })
  );
  buildPipeline(
    bundle.pipelines['2FMa'].nodes,
    layerGroups.fm2,
    makeMat({ color: 0x00b894, roughness: 0.35, metalness: 0.18 })
  );

  // Build 22 Air Valve Chambers (Concrete body + Amber Steel Hatch)
  const avConcBatch = new MeshBatch();
  const avHatchBatch = new MeshBatch();
  for (const av of bundle.air_valves) {
    avConcBatch.addPrism(av.fnd_quad.map((p) => toScene(p[0], p[1], 0)), av.z_fnd_bot, av.z_fnd_top);
    avConcBatch.addPrism(av.wall_quad.map((p) => toScene(p[0], p[1], 0)), av.z_fnd_top, av.z_roof_top);
    avHatchBatch.addPrism(av.hatch_quad.map((p) => toScene(p[0], p[1], 0)), av.z_roof_top, av.z_roof_top + 0.18);
  }
  const mAvConc = avConcBatch.toMesh(makeMat({ color: 0xcbd5e1, roughness: 0.72, metalness: 0.05 }), 'av_conc');
  const mAvHatch = avHatchBatch.toMesh(makeMat({ color: 0xf59e0b, roughness: 0.3, metalness: 0.55 }), 'av_hatch');
  if (mAvConc) layerGroups.av.add(mAvConc);
  if (mAvHatch) layerGroups.av.add(mAvHatch);

  // Build 5 Concrete Thrust Blocks
  const tbBatch = new MeshBatch();
  for (const tb of bundle.thrust_blocks) {
    tbBatch.addPrism(tb.quad.map((p) => toScene(p[0], p[1], 0)), tb.z_bot, tb.z_top);
  }
  const mTb = tbBatch.toMesh(makeMat({ color: 0x94a3b8, roughness: 0.8, metalness: 0.05 }), 'thrust_blocks');
  if (mTb) layerGroups.tb.add(mTb);

  // Build Pump Station (Project1.rvt)
  const psMatDefs = {
    conc_sub: { color: 0x94a3b8, roughness: 0.82, metalness: 0.05 },
    conc_wall: { color: 0xe2e8f0, roughness: 0.68, metalness: 0.05 },
    roof: { color: 0xf8fafc, roughness: 0.55, metalness: 0.15 },
    steel: { color: 0x475569, roughness: 0.35, metalness: 0.72 },
    mep: { color: 0x0ea5e9, roughness: 0.32, metalness: 0.55 },
  };
  for (const [grpKey, boxes] of Object.entries(bundle.pump_station)) {
    if (grpKey === 'hdr2800') {
      const hb = new MeshBatch();
      for (const h of boxes) {
        hb.addCylinder(toScene(h[0], h[1], h[2]), toScene(h[3], h[4], h[5]), h[6], 14);
      }
      const hm = hb.toMesh(makeMat({ color: 0x0284c7, roughness: 0.32, metalness: 0.25 }), 'ps_hdr2800');
      if (hm) layerGroups.ps.add(hm);
      continue;
    }
    const batch = new MeshBatch();
    for (const [quad, z0, z1] of boxes) {
      batch.addPrism(quad.map((p) => toScene(p[0], p[1], 0)), z0, z1);
    }
    const mesh = batch.toMesh(makeMat(psMatDefs[grpKey] || psMatDefs.conc_wall), `ps_${grpKey}`);
    if (mesh) layerGroups.ps.add(mesh);
  }

  // Build Marine Outfall (SWRI_MarineOutfall_R2025.rvt)
  const ofMatDefs = {
    seabed: { color: 0xb09e7c, roughness: 0.92, metalness: 0.0, transparent: true, opacity: 0.24, depthWrite: false },
    blinding: { color: 0x857f74, roughness: 0.85, metalness: 0.0 },
    sub: { color: 0x9ca3af, roughness: 0.78, metalness: 0.05 },
    wall: { color: 0xd1d5db, roughness: 0.68, metalness: 0.05 },
    beam: { color: 0x94a3b8, roughness: 0.65, metalness: 0.08 },
    roof: { color: 0xe5e7eb, roughness: 0.6, metalness: 0.08 },
    secant: { color: 0x64748b, roughness: 0.82, metalness: 0.05 },
    pipe: { color: 0x1e88e5, roughness: 0.32, metalness: 0.25 },
    water: { color: 0x0284c7, roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.28, depthWrite: false },
  };
  for (const [mkey, tris] of Object.entries(bundle.marine_outfall)) {
    const batch = new MeshBatch();
    for (const tri of tris) {
      batch.addTri(
        toScene(tri[0][0], tri[0][1], tri[0][2]),
        toScene(tri[1][0], tri[1][1], tri[1][2]),
        toScene(tri[2][0], tri[2][1], tri[2][2])
      );
    }
    const m = batch.toMesh(makeMat(ofMatDefs[mkey] || ofMatDefs.wall), `of_${mkey}`);
    if (m) {
      if (mkey === 'secant') layerGroups.secant.add(m);
      else layerGroups.of.add(m);
    }
  }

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
      renderer.outputColorSpace = THREE.SRGBColorSpace;
    },

    render(gl, options) {
      if (!renderer) return;
      const mvp = options?.defaultProjectionData?.mainMatrix ?? options?.modelViewProjectionMatrix ?? options;
      const projMat = new THREE.Matrix4().fromArray(mvp);
      const modelMat = new THREE.Matrix4()
        .makeTranslation(originMerc.x, originMerc.y, originMerc.z)
        .scale(new THREE.Vector3(meterScale, meterScale, meterScale));
      camera.projectionMatrix = projMat.multiply(modelMat);
      renderer.resetState();
      renderer.render(scene, camera);
    },

    onRemove() {
      Object.values(layerGroups).forEach((g) => {
        g.traverse((obj) => {
          if (obj.geometry) obj.geometry.dispose();
        });
      });
      materials.forEach((m) => m.dispose());
      if (renderer) renderer.dispose();
    },

    setElevationOffset(offsetM) {
      rootGroup.position.z = offsetM;
      if (mapRef) mapRef.triggerRepaint();
    },

    setLayerVisible(key, visible) {
      if (layerGroups[key]) {
        layerGroups[key].visible = Boolean(visible);
        if (mapRef) mapRef.triggerRepaint();
      }
    },
  };

  return customLayer;
}
