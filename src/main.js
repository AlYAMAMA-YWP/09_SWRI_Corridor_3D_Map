import './style.css';
import maplibregl from 'maplibre-gl';
import { createCorridor3DLayer } from './scene/corridor3DLayer.js';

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
  overview: { center: [39.0604, 21.8081], zoom: 13.4, pitch: 46, bearing: -14 },
  ps:       { center: [39.0931, 21.8114], zoom: 17.6, pitch: 62, bearing: -25 },
  av:       { center: [39.0687, 21.8101], zoom: 18.6, pitch: 60, bearing: -22 },
  of:       { center: [39.0279, 21.8048], zoom: 17.8, pitch: 62, bearing: 28 },
};
const flyPreset = (p, animate = true) => {
  const pad = isDesktop()
    ? { top: 40, bottom: 40, left: 40, right: 380 }
    : { top: 30, bottom: 30, left: 15, right: 15 };
  if (p === PRESETS.overview) {
    const camOpts = { padding: pad, pitch: 44, bearing: -12, duration: animate ? 1300 : 0 };
    if (animate) map.fitBounds([[39.0265, 21.8035], [39.0955, 21.8125]], camOpts);
    else map.fitBounds([[39.0265, 21.8035], [39.0955, 21.8125]], { ...camOpts, duration: 0 });
    return;
  }
  const opts = { ...p, padding: pad };
  if (animate) map.flyTo({ ...opts, duration: 1300, essential: true });
  else map.jumpTo(opts);
};

const hudPanel = document.getElementById('hud-panel');
const hudToggleBtn = document.getElementById('hud-toggle-btn');
const hudCollapseBtn = document.getElementById('hud-collapse-btn');
const hudStatus = document.getElementById('hud-status');
const inspCard = document.getElementById('inspector-card');
const inspBadge = document.getElementById('insp-badge');
const inspTitle = document.getElementById('insp-title');
const inspRows = document.getElementById('insp-rows');
const inspGmaps = document.getElementById('insp-gmaps-link');
const inspCloseBtn = document.getElementById('insp-close-btn');

const setHudCollapsed = (collapsed) => {
  hudPanel.classList.toggle('hidden', collapsed);
  hudToggleBtn.classList.toggle('hidden', !collapsed);
};

// Auto-collapse control panel on mobile <= 768px per 3D HUD guidelines
let userToggledHud = false;
const syncResponsiveHud = () => {
  if (!userToggledHud) {
    setHudCollapsed(window.innerWidth <= 768);
  }
};
syncResponsiveHud();
window.addEventListener('resize', syncResponsiveHud);
hudCollapseBtn.addEventListener('click', () => { userToggledHud = true; setHudCollapsed(true); });
hudToggleBtn.addEventListener('click', () => { userToggledHud = true; setHudCollapsed(false); });
inspCloseBtn.addEventListener('click', () => inspCard.classList.add('hidden'));

