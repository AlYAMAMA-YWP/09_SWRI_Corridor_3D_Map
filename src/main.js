import './style.css';
import maplibregl from 'maplibre-gl';
import { createCorridor3DLayer } from './scene/corridor3DLayer.js';
import { createStudioViewer } from './scene/studioViewer.js';
import { createAmbientBed, playBroadcastVoice } from './scene/tourAudioEngine.js';
import { withAssetVer } from './scene/assetVersion.js';

const BASEMAPS = {
  hybrid: [
    'https://mt0.google.com/vt/lyrs=y&hl=ar&x={x}&y={y}&z={z}',
    'https://mt1.google.com/vt/lyrs=y&hl=ar&x={x}&y={y}&z={z}',
    'https://mt2.google.com/vt/lyrs=y&hl=ar&x={x}&y={y}&z={z}',
    'https://mt3.google.com/vt/lyrs=y&hl=ar&x={x}&y={y}&z={z}',
  ],
  sat: [
    'https://mt0.google.com/vt/lyrs=s&x={x}&y={y}&z={z}',
    'https://mt1.google.com/vt/lyrs=s&x={x}&y={y}&z={z}',
    'https://mt2.google.com/vt/lyrs=s&x={x}&y={y}&z={z}',
    'https://mt3.google.com/vt/lyrs=s&x={x}&y={y}&z={z}',
  ],
  road: [
    'https://mt0.google.com/vt/lyrs=m&hl=ar&x={x}&y={y}&z={z}',
    'https://mt1.google.com/vt/lyrs=m&hl=ar&x={x}&y={y}&z={z}',
    'https://mt2.google.com/vt/lyrs=m&hl=ar&x={x}&y={y}&z={z}',
    'https://mt3.google.com/vt/lyrs=m&hl=ar&x={x}&y={y}&z={z}',
  ],
};

const isDesktop = () => window.innerWidth > 768;

const PRESETS = {
  overview: { bounds: [[39.0265, 21.8035], [39.0955, 21.8125]], pitch: 44, bearing: -12 },
  ps:       { center: [39.0930, 21.8114], zoom: 17.8, pitch: 60, bearing: -28 },
  av:       { center: [39.0687, 21.8101], zoom: 18.6, pitch: 60, bearing: -22 },
  of:       { center: [39.0279, 21.8048], zoom: 18.0, pitch: 60, bearing: 28 },
};

const TOUR_STOPS = [
  {
    preset: 'overview',
    audio: withAssetVer('./audio/stop_01_overview.mp3'),
    title: '1. الشريان الحيوي لمسار الصواري — جدة',
    desc: 'أكثر من 6.5 كم تربط محطة الرفع الرئيسية شرقاً بالمصب البحري على البحر الأحمر غرباً بدون أي تعارضات.',
    waitMs: 5200,
  },
  {
    preset: 'ps',
    audio: withAssetVer('./audio/stop_02_pump_station.mp3'),
    title: '2. قلب المشروع: محطة رفع الملك سعود الرئيسية',
    desc: 'نموذج تنفيذي دقيق يضم 12 مضخة عملاقة والخزانات السفلية والونش العلوي وكامل المباني المساندة.',
    waitMs: 5500,
  },
  {
    center: [39.0927, 21.8111], zoom: 18.7, pitch: 62, bearing: -42,
    audio: withAssetVer('./audio/stop_03_east_tiein.mp3'),
    title: '3. انطلاق خطي الطرد العملاقين بمحاذاة طريق الملك سعود',
    desc: 'خطان متوازيان بقطر يقارب 3 أمتار مع كتل خرسانية داعمة مصممة بأعلى درجات الأمان الهيدروليكي.',
    waitMs: 5000,
  },
  {
    preset: 'av',
    audio: withAssetVer('./audio/stop_04_air_valves.mp3'),
    title: '4. غرف صمامات الهواء الموزعة على المسار',
    desc: '22 غرفة خرسانية مزدوجة بقواعد خالية من التداخل وفتحات صيانة مباشرة تضمن التشغيل المستدام.',
    waitMs: 5000,
  },
  {
    preset: 'of',
    audio: withAssetVer('./audio/stop_05_marine_outfall.mp3'),
    title: '5. المصب البحري على ساحل البحر الأحمر',
    desc: 'التقاء غرفة المصب الخرسانية وخوازيق السند على عمق يتجاوز 3 أمتار بتكامل تام مع الواقع الميداني.',
    waitMs: 5500,
  },
];

