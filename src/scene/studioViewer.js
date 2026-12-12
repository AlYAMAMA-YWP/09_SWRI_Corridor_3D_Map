import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { playBroadcastVoice } from './tourAudioEngine.js';
import { withAssetVer } from './assetVersion.js';

/**
 * Fullscreen LOD 400 Architectural Studio Modal
 * Dedicated WebGL renderer with OrbitControls, PBR RoomEnvironment, Section-Cut Slicing, and Sub-Group Isolation.
 */
export function createStudioViewer(modalEl) {
  const canvas = modalEl.querySelector('#studio-canvas');
  const titleEl = modalEl.querySelector('#studio-title');
  const subtitleEl = modalEl.querySelector('#studio-subtitle');
  const sliceRange = modalEl.querySelector('#studio-slice-range');
  const sliceValEl = modalEl.querySelector('#studio-slice-val');
  const partsContainer = modalEl.querySelector('#studio-parts');
  const closeBtn = modalEl.querySelector('#studio-close-btn');
  const resetCamBtn = modalEl.querySelector('#studio-reset-btn');
  const wireBtn = modalEl.querySelector('#studio-wire-btn');
  const audioBtn = modalEl.querySelector('#studio-audio-btn');

  let renderer = null;
  let scene = null;
  let camera = null;
  let controls = null;
  let envRT = null;
  let activeGroup = null;
  let animId = null;
  let studioAudio = null;
  let activeAudioUrl = withAssetVer('./audio/stop_06_studio_ps.mp3');
  let clipPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 100);
  let modelMinY = -10;
  let modelMaxY = 30;
  let baseCamPos = new THREE.Vector3(45, 30, 55);
  let baseTarget = new THREE.Vector3(0, 5, 0);
  let isWireframe = false;

  const MODEL_META = {
    ps: {
      url: withAssetVer('./models/ps_lod400.glb'),
      audioUrl: withAssetVer('./audio/stop_06_studio_ps.mp3'),
      title: 'محطة رفع مياه الأمطار الرئيسية — LOD 400 (Project1.rvt)',
      subtitle: '7,263 عنصراً معمارياً وإنشائياً وميكانيكياً · مضخات وونش علوي وهيدرات DN2800',
      parts: {
        ps_shell: 'الغلاف الخرساني والمعماري',
        ps_steel: 'الجمالونات والسلالم المعدنية',
        ps_mep: 'المضخات والأنابيب والمحابس',
        ps_glass: 'الواجهات الزجاجية والفتحات',
      },
    },
    of: {
      url: withAssetVer('./models/outfall_lod400.glb'),
      audioUrl: withAssetVer('./audio/stop_05_marine_outfall.mp3'),
      title: 'المصب البحري على البحر الأحمر — LOD 400 (SWRI_MarineOutfall_R2025.rvt)',
      subtitle: '9,460 مثلثاً من الخوازيق الساندة وغرفة الخرسانة ومداخل DN2800 وقاع البحر',
      parts: {
        of_permanent: 'المنشأة الخرسانية والمداخل',
        of_side_wings: 'غرف الفائض الجانبية (DN1000)',
        of_secant: 'خوازيق السند المتقاطعة',
        of_seabed: 'قاع البحر والصخور',
        of_water: 'حجم مياه البحر الهيدروليكي',
      },
    },
    site: {
      url: withAssetVer('./models/site_compound.glb'),
      audioUrl: withAssetVer('./audio/stop_02_pump_station.mp3'),
      title: 'المخطط العام ومباني محطة الملك سعود المساندة (Master Site Federation)',
      subtitle: 'الأسوار والبوابات والطرق الأسفلتية والجزر الخضراء والمباني المساندة',
      parts: {},
    },
  };

  const stopStudioAudio = () => {
    if (studioAudio) {
      studioAudio.stop();
      studioAudio = null;
    }
    if (audioBtn) {
      audioBtn.textContent = '🔊 شرح صوتي';
      audioBtn.classList.remove('active');
    }
  };

  const disposeScene = () => {
    stopStudioAudio();
    if (animId) cancelAnimationFrame(animId);
    animId = null;
    if (controls) { controls.dispose(); controls = null; }
    if (scene) {
      scene.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) {
          if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
          else o.material.dispose();
        }
      });
      scene = null;
    }
    if (envRT) { envRT.dispose(); envRT = null; }
    if (renderer) { renderer.dispose(); renderer = null; }
  };

  const onResize = () => {
    if (!renderer || !camera) return;
    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
  };

  const open = async (key) => {
    const info = MODEL_META[key];
    if (!info) return;
    activeAudioUrl = info.audioUrl || withAssetVer('./audio/stop_06_studio_ps.mp3');
    modalEl.classList.remove('hidden');
    disposeScene();

    titleEl.textContent = info.title;
    subtitleEl.textContent = 'جاري تحميل المجسم المعماري ثلاثي الأبعاد...';
    partsContainer.innerHTML = '';
    isWireframe = false;
    wireBtn.classList.remove('active');

    renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.18;
    renderer.localClippingEnabled = true;

    scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b1528);

    const pmrem = new THREE.PMREMGenerator(renderer);
    envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.9;
    pmrem.dispose();

    const hemi = new THREE.HemisphereLight(0xf8fafc, 0x1e293b, 1.0);
    scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xfffbeb, 2.0);
    sun.position.set(60, 90, 50);
    scene.add(sun);
    const rim = new THREE.DirectionalLight(0x7dd3fc, 0.85);
    rim.position.set(-50, 35, -60);
    scene.add(rim);

    const w = canvas.clientWidth || window.innerWidth;
    const h = canvas.clientHeight || window.innerHeight;
    camera = new THREE.PerspectiveCamera(42, w / h, 0.2, 2000);
    controls = new OrbitControls(camera, canvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.maxPolarAngle = Math.PI * 0.62;
    onResize();

    try {
      const loader = new GLTFLoader();
      const gltf = await loader.loadAsync(info.url);
      if (modalEl.classList.contains('hidden')) return;

      activeGroup = gltf.scene;
      scene.add(activeGroup);

      // Center XZ around origin for comfortable orbiting
      const box = new THREE.Box3().setFromObject(activeGroup);
      const center = box.getCenter(new THREE.Vector3());
      const size = box.getSize(new THREE.Vector3());
      activeGroup.position.x -= center.x;
      activeGroup.position.z -= center.z;

      const shiftedBox = new THREE.Box3().setFromObject(activeGroup);
      modelMinY = shiftedBox.min.y;
      modelMaxY = shiftedBox.max.y;

      // Ground architectural grid right under structure pad
      const grid = new THREE.GridHelper(Math.max(size.x, size.z) * 1.8, 40, 0x38bdf8, 0x1e293b);
      grid.position.y = modelMinY - 0.05;
      scene.add(grid);

      // Attach Section-Cut clipping plane to every mesh material
      const nodeMap = {};
      activeGroup.traverse((obj) => {
        if (obj.name && info.parts[obj.name]) nodeMap[obj.name] = obj;
        if (obj.isMesh && obj.material) {
          obj.material = obj.material.clone();
          obj.material.side = THREE.DoubleSide;
          obj.material.clippingPlanes = [clipPlane];
          obj.material.clipShadows = true;
        }
      });

      // Reset slice slider to full height (top unclipped)
      clipPlane.constant = modelMaxY + 2.0;
      sliceRange.min = 0;
      sliceRange.max = 100;
      sliceRange.value = 100;
      sliceValEl.textContent = 'كامل';

      // Build Sub-Component Isolation Toggles
      Object.entries(info.parts).forEach(([nkey, label]) => {
        if (!nodeMap[nkey]) return;
        const lbl = document.createElement('label');
        lbl.className = 'studio-part-chip';
        lbl.innerHTML = `<input type="checkbox" checked /> <span>${label}</span>`;
        const inp = lbl.querySelector('input');
        inp.addEventListener('change', () => {
          nodeMap[nkey].visible = inp.checked;
        });
        partsContainer.appendChild(lbl);
      });

      const radius = Math.max(size.x, size.y, size.z) * 0.72;
      baseTarget.set(0, (modelMinY + modelMaxY) * 0.42, 0);
      baseCamPos.set(radius * 1.15, modelMaxY + radius * 0.65, radius * 1.25);
      camera.position.copy(baseCamPos);
      controls.target.copy(baseTarget);
      controls.update();

      subtitleEl.textContent = info.subtitle;

      const loop = () => {
        if (!renderer || !scene || !camera) return;
        controls.update();
        renderer.render(scene, camera);
        animId = requestAnimationFrame(loop);
      };
      animId = requestAnimationFrame(loop);
    } catch (err) {
      subtitleEl.textContent = `خطأ تحميل: ${err.message}`;
    }
  };

  sliceRange.addEventListener('input', () => {
    const pct = Number(sliceRange.value) / 100;
    const cutY = modelMinY + (modelMaxY - modelMinY + 2.0) * pct;
    clipPlane.constant = cutY;
    sliceValEl.textContent = pct >= 0.99 ? 'كامل' : `${cutY.toFixed(1)} م`;
  });

  wireBtn.addEventListener('click', () => {
    if (!activeGroup) return;
    isWireframe = !isWireframe;
    wireBtn.classList.toggle('active', isWireframe);
    activeGroup.traverse((o) => {
      if (o.isMesh && o.material) o.material.wireframe = isWireframe;
    });
  });

  resetCamBtn.addEventListener('click', () => {
    if (!camera || !controls) return;
    camera.position.copy(baseCamPos);
    controls.target.copy(baseTarget);
    controls.update();
  });

  if (audioBtn) {
    audioBtn.addEventListener('click', () => {
      if (studioAudio) {
        stopStudioAudio();
        return;
      }
      audioBtn.textContent = '⏹ إيقاف الشرح';
      audioBtn.classList.add('active');
      const handle = playBroadcastVoice(activeAudioUrl, {
        onEnd: () => {
          if (studioAudio === handle) stopStudioAudio();
        },
        onError: () => {
          if (studioAudio === handle) stopStudioAudio();
        },
      });
      studioAudio = handle;
    });
  }

  closeBtn.addEventListener('click', () => {
    modalEl.classList.add('hidden');
    disposeScene();
  });

  window.addEventListener('resize', onResize);

  return { open, close: () => { modalEl.classList.add('hidden'); disposeScene(); } };
}