const map = new maplibregl.Map({
  container: 'map',
  hash: true,
  center: PRESETS.overview.center,
  zoom: PRESETS.overview.zoom,
  pitch: PRESETS.overview.pitch,
  bearing: PRESETS.overview.bearing,
  maxPitch: 80,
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
  if (props.elements) rows.push(['عناصر Revit', `${props.elements}`]);
  if (props.easting && props.northing) rows.push(['إحداثي UTM 37N', `${props.easting} E, ${props.northing} N`]);
  if (props.lat && props.lng) {
    rows.push(['WGS84', `${Number(props.lat).toFixed(6)}, ${Number(props.lng).toFixed(6)}`]);
    inspGmaps.href = `https://www.google.com/maps?q=${props.lat},${props.lng}`;
    inspGmaps.classList.remove('hidden');
  } else {
    inspGmaps.classList.add('hidden');
  }

  inspRows.innerHTML = rows
    .map(([k, v]) => `<div class="insp-row"><span class="insp-k">${k}</span><span class="insp-v">${v}</span></div>`)
    .join('');
  inspCard.classList.remove('hidden');
}

map.on('load', async () => {
  try {
    const [bundleRes, geoRes] = await Promise.all([
      fetch('./data/corridor_3d_bundle.json'),
      fetch('./data/corridor_assets.geojson'),
    ]);
    if (!bundleRes.ok || !geoRes.ok) {
      throw new Error(`HTTP error loading corridor data (${bundleRes.status}/${geoRes.status})`);
    }
    const [bundle, geojson] = await Promise.all([bundleRes.json(), geoRes.json()]);

    map.addSource('corridor-assets', { type: 'geojson', data: geojson });

    // Glowing route lines visible at full 6.72km zoom-out
    map.addLayer({
      id: 'route-1fm-glow',
      type: 'line',
      source: 'corridor-assets',
      filter: ['==', ['get', 'id'], '1-FM'],
      paint: { 'line-color': '#38bdf8', 'line-width': 4, 'line-opacity': 0.85 },
    });
    map.addLayer({
      id: 'route-2fma-glow',
      type: 'line',
      source: 'corridor-assets',
      filter: ['==', ['get', 'id'], '2-FMa'],
      paint: { 'line-color': '#10b981', 'line-width': 4, 'line-opacity': 0.85 },
    });

    // Clickable footprints
    map.addLayer({
      id: 'tb-fills',
      type: 'fill',
      source: 'corridor-assets',
      filter: ['in', ['get', 'kind'], ['literal', ['thrust_block', 'pump_station', 'marine_outfall']]],
      paint: { 'fill-color': '#38bdf8', 'fill-opacity': 0.14 },
    });

    // Mount Three.js Custom 3D BIM Layer right above ground footprints
    const corridor3D = createCorridor3DLayer(bundle);
    map.addLayer(corridor3D);

    // Clickable interactive pins above 3D geometry
    map.addLayer({
      id: 'av-pins',
      type: 'circle',
      source: 'corridor-assets',
      filter: ['==', ['get', 'kind'], 'air_valve'],
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 4, 18, 8],
        'circle-color': '#f59e0b',
        'circle-stroke-width': 1.5,
        'circle-stroke-color': '#0f172a',
      },
    });
    map.addLayer({
      id: 'station-pins',
      type: 'circle',
      source: 'corridor-assets',
      filter: ['==', ['get', 'kind'], 'station_pin'],
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 7, 17, 11],
        'circle-color': ['case', ['==', ['get', 'mark'], 'SWRI-MAIN-PS'], '#10b981', '#ec4899'],
        'circle-stroke-width': 2.5,
        'circle-stroke-color': '#ffffff',
      },
    });

    const clickLayers = ['av-pins', 'station-pins', 'tb-fills', 'route-1fm-glow', 'route-2fma-glow'];
    clickLayers.forEach((lid) => {
      map.on('mouseenter', lid, () => { map.getCanvas().style.cursor = 'pointer'; });
      map.on('mouseleave', lid, () => { map.getCanvas().style.cursor = ''; });
      map.on('click', lid, (e) => {
        if (e.features && e.features[0]) {
          showInspector(e.features[0].properties);
        }
      });
    });

    if (!window.location.hash) {
      flyPreset(PRESETS.overview, false);
    }

    // Fly-to presets
    document.querySelectorAll('.preset-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.preset-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        const p = PRESETS[btn.dataset.preset];
        if (p) flyPreset(p, true);
      });
    });

    // Basemap switching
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

    // Elevation lift toggle
    const xrayBtn = document.getElementById('elev-xray-btn');
    const trueBtn = document.getElementById('elev-true-btn');
    xrayBtn.addEventListener('click', () => {
      xrayBtn.classList.add('active');
      trueBtn.classList.remove('active');
      corridor3D.setElevationOffset(6.5);
    });
    trueBtn.addEventListener('click', () => {
      trueBtn.classList.add('active');
      xrayBtn.classList.remove('active');
      corridor3D.setElevationOffset(0.0);
    });

    // Layer visibility checkboxes
    document.querySelectorAll('[data-layer]').forEach((chk) => {
      chk.addEventListener('change', () => {
        const lk = chk.dataset.layer;
        const vis = chk.checked;
        corridor3D.setLayerVisible(lk, vis);
        if (lk === 'fm1') map.setLayoutProperty('route-1fm-glow', 'visibility', vis ? 'visible' : 'none');
        if (lk === 'fm2') map.setLayoutProperty('route-2fma-glow', 'visibility', vis ? 'visible' : 'none');
        if (lk === 'av')  map.setLayoutProperty('av-pins', 'visibility', vis ? 'visible' : 'none');
      });
    });

    // Copy current shareable link
    const copyBtn = document.getElementById('copy-link-btn');
    copyBtn.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(window.location.href);
        copyBtn.textContent = 'تم نسخ الرابط ✓';
        setTimeout(() => { copyBtn.textContent = 'نسخ رابط الموقع الحالي'; }, 2000);
      } catch {
        window.prompt('انسخ الرابط التالي:', window.location.href);
      }
    });

    hudStatus.textContent = `جاهز: ${bundle.meta.ps_boxes_count} مجسم محطة + ${bundle.meta.av_count} غرفة هواء + ${bundle.meta.of_tris_count} سطح مصب`;
  } catch (err) {
    console.error('Corridor 3D init failed:', err);
    hudStatus.textContent = `خطأ تحميل: ${err.message}`;
  }
});