const hudPanel = document.getElementById('hud-panel');
const hudToggleBtn = document.getElementById('hud-toggle-btn');
const hudCollapseBtn = document.getElementById('hud-collapse-btn');
const hudStatus = document.getElementById('hud-status');
const inspCard = document.getElementById('inspector-card');
const inspBadge = document.getElementById('insp-badge');
const inspTitle = document.getElementById('insp-title');
const inspRows = document.getElementById('insp-rows');
const inspGmaps = document.getElementById('insp-gmaps-link');
const inspStudioBtn = document.getElementById('insp-studio-btn');
const inspCloseBtn = document.getElementById('insp-close-btn');
const tourBanner = document.getElementById('tour-banner');
const tourStepBadge = document.getElementById('tour-step-badge');
const tourWave = document.getElementById('tour-wave');
const tourTitle = document.getElementById('tour-title');
const tourDesc = document.getElementById('tour-desc');
const tourBtn = document.getElementById('tour-btn');
const tourPrevBtn = document.getElementById('tour-prev-btn');
const tourNextBtn = document.getElementById('tour-next-btn');
const tourMuteBtn = document.getElementById('tour-mute-btn');
const tourStopBtn = document.getElementById('tour-stop-btn');
const presModeBtn = document.getElementById('pres-mode-btn');

const studio = createStudioViewer(document.getElementById('studio-modal'));

const setHudCollapsed = (collapsed) => {
  hudPanel.classList.toggle('hidden', collapsed);
  hudToggleBtn.classList.toggle('hidden', !collapsed);
};

let userToggledHud = false;
const syncResponsiveHud = () => {
  if (!userToggledHud) setHudCollapsed(!isDesktop());
};
syncResponsiveHud();
window.addEventListener('resize', syncResponsiveHud);
hudCollapseBtn.addEventListener('click', () => { userToggledHud = true; setHudCollapsed(true); });
hudToggleBtn.addEventListener('click', () => { userToggledHud = true; setHudCollapsed(false); });
inspCloseBtn.addEventListener('click', () => inspCard.classList.add('hidden'));

presModeBtn.addEventListener('click', () => {
  userToggledHud = true;
  const hide = !hudPanel.classList.contains('hidden');
  setHudCollapsed(hide);
  presModeBtn.classList.toggle('active', hide);
});

const map = new maplibregl.Map({
  container: 'map',
  hash: true,
  center: [39.0604, 21.8081],
  zoom: 13.4,
  pitch: 44,
  bearing: -12,
  maxPitch: 82,
  antialias: true,
  style: {
    version: 8,
    sources: {
      'google-hybrid': { type: 'raster', tiles: BASEMAPS.hybrid, tileSize: 256, maxzoom: 21 },
      'google-sat':    { type: 'raster', tiles: BASEMAPS.sat,    tileSize: 256, maxzoom: 21 },
      'google-road':   { type: 'raster', tiles: BASEMAPS.road,   tileSize: 256, maxzoom: 21 },
    },
    layers: [
      { id: 'bm-hybrid', type: 'raster', source: 'google-hybrid', layout: { visibility: 'visible' } },
      { id: 'bm-sat',    type: 'raster', source: 'google-sat',    layout: { visibility: 'none' } },
      { id: 'bm-road',   type: 'raster', source: 'google-road',   layout: { visibility: 'none' } },
    ],
  },
});

map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
map.addControl(new maplibregl.ScaleControl({ maxWidth: 120, unit: 'metric' }), 'bottom-left');

const getPad = () => {
  const hudVisible = !hudPanel.classList.contains('hidden') && isDesktop();
  return {
    top: isDesktop() ? 86 : 110,
    bottom: 40,
    left: 30,
    right: hudVisible ? 385 : 30,
  };
};

const flyToTarget = (cfg, animate = true, duration = 1500) => {
  const pad = getPad();
  if (cfg.bounds) {
    map.fitBounds(cfg.bounds, {
      padding: pad,
      pitch: cfg.pitch ?? 44,
      bearing: cfg.bearing ?? -12,
      duration: animate ? duration : 0,
    });
  } else {
    const opts = { ...cfg, padding: pad };
    if (animate) map.flyTo({ ...opts, duration, essential: true });
    else map.jumpTo(opts);
  }
};

function showInspector(props) {
  inspBadge.textContent = props.mark || props.id || props.kind || 'SWRI';
  inspTitle.textContent = props.name_ar || props.name || props.mark || 'عنصر هندسي';

  const rows = [];
  if (props.line) rows.push(['الخط', props.line]);
  if (props.station) rows.push(['المحطة (Station)', props.station]);
  if (props.type_code) rows.push(['النوع التصميمي', props.type_code]);
  if (props.diameter_mm) rows.push(['القطر / الخامة', `DN${props.diameter_mm} ${props.material || ''}`]);
  if (props.length_m) rows.push(['الطول ثلاثي الأبعاد', `${props.length_m} م`]);
  if (props.vol_m3) rows.push(['حجم الحصر (BOQ)', `${props.vol_m3} م³`]);
  if (props.invert_m !== undefined) rows.push(['منسوب الراسم (IL)', `${props.invert_m} م`]);
  if (props.gl_m !== undefined) rows.push(['منسوب الأرض (NGL)', `${props.gl_m} م`]);
  if (props.depth_m !== undefined) rows.push(['عمق الحفر', `${props.depth_m} م`]);
  if (props.z_bot !== undefined && props.z_top !== undefined) rows.push(['المناسيب (Z)', `${props.z_bot} .. ${props.z_top} م`]);
  if (props.elements) rows.push(['عناصر Revit LOD 400', `${props.elements}`]);
  if (props.easting && props.northing) rows.push(['إحداثي UTM 37N', `${props.easting} E, ${props.northing} N`]);
  if (props.lat && props.lng) {
    rows.push(['WGS84', `${Number(props.lat).toFixed(6)}, ${Number(props.lng).toFixed(6)}`]);
    inspGmaps.href = `https://www.google.com/maps?q=${props.lat},${props.lng}`;
    inspGmaps.classList.remove('hidden');
  } else {
    inspGmaps.classList.add('hidden');
  }

  // Enable direct LOD 400 Studio inspection when Pump Station or Outfall selected
  const mk = props.mark || '';
  if (mk === 'SWRI-MAIN-PS') {
    inspStudioBtn.classList.remove('hidden');
    inspStudioBtn.onclick = () => studio.open('ps');
  } else if (mk === 'SWRI-MARINE-OUTFALL') {
    inspStudioBtn.classList.remove('hidden');
    inspStudioBtn.onclick = () => studio.open('of');
  } else {
    inspStudioBtn.classList.add('hidden');
  }

  inspRows.innerHTML = rows
    .map(([k, v]) => `<div class="insp-row"><span class="insp-k">${k}</span><span class="insp-v">${v}</span></div>`)
    .join('');
  inspCard.classList.remove('hidden');
}

// Studio modal button triggers
const openStudio = (key) => {
  stopTour();
  studio.open(key);
};
document.getElementById('studio-ps-top-btn').addEventListener('click', () => openStudio('ps'));
document.getElementById('studio-of-top-btn').addEventListener('click', () => openStudio('of'));
document.querySelectorAll('.studio-trigger').forEach((btn) => {
  btn.addEventListener('click', () => openStudio(btn.dataset.studio));
});

// Synchronize inspector studio launch with openStudio
inspStudioBtn.addEventListener('click', () => {
  if (typeof stopTour === 'function') stopTour();
});

// Guided Tour Engine with Executive Voiceover, Ambient Bed & Cinematic Camera Drift
const ambientBed = createAmbientBed();
let tourTimer = null;
let driftTimer = null;
let tourActive = false;
let tourIndex = 0;
let tourMuted = false;
let tourAudioHandle = null;

const clearDrift = () => {
  if (driftTimer) {
    clearTimeout(driftTimer);
    driftTimer = null;
  }
};

const startTourDrift = () => {
  clearDrift();
  driftTimer = setTimeout(() => {
    if (!tourActive) return;
    map.easeTo({
      bearing: map.getBearing() + 14,
      duration: 10000,
      easing: (t) => t,
    });
  }, 2450);
};

['dragstart', 'wheel', 'touchstart'].forEach((evt) => {
  map.on(evt, clearDrift);
});

const stopTourAudio = () => {
  if (tourAudioHandle) {
    tourAudioHandle.stop();
    tourAudioHandle = null;
  }
  tourWave.classList.remove('speaking');
};

const scheduleTourAdvance = (delayMs, nextIdx) => {
  if (tourTimer) clearTimeout(tourTimer);
  tourTimer = setTimeout(() => runTourStep(nextIdx), delayMs);
};

const stopTour = () => {
  tourActive = false;
  if (tourTimer) clearTimeout(tourTimer);
  tourTimer = null;
  clearDrift();
  map.stop();
  stopTourAudio();
  ambientBed.stop();
  tourBanner.classList.add('hidden');
  tourBtn.textContent = 'جولة عرض بالصوت 🎙️';
};

const runTourStep = (idx) => {
  if (!tourActive || idx >= TOUR_STOPS.length || idx < 0) {
    stopTour();
    return;
  }
  tourIndex = idx;
  if (tourTimer) {
    clearTimeout(tourTimer);
    tourTimer = null;
  }
  clearDrift();
  map.stop();
  stopTourAudio();

  const st = TOUR_STOPS[idx];
  tourStepBadge.textContent = `${idx + 1} / ${TOUR_STOPS.length}`;
  tourTitle.textContent = st.title;
  tourDesc.textContent = st.desc;
  tourPrevBtn.disabled = idx === 0;
  tourNextBtn.textContent = idx === TOUR_STOPS.length - 1 ? 'إنهاء' : 'التالي';
  tourBanner.classList.remove('hidden');
  flyToTarget(st.preset ? PRESETS[st.preset] : st, true, 2400);
  startTourDrift();

  if (tourMuted || !st.audio) {
    scheduleTourAdvance(st.waitMs, idx + 1);
    return;
  }

  const handle = playBroadcastVoice(st.audio, {
    onStart: () => {
      if (tourActive && tourAudioHandle === handle) {
        tourWave.classList.add('speaking');
      }
    },
    onEnd: () => {
      tourWave.classList.remove('speaking');
      if (tourActive && tourAudioHandle === handle) {
        scheduleTourAdvance(650, idx + 1);
      }
    },
    onError: () => {
      tourWave.classList.remove('speaking');
      if (tourActive && tourAudioHandle === handle) {
        scheduleTourAdvance(st.waitMs, idx + 1);
      }
    },
  });
  tourAudioHandle = handle;
};

tourBtn.addEventListener('click', () => {
  if (tourActive) { stopTour(); return; }
  tourActive = true;
  tourBtn.textContent = 'إيقاف الجولة ⏹';
  ambientBed.setMuted(tourMuted);
  if (!tourMuted) ambientBed.start();
  runTourStep(0);
});
tourPrevBtn.addEventListener('click', () => {
  if (tourActive && tourIndex > 0) runTourStep(tourIndex - 1);
});
tourNextBtn.addEventListener('click', () => {
  if (tourActive) runTourStep(tourIndex + 1);
});
tourMuteBtn.addEventListener('click', () => {
  tourMuted = !tourMuted;
  tourMuteBtn.textContent = tourMuted ? '🔇' : '🔊';
  tourMuteBtn.classList.toggle('muted', tourMuted);
  ambientBed.setMuted(tourMuted);
  if (tourMuted) {
    stopTourAudio();
    if (tourActive) scheduleTourAdvance(TOUR_STOPS[tourIndex].waitMs, tourIndex + 1);
  } else if (tourActive) {
    ambientBed.start();
    runTourStep(tourIndex);
  }
});
tourStopBtn.addEventListener('click', stopTour);

const kmlLink = document.querySelector('a[download$=".kml"]');
if (kmlLink) kmlLink.href = withAssetVer('./data/SWRI_Corridor_3D_GoogleEarth.kml');

// Start fetching corridor metadata immediately in parallel with MapLibre style init
const dataPromise = Promise.all([
  fetch(withAssetVer('./data/corridor_3d_bundle.json')).then((r) => {
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  }),
  fetch(withAssetVer('./data/corridor_assets.geojson')).then((r) => {
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  }),
]);

map.on('style.load', async () => {
  try {
    const [bundle, geojson] = await dataPromise;

    map.addSource('corridor-assets', { type: 'geojson', data: geojson });

    map.addLayer({
      id: 'route-1fm-glow',
      type: 'line',
      source: 'corridor-assets',
      filter: ['==', ['get', 'id'], '1-FM'],
      paint: {
        'line-color': '#ca8a04',
        'line-width': 4,
        'line-opacity': ['interpolate', ['linear'], ['zoom'], 14.5, 0.9, 15.6, 0.0],
      },
    });
    map.addLayer({
      id: 'route-2fma-glow',
      type: 'line',
      source: 'corridor-assets',
      filter: ['==', ['get', 'id'], '2-FMa'],
      paint: {
        'line-color': '#b46c08',
        'line-width': 4,
        'line-opacity': ['interpolate', ['linear'], ['zoom'], 14.5, 0.9, 15.6, 0.0],
      },
    });
    map.addLayer({
      id: 'tb-fills',
      type: 'fill',
      source: 'corridor-assets',
      filter: ['in', ['get', 'kind'], ['literal', ['thrust_block', 'pump_station', 'marine_outfall']]],
      paint: { 'fill-color': '#38bdf8', 'fill-opacity': 0.08 },
    });

    const sync2DAssetFilters = () => {
      const isChk = (name) => Boolean(document.querySelector(`[data-layer="${name}"]`)?.checked);
      const pinMarks = [];
      if (isChk('ps')) pinMarks.push('SWRI-MAIN-PS');
      if (isChk('of')) pinMarks.push('SWRI-MARINE-OUTFALL');
      map.setFilter('station-pins', [
        'all',
        ['==', ['get', 'kind'], 'station_pin'],
        ['in', ['get', 'mark'], ['literal', pinMarks]],
      ]);

      const fillKinds = [];
      if (isChk('tb')) fillKinds.push('thrust_block');
      if (isChk('ps')) fillKinds.push('pump_station');
      if (isChk('of')) fillKinds.push('marine_outfall');
      map.setFilter('tb-fills', ['in', ['get', 'kind'], ['literal', fillKinds]]);
    };

    const corridor3D = createCorridor3DLayer(
      bundle.meta,
      (msg) => { hudStatus.textContent = msg; },
      () => {
        document.querySelectorAll('[data-layer]').forEach((chk) => {
          corridor3D.setLayerVisible(chk.dataset.layer, chk.checked);
        });
        sync2DAssetFilters();
        hudStatus.textContent = `جاهز: مجسمات Revit LOD 400 محمّلة (${bundle.meta.av_count} غرفة + ${bundle.meta.tb_count} كتل)`;
      }
    );
    corridor3D.setPipelinesForFlow(bundle.pipelines);
    map.addLayer(corridor3D);

    map.addLayer({
      id: 'av-pins',
      type: 'circle',
      source: 'corridor-assets',
      filter: ['==', ['get', 'kind'], 'air_valve'],
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 4, 18, 7],
        'circle-color': '#0ea5e9',
        'circle-stroke-width': 1.8,
        'circle-stroke-color': '#ffffff',
      },
    });
    map.addLayer({
      id: 'station-pins',
      type: 'circle',
      source: 'corridor-assets',
      filter: ['==', ['get', 'kind'], 'station_pin'],
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 7, 17, 10],
        'circle-color': ['case', ['==', ['get', 'mark'], 'SWRI-MAIN-PS'], '#10b981', '#ec4899'],
        'circle-stroke-width': 2.5,
        'circle-stroke-color': '#ffffff',
      },
    });

    if (!window.location.hash) {
      flyToTarget(PRESETS.overview, false);
    }

    ['av-pins', 'station-pins', 'tb-fills', 'route-1fm-glow', 'route-2fma-glow'].forEach((lid) => {
      map.on('mouseenter', lid, () => { map.getCanvas().style.cursor = 'pointer'; });
      map.on('mouseleave', lid, () => { map.getCanvas().style.cursor = ''; });
      map.on('click', lid, (e) => {
        if (e.features && e.features[0]) showInspector(e.features[0].properties);
      });
    });

    document.querySelectorAll('.preset-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        stopTour();
        document.querySelectorAll('.preset-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        const p = PRESETS[btn.dataset.preset];
        if (p) flyToTarget(p, true);
      });
    });

    document.querySelectorAll('[data-bm]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-bm]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        const bm = btn.dataset.bm;
        map.setLayoutProperty('bm-hybrid', 'visibility', bm === 'hybrid' ? 'visible' : 'none');
        map.setLayoutProperty('bm-sat',    'visibility', bm === 'sat'    ? 'visible' : 'none');
        map.setLayoutProperty('bm-road',   'visibility', bm === 'road'   ? 'visible' : 'none');
      });
    });

    const xrayBtn = document.getElementById('elev-xray-btn');
    const trueBtn = document.getElementById('elev-true-btn');
    const setBuriedLayersChecked = (checked) => {
      ['tb', 'secant'].forEach((lk) => {
        const chk = document.querySelector(`[data-layer="${lk}"]`);
        if (chk) {
          chk.checked = checked;
          corridor3D.setLayerVisible(lk, checked);
        }
      });
      sync2DAssetFilters();
    };
    xrayBtn.addEventListener('click', () => {
      xrayBtn.classList.add('active');
      trueBtn.classList.remove('active');
      corridor3D.setElevationMode('corridor_xray');
      setBuriedLayersChecked(false);
    });
    trueBtn.addEventListener('click', () => {
      trueBtn.classList.add('active');
      xrayBtn.classList.remove('active');
      corridor3D.setElevationMode('true_datum');
      setBuriedLayersChecked(true);
    });

    document.querySelectorAll('[data-layer]').forEach((chk) => {
      chk.addEventListener('change', () => {
        const lk = chk.dataset.layer;
        const vis = chk.checked;
        corridor3D.setLayerVisible(lk, vis);
        if (lk === 'fm1') map.setLayoutProperty('route-1fm-glow', 'visibility', vis ? 'visible' : 'none');
        if (lk === 'fm2') map.setLayoutProperty('route-2fma-glow', 'visibility', vis ? 'visible' : 'none');
        if (lk === 'av')  map.setLayoutProperty('av-pins', 'visibility', vis ? 'visible' : 'none');
        sync2DAssetFilters();
      });
    });

    const copyBtn = document.getElementById('copy-link-btn');
    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(window.location.href);
        copyBtn.textContent = 'تم نسخ الرابط ✓';
        setTimeout(() => { copyBtn.textContent = 'نسخ رابط المشهد الحالي'; }, 2000);
      } catch {
        window.prompt('انسخ الرابط التالي:', window.location.href);
      }
    });
  } catch (err) {
    console.error('Corridor 3D init failed:', err);
    hudStatus.textContent = `خطأ تحميل: ${err.message}`;
  }
});
