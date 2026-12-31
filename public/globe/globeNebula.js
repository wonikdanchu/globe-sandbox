(function (global) {
  "use strict";

  var DEFAULT_TEXTURE = "./textures/earth-2k.jpg";
  var DEFAULT_GEOJSON = "./data/countries-110m.geojson";
  var DEFAULT_MICRO_GEOJSON = "./data/microstates-outline.geojson";
  var DEFAULT_INTERNET_NODES = "./data/global-internet-nodes.json";
  var DEFAULT_AIRPORT_NODES = "./data/airports-nodes.json";
  var INTERNET_ALTITUDE = 0.004;
  var MICRO_ALTITUDE = 0.0045;
  var SELF_DOT_COLOR = "#EF4444";
  var OTHER_PRESENCE_DOTS = "green";
  var PRESENCE_SELF_RENDER_ORDER = 5;
  var MY_LOCATION_DOT_CSS_PX = 5.2;
  var MAP_USER_LIMIT = 80;
  var MAP_USER_SPACING = 14;
  var MAP_USER_HIT_PX = 14;
  var START_GEO_TIMEOUT_MS = 1400;
  var NIGHT_RADIUS_SCALE = 1.004;
  // Night lights composited into the day/night shader. Colors are in sRGB 0-1.
  var NIGHT_LIGHTS_TEXTURE = "./textures/earth-lights-2k.jpg";
  var NIGHT_LIGHTS_STORAGE_KEY = "globe-sandbox:night-lights";
  var DEFAULT_NIGHT_LIGHTS_ENABLED = true;
  var LIGHTS_NOISE_LOW = 0.03; // Removes faint JPEG noise over dark areas.
  var LIGHTS_NOISE_HIGH = 0.14;
  var LIGHTS_GAMMA = 0.72; // Below 1 lifts small towns and roads.
  var LIGHTS_INTENSITY = 1.35;
  var LIGHTS_MAX_ADD = 0.95;
  var LIGHTS_HALO_BIAS = 3.2; // Mipmap LOD bias for the soft glow.
  var LIGHTS_HALO_STRENGTH = 0.45; // 0 turns the glow off.
  var LIGHTS_HALO_NOISE = [0.025, 0.18];
  var LIGHTS_HALO_GAMMA = 0.85;
  var LIGHTS_COLOR_LOW = [1.0, 0.56, 0.20];
  var LIGHTS_COLOR_HIGH = [1.0, 0.92, 0.72];
  var LIGHTS_RAMP = [0.25, 0.82];
  var NIGHT_LIGHTS_TERMINATOR = [-0.12, 0.05]; // ndotl range from full night to off.
  var RHYTHM_ACTIVE = "#22F57E";
  var RHYTHM_TRANSITION = "#1CD970";
  var RHYTHM_QUIET = "#14A858";
  var RHYTHM_ACTIVE_OPACITY = 0.96;
  var RHYTHM_TRANSITION_OPACITY = 0.82;
  var RHYTHM_QUIET_OPACITY = 0.62;
  var RHYTHM_ACTIVE_SCALE = 1;
  var RHYTHM_TRANSITION_SCALE = 0.92;
  var RHYTHM_QUIET_SCALE = 0.84;
  var RHYTHM_ZOOM_REF = 1.85;
  var RHYTHM_PIXEL_MIN = 1.8;
  var RHYTHM_PIXEL_MAX = 2.6;
  var RHYTHM_CLUSTER_PIXEL_MAX = 5.2;
  var BLEND_NORMAL = 1;
  var BLEND_ADDITIVE = 2;
  var MICRO_TZ = {
    SG: "Asia/Singapore",
    MT: "Europe/Malta",
    MC: "Europe/Monaco",
    VA: "Europe/Vatican"
  };
  var FALLBACK_GLOBE = "#0D131D";
  var TAP_MOVE_PX = 12;
  var TAP_MAX_MS = 480;
  var FOCUS_ALTITUDE = 1.85;
  var COUNTRY_ALTITUDE = 1.12;
  var MICROSTATE_VISIBLE_ALTITUDE = 1.2;
  var MICROSTATE_SEARCH_ALTITUDE = 0.08;
  var MICROSTATE_CODES = { SG: true, MT: true, MC: true, VA: true };
  var GLOBE_TAP_DRAG_PX = 6;
  var GLOBE_SINGLE_TAP_MS = 300;
  var RHYTHM_TAP_RADIUS_PX = 20; // 40px wide touch target, larger than the dot itself.
  var MIN_CAMERA_DISTANCE_RATIO = 1.58;
  var MAX_CAMERA_DISTANCE_RATIO = 100;
  var DETAIL_BORDER_LOAD_RATIO = 2.28;
  var DETAIL_BORDER_HIDE_RATIO = 2.42;
  var DETAIL_BORDER_ALTITUDE = 0.0026;
  var DETAIL_BORDER_COLOR = "#3a5c66";
  var DETAIL_BORDER_OPACITY = 0.11;
  var DETAIL_BORDER_URL = "/data/countries-50m.json";
  var DETAIL_BORDER_STEP_DEG = 1.15;

  function catalogList() {
    return global.ILC_COUNTRY_CATALOG || [];
  }

  function indexCatalog() {
    var byA2 = {};
    var byA3 = {};
    var list = catalogList();
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      byA2[item.isoA2] = item;
      if (item.isoA3) byA3[item.isoA3] = item;
    }
    return { byA2: byA2, byA3: byA3, list: list };
  }

  function normalizeCode(value) {
    if (value == null) return "";
    return String(value).trim().toUpperCase();
  }

  function isIsoA2(value) {
    var code = normalizeCode(value);
    return /^[A-Z]{2}$/.test(code);
  }

  function validRegionCode(value) {
    var code = normalizeCode(value);
    if (!code || code === "-99") return "";
    return isIsoA2(code) ? code : "";
  }

  var koDisplay = null;
  var enDisplay = null;
  try {
    if (typeof Intl !== "undefined" && typeof Intl.DisplayNames === "function") {
      koDisplay = new Intl.DisplayNames(["ko"], { type: "region" });
    }
  } catch (koErr) {
    koDisplay = null;
  }
  try {
    if (typeof Intl !== "undefined" && typeof Intl.DisplayNames === "function") {
      enDisplay = new Intl.DisplayNames(["en"], { type: "region" });
    }
  } catch (enErr) {
    enDisplay = null;
  }

  function displayRegionName(display, code) {
    if (!display || !code) return "";
    try {
      var name = display.of(code);
      if (name == null) return "";
      name = String(name).trim();
      if (!name || normalizeCode(name) === code) return "";
      return name;
    } catch (err) {
      return "";
    }
  }

  function geoJsonEnglishName(props) {
    var source = props || {};
    var name = source.NAME_EN || source.NAME || source.ADMIN || "";
    return String(name || "").trim();
  }

  function extractNameIsoA2(props) {
    var source = props || {};
    return validRegionCode(source.ISO_A2) || validRegionCode(source.ISO_A2_EH) || validRegionCode(source.WB_A2);
  }

  function resolveCountryNames(featureOrProps, catalogIndex) {
    var props = featureOrProps && featureOrProps.properties ? featureOrProps.properties : (featureOrProps || {});
    var code = extractNameIsoA2(props);
    var catalog = code && catalogIndex && catalogIndex.byA2 ? catalogIndex.byA2[code] : null;
    var geoName = geoJsonEnglishName(props);
    var nameKo = (catalog && catalog.nameKo) || displayRegionName(koDisplay, code) || geoName || code || "";
    var nameEn = (catalog && catalog.nameEn) || displayRegionName(enDisplay, code) || geoName || code || "";
    return { code: code, nameKo: nameKo, nameEn: nameEn };
  }

  function resolveIsoA2(props, catalogIndex) {
    var source = props || {};
    var isoA2 = normalizeCode(source.ISO_A2);
    if (isIsoA2(isoA2)) return isoA2;

    var isoA2Eh = normalizeCode(source.ISO_A2_EH);
    if (isIsoA2(isoA2Eh)) return isoA2Eh;

    var adm0A3 = normalizeCode(source.ADM0_A3);
    if (adm0A3 && adm0A3 !== "-99") {
      if (isIsoA2(adm0A3)) return adm0A3;
      if (catalogIndex.byA3[adm0A3]) return catalogIndex.byA3[adm0A3].isoA2;
    }

    var wbA2 = normalizeCode(source.WB_A2);
    if (isIsoA2(wbA2)) return wbA2;
    return "";
  }

  function darkGlobeDataUrl() {
    var canvas = document.createElement("canvas");
    canvas.width = 512;
    canvas.height = 256;
    var ctx = canvas.getContext("2d");
    var gradient = ctx.createRadialGradient(196, 78, 12, 256, 128, 300);
    gradient.addColorStop(0, "#2a4154");
    gradient.addColorStop(0.4, "#1c3140");
    gradient.addColorStop(0.75, FALLBACK_GLOBE);
    gradient.addColorStop(1, "#0d1822");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/png");
  }

  function loadTextureImage(url, signal) {
    return new Promise(function (resolve) {
      if (!url || (signal && signal.aborted)) {
        resolve("");
        return;
      }
      var img = new Image();
      function finish(ok) {
        if (signal) signal.removeEventListener("abort", onAbort);
        resolve(ok ? url : "");
      }
      function onAbort() {
        img.onload = null;
        img.onerror = null;
        finish(false);
      }
      img.onload = function () {
        if (signal && signal.aborted) {
          finish(false);
          return;
        }
        if (typeof img.decode === "function") {
          img.decode().then(function () { finish(true); }).catch(function () { finish(true); });
        } else {
          finish(true);
        }
      };
      img.onerror = function () { finish(false); };
      if (signal) signal.addEventListener("abort", onAbort);
      img.src = url;
    });
  }

  function readNightLightsPref() {
    try {
      var saved = global.localStorage.getItem(NIGHT_LIGHTS_STORAGE_KEY);
      if (saved === "1") return true;
      if (saved === "0") return false;
    } catch (err) {}
    return DEFAULT_NIGHT_LIGHTS_ENABLED;
  }

  function writeNightLightsPref(enabled) {
    try {
      global.localStorage.setItem(NIGHT_LIGHTS_STORAGE_KEY, enabled ? "1" : "0");
    } catch (err) {}
  }

  function glslFloat(value) {
    return Number(value).toFixed(4);
  }

  function glslList(values) {
    return values.map(glslFloat).join(", ");
  }

  function probeTexture(preferredUrl, signal) {
    var url = preferredUrl || DEFAULT_TEXTURE;
    return loadTextureImage(url, signal).then(function (okUrl) {
      if (okUrl || url === DEFAULT_TEXTURE) return okUrl;
      return loadTextureImage(DEFAULT_TEXTURE, signal);
    });
  }

  function loadGeoJson(url, signal) {
    if (!url || typeof fetch !== "function") {
      return Promise.resolve(null);
    }
    return fetch(url, signal ? { signal: signal } : undefined)
      .then(function (res) {
        if (!res.ok) throw new Error("geojson-http");
        return res.json();
      })
      .then(function (json) {
        if (!json || !json.features || !json.features.length) return null;
        return json;
      })
      .catch(function () {
        return null;
      });
  }

  function pixelRatio() {
    var mobile = isCoarsePointer() || (global.innerWidth && global.innerWidth < 820);
    var cap = mobile ? 1.75 : 1.5;
    return Math.min(global.devicePixelRatio || 1, cap);
  }

  function isCoarsePointer() {
    return !!(global.matchMedia && global.matchMedia("(pointer: coarse)").matches);
  }

  function seededRandom(seed) {
    var value = seed >>> 0;
    return function () {
      value = (value + 0x6d2b79f5) >>> 0;
      var t = value;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function drawSpaceBackground(canvas, width, height) {
    if (!canvas || !width || !height) return;
    var ratio = pixelRatio();
    var pixelWidth = Math.round(width * ratio);
    var pixelHeight = Math.round(height * ratio);
    if (canvas.width === pixelWidth && canvas.height === pixelHeight && canvas.__ilcDrawn === "indigo-radio") return;
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
    var ctx = canvas.getContext("2d");
    if (!ctx) return;
    canvas.__ilcDrawn = "indigo-radio";
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);

    var span = Math.max(width, height);
    var base = ctx.createRadialGradient(width * 0.5, height * 0.42, span * 0.04, width * 0.5, height * 0.52, span * 0.78);
    base.addColorStop(0, "#111A3A");
    base.addColorStop(0.48, "#0A1026");
    base.addColorStop(1, "#070D22");
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, width, height);

    var rand = seededRandom(20261228);
    var nebulae = [
      { x: 0.12, y: 0.22, r: 0.42, color: "36, 58, 112", alpha: 0.10 },
      { x: 0.88, y: 0.74, r: 0.46, color: "42, 54, 108", alpha: 0.08 },
      { x: 0.78, y: 0.14, r: 0.3, color: "28, 78, 104", alpha: 0.07 },
      { x: 0.18, y: 0.86, r: 0.32, color: "34, 48, 96", alpha: 0.07 }
    ];
    for (var n = 0; n < nebulae.length; n++) {
      var cloud = nebulae[n];
      for (var k = 0; k < 5; k++) {
        var cx = cloud.x * width + (rand() - 0.5) * cloud.r * span * 0.7;
        var cy = cloud.y * height + (rand() - 0.5) * cloud.r * span * 0.5;
        var cr = cloud.r * span * (0.35 + rand() * 0.45);
        var glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, cr);
        glow.addColorStop(0, "rgba(" + cloud.color + ", " + (cloud.alpha * 0.6) + ")");
        glow.addColorStop(0.5, "rgba(" + cloud.color + ", " + (cloud.alpha * 0.22) + ")");
        glow.addColorStop(1, "rgba(" + cloud.color + ", 0)");
        ctx.fillStyle = glow;
        ctx.fillRect(cx - cr, cy - cr, cr * 2, cr * 2);
      }
    }

    var tints = ["255, 255, 255", "255, 255, 255", "200, 220, 255", "255, 236, 210", "190, 205, 255"];
    var count = Math.min(900, Math.max(180, Math.round((width * height) / 2600)));
    var stars = seededRandom(4173);
    for (var i = 0; i < count; i++) {
      var x = stars() * width;
      var y = stars() * height;
      var size = stars();
      var radius = size > 0.97 ? 1.1 + stars() * 0.5 : 0.35 + size * 0.6;
      var alpha = 0.25 + stars() * 0.6;
      var tint = tints[Math.floor(stars() * tints.length)];
      if (radius > 1.05) {
        var halo = ctx.createRadialGradient(x, y, 0, x, y, radius * 4);
        halo.addColorStop(0, "rgba(" + tint + ", 0.35)");
        halo.addColorStop(1, "rgba(" + tint + ", 0)");
        ctx.fillStyle = halo;
        ctx.fillRect(x - radius * 4, y - radius * 4, radius * 8, radius * 8);
        alpha = 0.95;
      }
      ctx.fillStyle = "rgba(" + tint + ", " + alpha.toFixed(2) + ")";
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function createUi(root) {
    root.innerHTML =
      '<canvas class="ilc-globe-space" data-ilc-space="1" aria-hidden="true"></canvas>' +
      '<div class="ilc-globe-stage" data-ilc-stage="1"></div>' +
      '<div class="ilc-globe-self" data-ilc-self="1" aria-hidden="true" hidden></div>' +
      '<div class="ilc-globe-users" data-ilc-users="1"></div>' +
      '<div class="ilc-globe-ui">' +
        '<div class="ilc-globe-city" data-ilc-city="1" hidden></div>' +
        '<div class="ilc-globe-credit" data-ilc-credit="1">' +
          '<button type="button" class="ilc-globe-credit-btn" data-ilc-credit-btn="1" aria-label="데이터 출처 정보" title="데이터 출처 정보" aria-expanded="false" aria-controls="ilc-globe-credit-detail">' +
            '<svg width="26" height="26" viewBox="0 0 26 26" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" aria-hidden="true">' +
              '<circle cx="13" cy="13" r="12.25"/><path d="M13 12v6.5"/><circle cx="13" cy="8.3" r="0.5" fill="currentColor"/>' +
            "</svg>" +
          "</button>" +
          '<div class="ilc-globe-credit-detail" id="ilc-globe-credit-detail" data-ilc-credit-detail="1" role="region" aria-label="데이터 출처" hidden>' +
            '<p class="ilc-globe-credit-title">데이터 출처</p>' +
            "<ul>" +
              '<li lang="en"><strong>Night lights: NASA Earth Observatory / VIIRS</strong><br>Night lights: NASA Earth Observatory images by Joshua Stevens, using Suomi NPP VIIRS data from Miguel Román, NASA GSFC</li>' +
              '<li><strong>도시</strong> <a href="https://www.geonames.org/" target="_blank" rel="noopener noreferrer">GeoNames</a> (CC BY 4.0)</li>' +
              '<li><strong>공항</strong> <a href="https://ourairports.com/data/" target="_blank" rel="noopener noreferrer">OurAirports</a> (Public Domain)</li>' +
              '<li><strong>국경선</strong> <a href="https://www.naturalearthdata.com/" target="_blank" rel="noopener noreferrer">Natural Earth</a> (Public Domain)</li>' +
            "</ul>" +
          "</div>" +
        "</div>" +
        '<div class="ilc-globe-recover" data-ilc-recover="1" hidden>' +
          '<p>그래픽 연결이 잠시 끊겼습니다.</p>' +
          '<button type="button" class="ilc-globe-map-btn" data-ilc-recover-btn="1">다시 불러오기</button>' +
        "</div>" +
        '<div class="ilc-globe-card" data-ilc-card="1">' +
          '<div class="ilc-globe-card-head">' +
            '<h2 class="ilc-globe-card-title" data-ilc-name-ko="1"></h2>' +
            '<p class="ilc-globe-card-en" data-ilc-name-en="1"></p>' +
            '<p class="ilc-globe-card-cities" data-ilc-city-count="1"></p>' +
          "</div>" +
        "</div>" +
      "</div>";

    return {
      space: root.querySelector("[data-ilc-space]"),
      stage: root.querySelector("[data-ilc-stage]"),
      selfDot: root.querySelector("[data-ilc-self]"),
      users: root.querySelector("[data-ilc-users]"),
      city: root.querySelector("[data-ilc-city]"),
      credit: root.querySelector("[data-ilc-credit]"),
      creditBtn: root.querySelector("[data-ilc-credit-btn]"),
      creditDetail: root.querySelector("[data-ilc-credit-detail]"),
      recover: root.querySelector("[data-ilc-recover]"),
      recoverBtn: root.querySelector("[data-ilc-recover-btn]"),
      card: root.querySelector("[data-ilc-card]"),
      nameKo: root.querySelector("[data-ilc-name-ko]"),
      nameEn: root.querySelector("[data-ilc-name-en]"),
      cityCount: root.querySelector("[data-ilc-city-count]")
    };
  }

  function unwrapLng(lng, ref) {
    var x = Number(lng);
    var base = Number(ref) || 0;
    while (x - base > 180) x -= 360;
    while (x - base < -180) x += 360;
    return x;
  }

  function geometryPolygons(geometry) {
    if (!geometry) return [];
    if (geometry.type === "Polygon") return [geometry.coordinates || []];
    if (geometry.type === "MultiPolygon") return geometry.coordinates || [];
    if (geometry.type === "GeometryCollection" && geometry.geometries) {
      var out = [];
      for (var i = 0; i < geometry.geometries.length; i++) {
        out = out.concat(geometryPolygons(geometry.geometries[i]));
      }
      return out;
    }
    return [];
  }

  function create(container, options) {
    if (!container) throw new Error("ILCGlobeNebula.create: container is required");
    if (typeof global.Globe !== "function") throw new Error("ILCGlobeNebula.create: Globe is not loaded");

    var opts = options || {};
    var catalogIndex = indexCatalog();
    var countryIndex = { byA2: {}, list: [] };
    var destroyed = false;
    var features = [];
    var microFeatures = [];
    var basePolygonFeatures = [];
    var zoomedPolygonFeatures = [];
    var microOutlinesVisible = false;
    var detailBorderState = "idle";
    var detailBorderAbort = null;
    var detailBorderTopology = null;
    var detailBorderLines = null;
    var detailBorderMaterial = null;
    var detailBordersVisible = false;
    var polygonRoots = [];
    var polygonBatch = null;
    var polygonBatchCheckUntil = 0;
    var polygonBatchKey = "";
    var hoverResumeTimer = null;
    var detailPreloadTimer = null;
    var presenceScaleApplied = 0;
    var polygonCodes = {};
    var lastTap = false;
    var pointerStart = null;
    var lastGlobePointer = null;
    var singleTapTimer = null;
    var previewCountryCode = "";
    var pinTapHandled = false;
    var tapSelectedRhythmNode = false;
    var POINT_TAP_CAMERA = "keep-everything";
    var hasUserInteracted = false;
    var startCountryApplied = false;
    var startCountry = null;
    var startGeoTimer = 0;
    var startGeoSettled = false;
    // The host may supply a closer start view; the country center waits briefly as its fallback.
    var startFocusPending = !!opts.waitForStartFocus;
    var startFocusSet = false;
    var heldStartCountry = null;
    var resizeObserver = null;
    var globe = null;
    var freeRotate = null;
    var presenceDots = [];
    var internetNodes = [];
    var airportNodes = [];
    var internetMeshes = [];
    var airportMeshes = [];
    var layerMode = "cities";
    var airportClusterSets = null;
    var microRhythmMeshes = [];
    var microRhythmNodesCache = [];
    var internetGroup = null;
    var rhythmClusterBand = "";
    var rhythmLayerReady = false;
    var nightMesh = null;
    var nightUniforms = null;
    var nightLightsOn = readNightLightsPref();
    var nightLightsState = "idle"; // idle | loading | ready | failed
    var nightLightsImage = null;
    var nightLightsTexture = null;
    var onLayersChange = typeof opts.onLayersChange === "function" ? opts.onLayersChange : null;
    var layersKey = "";
    var rhythmTimer = null;
    var rhythmMinute = "";
    var rhythmCache = {};
    var rhythmMaterials = null;
    var rhythmPointCtors = null;
    var rhythmParticleProbe = false;
    var rhythmClusterSets = null;
    var rhythmGrid = null;
    var rhythmNodeById = null;
    var rhythmTzList = [];
    var cityLabelKey = "";
    var renderMonitorRaf = 0;
    var renderAwakeUntil = 0;
    var renderPointerActive = false;
    var renderLastPose = "";
    var renderPaused = false;
    var renderResuming = false;
    var contextLost = false;
    var contextCanvas = null;
    var pinTexture = null;
    var presenceMaterials = null;
    var presenceSelfPoints = null;
    var selfDotLocation = null;
    var mapUsers = [];
    var mapUserLabels = [];
    var selectedMapUser = "";
    var mapUserTap = false;
    var onSelectMapUser = typeof opts.onSelectMapUser === "function" ? opts.onSelectMapUser : function () {};
    var presenceOtherPoints = null;
    var selectedCityId = "";
    // When set, the host draws the place card instead of the built-in label.
    var onPlaceCard = typeof opts.onPlaceCard === "function" ? opts.onPlaceCard : null;
    var onEmptyLandTap = typeof opts.onEmptyLandTap === "function" ? opts.onEmptyLandTap : null;
    var placeCardId = "";
    var coordPin = null;
    var coordTapTimer = null;
    var coordTapPoint = null;
    var coordTapArmedAt = 0;
    var coordTapSuppress = false;
    var coordTapHold = false;
    var coordTapHoldTimer = null;
    var microRhythmVisible = false;
    var sceneRevealed = false;
    var revealForced = false;
    var revealTimer = null;
    var revealRaf = 0;
    var textureWaitRaf = 0;
    var internetRetryRaf = 0;
    var rhythmRetryTimer = null;
    var loadAbort = typeof AbortController === "function" ? new AbortController() : null;
    var loadSignal = loadAbort ? loadAbort.signal : null;
    var textureApplied = false;
    var polygonsApplied = false;
    var nodesApplied = false;
    var viewApplied = false;

    var state = {
      highlightedCountries: Array.isArray(opts.highlightedCountries) ? opts.highlightedCountries.slice() : [],
      countrySummaries: opts.countrySummaries || {},
      pins: Array.isArray(opts.pins) ? opts.pins.slice() : [],
      selectedCountryCode: opts.selectedCountryCode || null,
      satelliteTextureUrl: opts.satelliteTextureUrl || DEFAULT_TEXTURE,
      countriesGeoJsonUrl: opts.countriesGeoJsonUrl || DEFAULT_GEOJSON,
      microstatesGeoJsonUrl: opts.microstatesGeoJsonUrl || DEFAULT_MICRO_GEOJSON,
      internetNodesUrl: opts.internetNodesUrl || DEFAULT_INTERNET_NODES,
      airportNodesUrl: opts.airportNodesUrl || DEFAULT_AIRPORT_NODES,
      onLayerMode: typeof opts.onLayerMode === "function" ? opts.onLayerMode : function () {},
      onSelectCountry: typeof opts.onSelectCountry === "function" ? opts.onSelectCountry : function () {},
      onSelectPin: typeof opts.onSelectPin === "function" ? opts.onSelectPin : function () {}
    };

    container.classList.add("ilc-globe-root");
    var ui = createUi(container);

    function highlightedMap() {
      var map = {};
      for (var i = 0; i < state.highlightedCountries.length; i++) {
        map[normalizeCode(state.highlightedCountries[i])] = true;
      }
      return map;
    }

    function countryCodeOf(feature) {
      if (!feature) return "";
      if (feature.__ilcCode) return feature.__ilcCode;
      var props = feature.properties || {};
      var code = resolveIsoA2(props, catalogIndex) || extractNameIsoA2(props);
      if (!code) {
        var adm0 = normalizeCode(props.ADM0_A3);
        if (adm0 && adm0 !== "-99") code = adm0;
      }
      feature.__ilcCode = code;
      return code;
    }

    function lookupCountry(code) {
      var key = normalizeCode(code);
      if (!key) return null;
      if (countryIndex.byA2[key]) return countryIndex.byA2[key];
      if (catalogIndex.byA2[key]) return catalogIndex.byA2[key];
      return null;
    }

    function majorCityCount(code) {
      var want = normalizeCode(code);
      if (!want) return 0;
      var count = 0;
      for (var i = 0; i < internetNodes.length; i++) {
        if (normalizeCode(internetNodes[i].isoA2) === want) count++;
      }
      if (!count && isMicroCode(want)) count = 1;
      return count;
    }

    function majorAirportCount(code) {
      var want = normalizeCode(code);
      if (!want) return 0;
      var count = 0;
      for (var i = 0; i < airportNodes.length; i++) {
        if (normalizeCode(airportNodes[i].isoA2) === want) count++;
      }
      return count;
    }

    function cardCountText(code) {
      if (layerMode === "off") return "";
      if (layerMode === "airports") return "주요 공항 " + majorAirportCount(code) + "개";
      if (layerMode === "both") return "주요 도시 " + majorCityCount(code) + "개 · 공항 " + majorAirportCount(code) + "개";
      return "주요 도시 " + majorCityCount(code) + "개";
    }

    function currentCountry() {
      var code = normalizeCode(state.selectedCountryCode);
      if (!code) return null;
      var known = lookupCountry(code);
      if (known) return known;
      var matched = featuresForCode(code);
      if (matched.length) {
        var names = resolveCountryNames(matched[0], catalogIndex);
        var center = countryCentroid(matched[0]);
        return {
          isoA2: code,
          nameKo: names.nameKo || code,
          nameEn: names.nameEn || code,
          lat: center.lat,
          lng: center.lng
        };
      }
      return { isoA2: code, nameKo: code, nameEn: code, lat: 0, lng: 0 };
    }

    function renderCard() {
      var country = currentCountry();
      if (!country) {
        ui.card.classList.remove("is-open");
        return;
      }
      ui.nameKo.textContent = country.nameKo || country.isoA2;
      ui.nameEn.textContent = country.nameEn || "";
      if (ui.cityCount) ui.cityCount.textContent = cardCountText(country.isoA2);
      ui.card.classList.add("is-open");
    }

    function isMicroCode(code) {
      return !!MICROSTATE_CODES[normalizeCode(code)];
    }

    function fallbackDots() {
      var dots = [];
      if (features.length) return dots;
      if (state.pins && state.pins.length) return dots;
      for (var i = 0; i < catalogIndex.list.length; i++) {
        var item = catalogIndex.list[i];
        if (item.micro || isMicroCode(item.isoA2)) continue;
        dots.push({
          id: "fallback-" + item.isoA2,
          countryCode: item.isoA2,
          label: item.nameKo,
          lat: item.lat,
          lng: item.lng,
          kind: "city",
          note: "임시 위치 점"
        });
      }
      return dots;
    }

    function allPins() {
      var list = [];
      var seen = {};
      var source = (state.pins || []).concat(fallbackDots());
      for (var i = 0; i < source.length; i++) {
        var pin = source[i];
        if (!pin || pin.lat == null || pin.lng == null) continue;
        var key = pin.id || (pin.countryCode + ":" + pin.lat + ":" + pin.lng);
        if (seen[key]) continue;
        seen[key] = true;
        list.push(pin);
      }
      return list;
    }

    function refreshPolygons() {
      if (!globe) return;
      var selected = normalizeCode(previewCountryCode || state.selectedCountryCode);
      var highlights = highlightedMap();

      globe
        .polygonCapColor(function (feat) {
          var code = countryCodeOf(feat);
          if (code && code === selected) return "rgba(126, 164, 176, 0.22)";
          if (code && highlights[code]) return "rgba(110, 148, 160, 0.14)";
          return "rgba(92, 128, 138, 0.02)";
        })
        .polygonStrokeColor(function (feat) {
          var code = countryCodeOf(feat);
          if (code && code === selected) return "rgba(58, 92, 102, 0.11)";
          if (code && highlights[code]) return "rgba(72, 128, 122, 0.16)";
          return "rgba(58, 92, 102, 0.11)";
        })
        .polygonSideColor(function (feat) {
          var code = countryCodeOf(feat);
          return code && code === selected ? "rgba(110, 148, 160, 0.16)" : "rgba(0, 0, 0, 0)";
        })
        .polygonAltitude(function (feat) {
          var code = countryCodeOf(feat);
          if (isMicroCode(code)) return code && code === selected ? 0.0034 : 0.0028;
          return code && code === selected ? 0.0032 : 0.0025;
        });
      var nextPolygons = microOutlinesVisible ? zoomedPolygonFeatures : basePolygonFeatures;
      if (globe.polygonsData() !== nextPolygons) {
        globe.polygonsData(nextPolygons);
      }
      markPolygonOrder();
    }

    function globeRadiusValue() {
      return globe && typeof globe.getGlobeRadius === "function" ? globe.getGlobeRadius() : 100;
    }

    function clampDistanceRatio(ratio) {
      var minRatio = MIN_CAMERA_DISTANCE_RATIO;
      var maxRatio = MAX_CAMERA_DISTANCE_RATIO;
      if (maxRatio < minRatio) maxRatio = minRatio;
      var value = typeof ratio === "number" && isFinite(ratio) ? ratio : (1 + FOCUS_ALTITUDE);
      return Math.max(minRatio, Math.min(maxRatio, value));
    }

    function clampAltitude(altitude) {
      var ratio = 1 + (typeof altitude === "number" && isFinite(altitude) ? altitude : FOCUS_ALTITUDE);
      return clampDistanceRatio(ratio) - 1;
    }

    function initialCameraAltitude() {
      return clampAltitude(FOCUS_ALTITUDE);
    }

    function currentDistanceRatio(pov) {
      if (pov && typeof pov.altitude === "number" && isFinite(pov.altitude)) return 1 + pov.altitude;
      if (globe && typeof globe.camera === "function") {
        var camera = globe.camera();
        if (camera && camera.position && typeof camera.position.length === "function") {
          return camera.position.length() / Math.max(1, globeRadiusValue());
        }
      }
      if (globe && typeof globe.pointOfView === "function") {
        var current = globe.pointOfView() || {};
        if (typeof current.altitude === "number") return 1 + current.altitude;
      }
      return 1 + FOCUS_ALTITUDE;
    }

    function applyCameraDistanceLimits() {
      if (!globe || typeof globe.controls !== "function") return;
      var controls = globe.controls();
      if (!controls) return;
      var radius = globeRadiusValue();
      controls.minDistance = radius * MIN_CAMERA_DISTANCE_RATIO;
      controls.maxDistance = radius * MAX_CAMERA_DISTANCE_RATIO;
      if (controls.maxDistance < controls.minDistance) controls.maxDistance = controls.minDistance;
    }

    function clampCameraDistance() {
      if (!globe || typeof globe.camera !== "function") return;
      applyCameraDistanceLimits();
      var camera = globe.camera();
      if (!camera || !camera.position || typeof camera.position.length !== "function") return;
      var radius = globeRadiusValue();
      var dist = camera.position.length();
      if (!(dist > 0)) return;
      var next = clampDistanceRatio(dist / radius) * radius;
      if (Math.abs(next - dist) < 1e-4) return;
      camera.position.multiplyScalar(next / dist);
      var controls = globe.controls && globe.controls();
      if (controls && typeof controls.update === "function") controls.update();
    }

    function setGlobePointOfView(pov, durationMs) {
      if (!globe || typeof globe.pointOfView !== "function" || !pov) return;
      globe.pointOfView({
        lat: pov.lat,
        lng: pov.lng,
        altitude: clampAltitude(pov.altitude)
      }, durationMs);
    }

    function noRaycast() {}

    function markPolygonOrder() {
      if (!globe || typeof globe.scene !== "function") return;
      // three-globe builds polygons on a later tick, so keep checking briefly.
      polygonBatchCheckUntil = Date.now() + 1500;
      collectPolygons();
      syncPolygonBatch();
      wakeRenderer(600);
    }

    function collectPolygons() {
      polygonRoots = [];
      globe.scene().traverse(function (obj) {
        if (!obj || obj.__globeObjType !== "polygon") return;
        polygonRoots.push(obj);
        obj.renderOrder = 2;
        for (var c = 0; c < obj.children.length; c++) {
          var child = obj.children[c];
          child.renderOrder = 2;
          // The filled shape already covers clicks inside each country.
          if (child.isLineSegments) child.raycast = noRaycast;
          var materials = child.material ? (Array.isArray(child.material) ? child.material : [child.material]) : [];
          for (var mi = 0; mi < materials.length; mi++) {
            var material = materials[mi];
            if (!material) continue;
            material.depthWrite = false;
            material.depthTest = true;
            material.forceSinglePass = true;
          }
        }
      });
    }

    function capGroup(geometry) {
      var groups = geometry && geometry.groups;
      if (!groups) return null;
      for (var i = 0; i < groups.length; i++) if (groups[i].materialIndex === 1) return groups[i];
      return null;
    }

    function polygonParts(root) {
      var mesh = root.children[0];
      var stroke = root.children[1];
      if (!mesh || !stroke || !Array.isArray(mesh.material) || !mesh.material[1] || !stroke.material) return null;
      if (!mesh.geometry || !mesh.geometry.index || !capGroup(mesh.geometry)) return null;
      if (!stroke.geometry || !stroke.geometry.getAttribute("position")) return null;
      return { mesh: mesh, stroke: stroke };
    }

    function isPlainPolygon(root) {
      var code = countryCodeOf(root.__data && root.__data.data);
      return !isMicroCode(code) && Math.abs(root.children[0].material[1].opacity - 0.02) < 0.001;
    }

    function mergedGeometry(Ctor, Attribute, list, pick) {
      var total = 0;
      var i;
      for (i = 0; i < list.length; i++) total += pick(list[i]).count;
      var out = new Float32Array(total * 3);
      var o = 0;
      for (i = 0; i < list.length; i++) {
        var obj = list[i];
        var range = pick(obj);
        var src = obj.geometry.getAttribute("position").array;
        var index = obj.geometry.index ? obj.geometry.index.array : null;
        var s = obj.scale.x;
        for (var k = range.start; k < range.start + range.count; k++) {
          var v = (index ? index[k] : k) * 3;
          out[o++] = src[v] * s;
          out[o++] = src[v + 1] * s;
          out[o++] = src[v + 2] * s;
        }
      }
      var geometry = new Ctor();
      geometry.setAttribute("position", new Attribute(out, 3));
      return geometry;
    }

    function setBatchObject(slot, sample, list, pick) {
      var Ctor = bufferGeometryCtor(sample.geometry);
      var Attribute = sample.geometry.getAttribute("position").constructor;
      var geometry = mergedGeometry(Ctor, Attribute, list, pick);
      var source = Array.isArray(sample.material) ? sample.material[1] : sample.material;
      var obj = polygonBatch[slot];
      if (!obj) {
        var material = source.clone();
        material.visible = true;
        material.forceSinglePass = true;
        obj = new sample.constructor(geometry, material);
        obj.renderOrder = 2;
        obj.frustumCulled = false;
        obj.raycast = noRaycast;
        globe.scene().add(obj);
        polygonBatch[slot] = obj;
      } else {
        obj.geometry.dispose();
        obj.geometry = geometry;
      }
      obj.material.color.copy(source.color);
      obj.material.opacity = source.opacity;
    }

    // Draws the unselected countries as one shape and one outline instead of
    // hundreds of separate objects. The originals stay in place for clicks.
    function syncPolygonBatch() {
      if (!globe) return;
      var plain = [];
      var key = polygonRoots.length + ":";
      for (var i = 0; i < polygonRoots.length; i++) {
        var root = polygonRoots[i];
        var parts = polygonParts(root);
        if (!parts) continue;
        var batched = isPlainPolygon(root);
        parts.mesh.material[0].visible = parts.mesh.material[0].opacity > 0;
        parts.mesh.material[1].visible = !batched;
        parts.stroke.material.visible = !batched;
        if (batched) plain.push(parts);
        else key += i + ",";
      }
      if (plain.length) key += "|" + plain.length + "|" + plain[0].mesh.geometry.id + "|" + plain[0].mesh.scale.x;
      if (key !== polygonBatchKey) {
        polygonBatchKey = key;
        if (!polygonBatch) polygonBatch = { caps: null, strokes: null };
        if (plain.length) {
          var meshes = plain.map(function (p) { return p.mesh; });
          var strokes = plain.map(function (p) { return p.stroke; });
          setBatchObject("caps", meshes[0], meshes, function (m) { return capGroup(m.geometry); });
          setBatchObject("strokes", strokes[0], strokes, function (m) {
            return { start: 0, count: m.geometry.index ? m.geometry.index.count : m.geometry.getAttribute("position").count };
          });
        }
        if (polygonBatch.caps) polygonBatch.caps.visible = plain.length > 0;
        polygonBatch.empty = !plain.length;
      }
      applyDetailBorderVisibility();
    }

    function disposePolygonBatch() {
      if (!polygonBatch) return;
      [polygonBatch.caps, polygonBatch.strokes].forEach(function (obj) {
        if (!obj) return;
        if (globe) globe.scene().remove(obj);
        obj.geometry.dispose();
        obj.material.dispose();
      });
      polygonBatch = null;
      polygonRoots = [];
    }

    function detailLineCtors() {
      if (!globe || typeof globe.scene !== "function") return null;
      var found = null;
      globe.scene().traverse(function (obj) {
        if (!found && obj && (obj.isLineSegments || obj.type === "LineSegments") && obj.material) found = obj;
      });
      if (!found) return null;
      var base = presenceThree();
      if (!base) return null;
      return {
        LineSegments: found.constructor,
        LineBasicMaterial: found.material.constructor,
        BufferGeometry: base.BufferGeometry,
        Attribute: base.Attribute
      };
    }

    function polarPoint(lat, lng, radius) {
      var phi = (90 - lat) * Math.PI / 180;
      var theta = (90 - lng) * Math.PI / 180;
      var phiSin = Math.sin(phi);
      return {
        x: radius * phiSin * Math.cos(theta),
        y: radius * Math.cos(phi),
        z: radius * phiSin * Math.sin(theta)
      };
    }

    function decodeTopoArc(topology, index) {
      var arcs = topology && topology.arcs;
      if (!arcs || !arcs.length) return [];
      var reverse = index < 0;
      var arc = arcs[reverse ? ~index : index];
      if (!arc || !arc.length) return [];
      var transform = topology.transform;
      var scale = transform && transform.scale ? transform.scale : null;
      var translate = transform && transform.translate ? transform.translate : null;
      var x = 0;
      var y = 0;
      var coords = [];
      for (var i = 0; i < arc.length; i++) {
        var point = arc[i] || [];
        x += Number(point[0]) || 0;
        y += Number(point[1]) || 0;
        var lng = scale ? x * scale[0] + translate[0] : x;
        var lat = scale ? y * scale[1] + translate[1] : y;
        coords.push([lng, lat]);
      }
      if (reverse) coords.reverse();
      return coords;
    }

    function densifyBorderSegment(a, b, out) {
      var lng1 = Number(a[0]) || 0;
      var lat1 = Number(a[1]) || 0;
      var lng2 = Number(b[0]) || 0;
      var lat2 = Number(b[1]) || 0;
      var dLng = lng2 - lng1;
      if (dLng > 180) dLng -= 360;
      if (dLng < -180) dLng += 360;
      var dLat = lat2 - lat1;
      var span = Math.max(Math.abs(dLng), Math.abs(dLat));
      var steps = Math.max(1, Math.ceil(span / DETAIL_BORDER_STEP_DEG));
      for (var s = 0; s < steps; s++) {
        var t0 = s / steps;
        var t1 = (s + 1) / steps;
        out.push([lng1 + dLng * t0, lat1 + dLat * t0]);
        out.push([lng1 + dLng * t1, lat1 + dLat * t1]);
      }
    }

    function buildDetailBorderLines(topology) {
      var ctors = detailLineCtors();
      if (!ctors || !topology || !topology.arcs || !topology.arcs.length) return false;
      disposeDetailBorders(false);
      var pairs = [];
      for (var i = 0; i < topology.arcs.length; i++) {
        var coords = decodeTopoArc(topology, i);
        for (var c = 1; c < coords.length; c++) densifyBorderSegment(coords[c - 1], coords[c], pairs);
      }
      if (!pairs.length) return false;
      var radius = globeRadiusValue() * (1 + DETAIL_BORDER_ALTITUDE);
      var positions = new Float32Array(pairs.length * 3);
      for (var p = 0; p < pairs.length; p++) {
        var xyz = polarPoint(pairs[p][1], pairs[p][0], radius);
        positions[p * 3] = xyz.x;
        positions[p * 3 + 1] = xyz.y;
        positions[p * 3 + 2] = xyz.z;
      }
      var geometry = new ctors.BufferGeometry();
      geometry.setAttribute("position", new ctors.Attribute(positions, 3));
      var material = new ctors.LineBasicMaterial();
      if (material.color && material.color.set) material.color.set(DETAIL_BORDER_COLOR);
      material.transparent = true;
      material.opacity = DETAIL_BORDER_OPACITY;
      material.depthWrite = false;
      material.depthTest = true;
      material.needsUpdate = true;
      var lines = new ctors.LineSegments(geometry, material);
      lines.renderOrder = 2;
      lines.frustumCulled = false;
      lines.visible = false;
      lines.raycast = function () {};
      globe.scene().add(lines);
      detailBorderLines = lines;
      detailBorderMaterial = material;
      return true;
    }

    function disposeDetailBorders(clearTopology) {
      if (detailBorderLines && globe && typeof globe.scene === "function") {
        try { globe.scene().remove(detailBorderLines); } catch (removeErr) {}
      }
      if (detailBorderLines && detailBorderLines.geometry && detailBorderLines.geometry.dispose) {
        detailBorderLines.geometry.dispose();
      }
      if (detailBorderMaterial && detailBorderMaterial.dispose) detailBorderMaterial.dispose();
      detailBorderLines = null;
      detailBorderMaterial = null;
      detailBordersVisible = false;
      if (clearTopology) detailBorderTopology = null;
    }

    function abortDetailBorderLoad() {
      if (!detailBorderAbort) return;
      try { detailBorderAbort.abort(); } catch (abortErr) {}
      detailBorderAbort = null;
    }

    function applyDetailBorderVisibility() {
      if (detailBorderLines) detailBorderLines.visible = !!detailBordersVisible;
      if (polygonBatch && polygonBatch.strokes) {
        polygonBatch.strokes.visible = !detailBordersVisible && !polygonBatch.empty;
      }
      for (var i = 0; i < polygonRoots.length; i++) {
        var root = polygonRoots[i];
        var stroke = root.children[1];
        if (!stroke || !stroke.isLineSegments) continue;
        stroke.visible = !detailBordersVisible || isMicroCode(countryCodeOf(root.__data && root.__data.data));
      }
    }

    function syncDetailBorders(pov) {
      if (!globe || destroyed) {
        if (detailBordersVisible) {
          detailBordersVisible = false;
          applyDetailBorderVisibility();
        }
        return;
      }
      var ratio = currentDistanceRatio(pov);
      if (ratio <= DETAIL_BORDER_LOAD_RATIO) loadDetailBorders();
      if (detailBorderState === "loaded" && detailBorderTopology && !detailBorderLines) {
        buildDetailBorderLines(detailBorderTopology);
      }
      var nextVisible = false;
      if (detailBorderState === "loaded" && detailBorderLines) {
        nextVisible = detailBordersVisible
          ? ratio <= DETAIL_BORDER_HIDE_RATIO
          : ratio <= DETAIL_BORDER_LOAD_RATIO;
      }
      if (nextVisible !== detailBordersVisible) {
        detailBordersVisible = nextVisible;
        applyDetailBorderVisibility();
      }
    }

    function loadDetailBorders() {
      if (destroyed || detailBorderState === "loading" || detailBorderState === "loaded" || detailBorderState === "failed") return;
      if (typeof fetch !== "function") {
        detailBorderState = "failed";
        return;
      }
      detailBorderState = "loading";
      detailBorderAbort = typeof AbortController === "function" ? new AbortController() : null;
      var signal = detailBorderAbort ? detailBorderAbort.signal : null;
      fetch(DETAIL_BORDER_URL, signal ? { signal: signal } : undefined)
        .then(function (res) {
          if (!res.ok) throw new Error("detail-border-http");
          return res.json();
        })
        .then(function (topology) {
          if (destroyed || (signal && signal.aborted)) return;
          if (!topology || topology.type !== "Topology" || !topology.arcs || !topology.arcs.length) {
            throw new Error("detail-border-format");
          }
          detailBorderTopology = topology;
          detailBorderState = "loaded";
          detailBorderAbort = null;
          buildDetailBorderLines(topology);
          syncDetailBorders();
          wakeRenderer(1400);
        })
        .catch(function (err) {
          if (destroyed || (err && err.name === "AbortError") || (signal && signal.aborted)) return;
          detailBorderState = "failed";
          detailBorderAbort = null;
          detailBordersVisible = false;
          applyDetailBorderVisibility();
        });
    }

    function syncMicroOutlineVisibility(pov) {
      if (!globe) return;
      var altitude = pov && typeof pov.altitude === "number" ? pov.altitude : null;
      if (altitude == null) {
        var current = globe.pointOfView();
        altitude = current && typeof current.altitude === "number" ? current.altitude : FOCUS_ALTITUDE;
      }
      var nextVisible = altitude <= MICROSTATE_VISIBLE_ALTITUDE;
      if (nextVisible === microOutlinesVisible) return;
      microOutlinesVisible = nextVisible;
      refreshPolygons();
    }

    function bufferGeometryCtor(geometry) {
      var proto = Object.getPrototypeOf(geometry);
      var found = geometry && geometry.constructor;
      while (proto) {
        if (Object.prototype.hasOwnProperty.call(proto, "setAttribute") && proto.constructor) {
          found = proto.constructor;
        }
        proto = Object.getPrototypeOf(proto);
      }
      return found;
    }

    function isColorMaterial(material) {
      return !!(material && material.color && (
        material.isMeshBasicMaterial ||
        material.isMeshPhongMaterial ||
        material.isMeshLambertMaterial ||
        material.isMeshStandardMaterial
      ));
    }

    function presenceThree() {
      if (!globe || typeof globe.scene !== "function") return null;
      var mesh = null;
      var colorMesh = null;
      globe.scene().traverse(function (obj) {
        if (obj && obj.isMesh && obj.geometry && obj.material) {
          if (!mesh) mesh = obj;
          if (!colorMesh && isColorMaterial(obj.material)) colorMesh = obj;
        }
      });
      var source = colorMesh || mesh;
      if (!source) return null;
      var geometry = source.geometry;
      var position = geometry.getAttribute && geometry.getAttribute("position");
      var BufferGeometry = bufferGeometryCtor(geometry);
      if (!position || !position.constructor || !BufferGeometry) return null;
      return {
        Mesh: source.constructor,
        material: source.material,
        BufferGeometry: BufferGeometry,
        Attribute: position.constructor
      };
    }

    function makeDiscGeometry(ctors, radius, innerRadius) {
      var segments = 32;
      var positions = [];
      var uvs = [];
      var indices = [];
      var i;
      if (!innerRadius) {
        positions.push(0, 0, 0);
        uvs.push(0.5, 0.5);
        for (i = 0; i <= segments; i++) {
          var angle = (i / segments) * Math.PI * 2;
          var px = Math.cos(angle);
          var py = Math.sin(angle);
          positions.push(px * radius, py * radius, 0);
          uvs.push(0.5 + px * 0.5, 0.5 + py * 0.5);
        }
        for (i = 1; i <= segments; i++) indices.push(0, i, i + 1);
      } else {
        for (i = 0; i <= segments; i++) {
          var ringAngle = (i / segments) * Math.PI * 2;
          var cx = Math.cos(ringAngle);
          var cy = Math.sin(ringAngle);
          positions.push(cx * innerRadius, cy * innerRadius, 0);
          positions.push(cx * radius, cy * radius, 0);
          uvs.push(0.5 + cx * 0.35, 0.5 + cy * 0.35);
          uvs.push(0.5 + cx * 0.5, 0.5 + cy * 0.5);
        }
        for (i = 0; i < segments; i++) {
          var a = i * 2;
          indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        }
      }
      var geometry = new ctors.BufferGeometry();
      geometry.setAttribute("position", new ctors.Attribute(new Float32Array(positions), 3));
      geometry.setAttribute("uv", new ctors.Attribute(new Float32Array(uvs), 2));
      geometry.setIndex(indices);
      if (geometry.computeVertexNormals) geometry.computeVertexNormals();
      return geometry;
    }

    function findSceneMaterial(predicate) {
      var found = null;
      if (!globe || typeof globe.scene !== "function") return null;
      globe.scene().traverse(function (obj) {
        if (found || !obj || !obj.material) return;
        var mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (var i = 0; i < mats.length; i++) {
          if (mats[i] && predicate(mats[i])) {
            found = mats[i];
            return;
          }
        }
      });
      return found;
    }

    function findMapTexture() {
      var found = null;
      if (!globe || typeof globe.scene !== "function") return null;
      globe.scene().traverse(function (obj) {
        if (found || !obj || !obj.material) return;
        var mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (var i = 0; i < mats.length; i++) {
          if (mats[i] && mats[i].map && mats[i].map.image) {
            found = mats[i].map;
            return;
          }
        }
      });
      return found;
    }

    function ensurePinTexture() {
      if (pinTexture) return pinTexture;
      var sample = findMapTexture();
      if (!sample || !sample.constructor) return null;
      var canvas = document.createElement("canvas");
      canvas.width = 64;
      canvas.height = 64;
      var ctx = canvas.getContext("2d");
      if (!ctx) return null;
      ctx.clearRect(0, 0, 64, 64);
      var gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 31);
      gradient.addColorStop(0, "rgba(255,255,255,1)");
      gradient.addColorStop(0.84, "rgba(255,255,255,1)");
      gradient.addColorStop(0.94, "rgba(255,255,255,0.72)");
      gradient.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(32, 32, 31, 0, Math.PI * 2);
      ctx.fill();
      pinTexture = new sample.constructor(canvas);
      pinTexture.generateMipmaps = false;
      pinTexture.minFilter = 1006;
      pinTexture.magFilter = 1006;
      pinTexture.needsUpdate = true;
      if (pinTexture.colorSpace !== undefined && sample.colorSpace) pinTexture.colorSpace = sample.colorSpace;
      return pinTexture;
    }

    function makePinMaterial(ctors, color, opacity, useMap) {
      var basic = findSceneMaterial(function (material) { return !!material.isMeshBasicMaterial; });
      var material = (basic || ctors.material).clone();
      if (material.map) material.map = null;
      if (useMap) {
        var texture = ensurePinTexture();
        if (texture) material.map = texture;
      }
      if (material.color && material.color.set) material.color.set(color);
      if (material.emissive && material.emissive.set) material.emissive.set(color);
      material.transparent = true;
      material.opacity = opacity;
      material.depthTest = true;
      material.depthWrite = false;
      material.side = 2;
      material.blending = BLEND_NORMAL;
      material.needsUpdate = true;
      return material;
    }

    function makePresenceMaterial(ctors, color) {
      return makePinMaterial(ctors, color, 1, true);
    }

    function placePresenceObject(obj, lat, lng, altitude) {
      var pos = globe.getCoords(lat, lng, altitude);
      obj.position.set(pos.x, pos.y, pos.z);
      var normal = obj.position.clone().normalize();
      var axis = obj.position.clone().set(0, 0, 1);
      obj.quaternion.setFromUnitVectors(axis, normal);
    }

    function presencePointSize() {
      var band = rhythmClusterBand || clusterBandForAltitude(globe && globe.pointOfView ? (globe.pointOfView() || {}).altitude : FOCUS_ALTITUDE);
      return rhythmBandSize(1, 1, band, 1) * rhythmPixelRatio();
    }

    function ensurePresenceMaterials() {
      if (presenceMaterials) return presenceMaterials;
      var ctors = ensurePointCtors();
      var sample = findMapTexture();
      if (!ctors || !sample || !sample.constructor) return null;
      var otherCore = OTHER_PRESENCE_DOTS === "amber" ? "rgba(255,236,196,1)" : "rgba(220,255,232,1)";
      var otherBody = OTHER_PRESENCE_DOTS === "amber" ? "rgba(242,180,90,1)" : "rgba(34,245,126,1)";
      presenceMaterials = {
        self: makeSelfPointsMaterial(ctors, makeRhythmTexture(sample, "rgba(255,214,214,1)", "rgba(239,68,68,1)"), RHYTHM_ACTIVE_OPACITY),
        other: makeRhythmPointsMaterial(ctors, makeRhythmTexture(sample, otherCore, otherBody), RHYTHM_ACTIVE_OPACITY)
      };
      return presenceMaterials;
    }

    function ensurePresencePoints() {
      if (presenceSelfPoints && presenceOtherPoints) return true;
      var ctors = ensurePointCtors();
      var materials = ensurePresenceMaterials();
      if (!ctors || !materials || !globe || typeof globe.scene !== "function") return false;
      if (!presenceOtherPoints) {
        presenceOtherPoints = new ctors.Points(new ctors.BufferGeometry(), materials.other);
        presenceOtherPoints.raycast = function () {};
        presenceOtherPoints.frustumCulled = false;
        presenceOtherPoints.renderOrder = 3;
        presenceOtherPoints.visible = false;
        presenceOtherPoints.userData = { capacity: 0, count: 0, presence: "other" };
        globe.scene().add(presenceOtherPoints);
      }
      if (!presenceSelfPoints) {
        presenceSelfPoints = new ctors.Points(new ctors.BufferGeometry(), materials.self);
        presenceSelfPoints.raycast = function () {};
        presenceSelfPoints.frustumCulled = false;
        presenceSelfPoints.renderOrder = PRESENCE_SELF_RENDER_ORDER;
        presenceSelfPoints.visible = false;
        presenceSelfPoints.userData = { capacity: 0, count: 0, presence: "self" };
        globe.scene().add(presenceSelfPoints);
        // Follow the camera in the same frame the globe is drawn.
        var scene = globe.scene();
        var previousAfterRender = scene.onAfterRender;
        scene.onAfterRender = function () {
          if (previousAfterRender) previousAfterRender.apply(this, arguments);
          placeSelfDot();
          placeMapUsers();
        };
      }
      return true;
    }

    // The self dot is a CSS-animated overlay, so it can breathe while the WebGL renderer is idle.
    function placeSelfDot() {
      var el = ui.selfDot;
      if (!el) return;
      var screen = null;
      if (!destroyed && globe && selfDotLocation &&
          rhythmPointFacesCamera(selfDotLocation.lat, selfDotLocation.lng, INTERNET_ALTITUDE)) {
        screen = globe.getScreenCoords(selfDotLocation.lat, selfDotLocation.lng, INTERNET_ALTITUDE);
      }
      if (!screen) {
        if (!el.hidden) el.hidden = true;
        return;
      }
      el.style.transform = "translate3d(" + screen.x.toFixed(1) + "px," + screen.y.toFixed(1) + "px,0)";
      if (el.hidden) el.hidden = false;
    }

    function selfPresencePointSize() {
      return MY_LOCATION_DOT_CSS_PX * rhythmPixelRatio();
    }

    function fillPresencePoints(points, dots, size) {
      var ctors = ensurePointCtors();
      if (!ctors || !points) return;
      var count = dots.length;
      var capacity = Math.max(count, points.userData.capacity || 0, 1);
      var geometry = points.geometry;
      var positions = geometry.getAttribute("position");
      var sizes = geometry.getAttribute("pointSize");
      if (!positions || !sizes || positions.count < capacity) {
        var nextPositions = new Float32Array(capacity * 3);
        var nextSizes = new Float32Array(capacity);
        if (geometry && geometry.dispose) geometry.dispose();
        geometry = new ctors.BufferGeometry();
        geometry.setAttribute("position", new ctors.Attribute(nextPositions, 3));
        geometry.setAttribute("pointSize", new ctors.Attribute(nextSizes, 1));
        points.geometry = geometry;
        points.userData.capacity = capacity;
        positions = geometry.getAttribute("position");
        sizes = geometry.getAttribute("pointSize");
      }
      for (var i = 0; i < count; i++) {
        var pos = globe.getCoords(dots[i].lat, dots[i].lng, INTERNET_ALTITUDE);
        positions.setXYZ(i, pos.x, pos.y, pos.z);
        sizes.setX(i, size);
      }
      positions.needsUpdate = true;
      sizes.needsUpdate = true;
      if (geometry.setDrawRange) geometry.setDrawRange(0, count);
      points.userData.count = count;
      points.visible = count > 0;
    }

    function renderPresenceDots() {
      if (destroyed || !sceneRevealed || !globe || typeof globe.getCoords !== "function") return;
      try {
        if (!ensurePresencePoints()) return;
        var selfDots = [];
        var otherDots = [];
        for (var i = 0; i < presenceDots.length; i++) {
          var dot = presenceDots[i];
          if (!dot || typeof dot.lat !== "number" || typeof dot.lng !== "number") continue;
          if (dot.hasSelf) selfDots.push(dot);
          else otherDots.push(dot);
        }
        presenceScaleApplied = presencePointSize();
        fillPresencePoints(presenceOtherPoints, otherDots, presenceScaleApplied);
        fillPresencePoints(presenceSelfPoints, selfDots, selfPresencePointSize());
        presenceSelfPoints.visible = false;
        selfDotLocation = selfDots.length ? { lat: selfDots[0].lat, lng: selfDots[0].lng } : null;
        placeSelfDot();
        placeMapUsers();
      } catch (e) {}
    }

    function setMapUsers(users) {
      mapUsers = Array.isArray(users) ? users.slice() : [];
      ui.users.innerHTML = "";
      mapUserLabels = mapUsers.map(function (user) {
        var el = document.createElement("div");
        el.className = user.self ? "ilc-globe-user is-self" : "ilc-globe-user";
        el.hidden = true;
        var dot = document.createElement("span");
        dot.className = "ilc-globe-user-dot";
        el.appendChild(dot);
        ui.users.appendChild(el);
        return { user: user, el: el, shown: false, x: 0, y: 0 };
      });
      if (selectedMapUser && !mapUsers.some(function (user) { return user.handle === selectedMapUser; })) {
        closeMapUser();
      }
      placeMapUsers();
    }

    function placeMapUsers() {
      if (destroyed || !globe || !sceneRevealed || !mapUserLabels.length) return;
      var width = globe.width();
      var height = globe.height();
      var placed = [];
      var shown = 0;
      var hasSelf = mapUserLabels.length && mapUserLabels[0].user.self;
      if (!hasSelf && selfDotLocation) {
        var selfScreen = globe.getScreenCoords(selfDotLocation.lat, selfDotLocation.lng, INTERNET_ALTITUDE);
        if (selfScreen) placed.push({ x: selfScreen.x, y: selfScreen.y });
      }
      for (var i = 0; i < mapUserLabels.length; i++) {
        var label = mapUserLabels[i];
        var at = label.user.self ? selfDotLocation : label.user;
        var screen = null;
        if (at && shown < MAP_USER_LIMIT && rhythmPointFacesCamera(at.lat, at.lng, INTERNET_ALTITUDE)) {
          screen = globe.getScreenCoords(at.lat, at.lng, INTERNET_ALTITUDE);
        }
        if (!screen || screen.x < 0 || screen.y < 0 || screen.x > width || screen.y > height) {
          label.shown = false;
          if (!label.el.hidden) label.el.hidden = true;
          continue;
        }
        shown++;
        if (label.el.hidden) label.el.hidden = false;
        // Members in the same country share a spot, so fan their dots out around it.
        var x = screen.x;
        var y = screen.y;
        for (var k = 1; k <= 40 && mapUserSpotTaken(placed, x, y); k++) {
          var angle = k * 2.4;
          var radius = MAP_USER_SPACING * Math.sqrt(k);
          x = screen.x + Math.cos(angle) * radius;
          y = screen.y + Math.sin(angle) * radius;
        }
        label.x = x;
        label.y = y;
        label.shown = true;
        placed.push(label);
        label.el.style.transform = "translate3d(" + x.toFixed(1) + "px," + y.toFixed(1) + "px,0)";
      }
    }

    function mapUserSpotTaken(placed, x, y) {
      for (var i = 0; i < placed.length; i++) {
        var dx = placed[i].x - x;
        var dy = placed[i].y - y;
        if (dx * dx + dy * dy < MAP_USER_SPACING * MAP_USER_SPACING * 0.8) return true;
      }
      return false;
    }

    function mapUserAt(clientX, clientY) {
      var rect = ui.users.getBoundingClientRect();
      var x = clientX - rect.left;
      var y = clientY - rect.top;
      var best = null;
      var bestDist = MAP_USER_HIT_PX;
      for (var i = 0; i < mapUserLabels.length; i++) {
        var label = mapUserLabels[i];
        if (!label.shown) continue;
        var dist = Math.sqrt((x - label.x) * (x - label.x) + (y - label.y) * (y - label.y));
        if (dist <= bestDist) {
          best = label;
          bestDist = dist;
        }
      }
      return best ? { label: best, rect: rect } : null;
    }

    function openMapUser(found) {
      var label = found.label;
      clearPendingGlobeTap();
      dismissCityLabel();
      tapSelectedRhythmNode = false;
      selectedMapUser = label.user.handle;
      onSelectMapUser({
        handle: label.user.handle,
        x: found.rect.left + label.x,
        top: found.rect.top + label.y - 6,
        bottom: found.rect.top + label.y + 6
      });
    }

    function closeMapUser() {
      if (!selectedMapUser) return;
      selectedMapUser = "";
      onSelectMapUser(null);
    }

    function setPresenceDots(dots) {
      var nextDots = Array.isArray(dots) ? dots.slice() : [];
      if (sceneRevealed && presenceSelfPoints && JSON.stringify(nextDots) === JSON.stringify(presenceDots)) return;
      presenceDots = nextDots;
      if (!sceneRevealed && !hasUserInteracted) {
        for (var s = 0; s < presenceDots.length; s++) {
          if (presenceDots[s] && presenceDots[s].hasSelf && typeof presenceDots[s].lat === "number" && typeof presenceDots[s].lng === "number") {
            startCountry = { code: startCountry ? startCountry.code : "", lat: presenceDots[s].lat, lng: presenceDots[s].lng };
            applyStartCountryCamera();
            break;
          }
        }
      }
      renderPresenceDots();
      if (!sceneRevealed) return;
      if (!rhythmLayerReady) renderInternetNodes();
      ensureNightLayer();
      wakeRenderer(1400);
    }

    function rhythmTier(hour) {
      if (hour >= 9 && hour < 23) return "active";
      if ((hour >= 7 && hour < 9) || hour === 23 || hour === 0) return "transition";
      return "quiet";
    }

    function localClock(tz, date) {
      var minuteKey = date.getUTCFullYear() + "-" + date.getUTCMonth() + "-" + date.getUTCDate() + "-" + date.getUTCHours() + "-" + date.getUTCMinutes();
      if (minuteKey !== rhythmMinute) {
        rhythmMinute = minuteKey;
        rhythmCache = {};
      }
      if (rhythmCache[tz]) return rhythmCache[tz];
      var parts = new Intl.DateTimeFormat("en-GB", {
        timeZone: tz,
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23"
      }).formatToParts(date);
      var hour = 0;
      var minute = "00";
      for (var i = 0; i < parts.length; i++) {
        if (parts[i].type === "hour") hour = Number(parts[i].value);
        if (parts[i].type === "minute") minute = parts[i].value;
      }
      var clock = {
        hour: hour,
        hhmm: String(hour).padStart(2, "0") + ":" + minute,
        tier: rhythmTier(hour)
      };
      rhythmCache[tz] = clock;
      return clock;
    }

    function rhythmColor(tier) {
      if (tier === "active") return RHYTHM_ACTIVE;
      if (tier === "transition") return RHYTHM_TRANSITION;
      return RHYTHM_QUIET;
    }

    function rhythmTierScale(tier) {
      if (tier === "active") return RHYTHM_ACTIVE_SCALE;
      if (tier === "transition") return RHYTHM_TRANSITION_SCALE;
      return RHYTHM_QUIET_SCALE;
    }

    function worldUnitsPerPixel() {
      if (!globe || typeof globe.camera !== "function") return 0.28;
      var camera = globe.camera();
      var renderer = globe.renderer && globe.renderer();
      var canvas = renderer && renderer.domElement;
      var height = (canvas && (canvas.clientHeight || canvas.height)) || container.clientHeight || 480;
      var globeRadius = globe && typeof globe.getGlobeRadius === "function" ? globe.getGlobeRadius() : 100;
      var dist = globeRadius * RHYTHM_ZOOM_REF;
      var fov = ((camera && camera.fov) || 50) * Math.PI / 180;
      return (2 * Math.tan(fov / 2) * dist) / Math.max(1, height);
    }

    function radiusForPixels(px) {
      return Math.max(0.02, (px * worldUnitsPerPixel()) / 2);
    }

    function rhythmPixelSize(weight, count) {
      var w = Math.max(1, Math.min(3, Number(weight) || 1));
      var px = RHYTHM_PIXEL_MIN + (w - 1) * ((RHYTHM_PIXEL_MAX - RHYTHM_PIXEL_MIN) / 2);
      var n = Math.max(1, Number(count) || 1);
      if (n > 1) px = Math.min(RHYTHM_CLUSTER_PIXEL_MAX, px + Math.min(2.4, Math.log(n) / Math.LN2 * 0.55));
      return px;
    }

    function rhythmRadius(weight, count) {
      return radiusForPixels(rhythmPixelSize(weight, count));
    }

    function sunSubsolar(date) {
      var rad = Math.PI / 180;
      var start = Date.UTC(date.getUTCFullYear(), 0, 0);
      var day = (date.getTime() - start) / 86400000;
      var decl = -23.44 * Math.cos((360 / 365) * (day + 10) * rad);
      var utc = date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600;
      var lng = (12 - utc) * 15;
      if (lng > 180) lng -= 360;
      if (lng < -180) lng += 360;
      return { lat: decl, lng: lng };
    }

    function oceanSample(data, index) {
      var r = data[index];
      var g = data[index + 1];
      var b = data[index + 2];
      return b >= r + 6 && b >= g && r < 110 && g < 140 && b < 200;
    }

    function smoothOceanTexture(material) {
      if (!material || !material.map || !material.map.image || material.map.userData && material.map.userData.ilcOceanSmoothed) return;
      var image = material.map.image;
      var width = image.width || image.videoWidth || 0;
      var height = image.height || image.videoHeight || 0;
      if (!width || !height) return;
      var canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      var ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(image, 0, 0, width, height);
      var src = ctx.getImageData(0, 0, width, height);
      var data = src.data;
      var rSum = 0;
      var gSum = 0;
      var bSum = 0;
      var count = 0;
      var i;
      for (i = 0; i < data.length; i += 4) {
        if (!oceanSample(data, i)) continue;
        rSum += data[i];
        gSum += data[i + 1];
        bSum += data[i + 2];
        count++;
      }
      if (count < 32) return;
      var meanR = rSum / count;
      var meanG = gSum / count;
      var meanB = bSum / count;
      for (i = 0; i < data.length; i += 4) {
        if (!oceanSample(data, i)) continue;
        data[i] = Math.min(255, Math.round(data[i] * 0.1 + meanR * 0.9 + 6));
        data[i + 1] = Math.min(255, Math.round(data[i + 1] * 0.1 + meanG * 0.9 + 16));
        data[i + 2] = Math.min(255, Math.round(data[i + 2] * 0.1 + meanB * 0.9 + 36));
      }
      ctx.putImageData(src, 0, 0);
      var texture = new material.map.constructor(canvas);
      texture.colorSpace = material.map.colorSpace;
      texture.flipY = material.map.flipY;
      texture.anisotropy = material.map.anisotropy || 1;
      texture.userData = { ilcOceanSmoothed: true };
      texture.needsUpdate = true;
      material.map = texture;
      material.needsUpdate = true;
    }

    function ensureNightLayer() {
      if (!globe || typeof globe.scene !== "function") return;
      var earth = null;
      globe.scene().traverse(function (obj) {
        if (earth || !obj || !obj.isMesh || !obj.geometry || obj.geometry.type !== "SphereGeometry") return;
        var sphereRadius = obj.geometry.parameters && obj.geometry.parameters.radius;
        if (sphereRadius && sphereRadius > 90 && sphereRadius < 120 && obj.material && obj.material.map) earth = obj;
      });
      if (!earth || !earth.material) return;
      var material = earth.material;
      smoothOceanTexture(material);
      if (globe.renderer && globe.renderer() && globe.renderer().capabilities && material.map) {
        var anisotropy = globe.renderer().capabilities.getMaxAnisotropy();
        if (material.map.anisotropy !== anisotropy) {
          material.map.anisotropy = anisotropy;
          material.map.needsUpdate = true;
        }
      }
      if (nightMesh) return;
      var sunValue = new earth.position.constructor(1, 0, 0);
      nightUniforms = {
        sunDirection: { value: sunValue },
        nightOpacity: { value: 1 },
        lightsMap: { value: null },
        lightsEnabled: { value: nightLightsOn ? 1 : 0 },
        hasLightsTex: { value: 0 },
        lightsIntensity: { value: LIGHTS_INTENSITY }
      };
      var lightsUniforms = nightUniforms;
      material.onBeforeCompile = function (shader) {
        shader.uniforms.uSunDirection = nightUniforms.sunDirection;
        shader.uniforms.uNightOpacity = nightUniforms.nightOpacity;
        shader.uniforms.uLightsMap = lightsUniforms.lightsMap;
        shader.uniforms.uLightsEnabled = lightsUniforms.lightsEnabled;
        shader.uniforms.uHasLightsTex = lightsUniforms.hasLightsTex;
        shader.uniforms.uLightsIntensity = lightsUniforms.lightsIntensity;
        shader.vertexShader = shader.vertexShader
          .replace("#include <common>", "#include <common>\nvarying highp vec3 vNightWorldNormal;\nvarying highp vec3 vNightWorldPos;")
          .replace("#include <begin_vertex>", "#include <begin_vertex>\nvNightWorldPos = (modelMatrix * vec4(position, 1.0)).xyz;\nvNightWorldNormal = normalize(vNightWorldPos);");
        shader.fragmentShader = shader.fragmentShader
          .replace("#include <common>", "#include <common>\nvarying highp vec3 vNightWorldNormal;\nvarying highp vec3 vNightWorldPos;\nuniform vec3 uSunDirection;\nuniform float uNightOpacity;\nuniform sampler2D uLightsMap;\nuniform float uLightsEnabled;\nuniform float uHasLightsTex;\nuniform float uLightsIntensity;")
          .replace("#include <dithering_fragment>", [
            "float nightNdotL = dot(normalize(vNightWorldNormal), normalize(uSunDirection));",
            "float nightAmt = 1.0 - smoothstep(-0.16, 0.2, nightNdotL);",
            "vec3 lit = gl_FragColor.rgb;",
            "vec3 mapLin = diffuseColor.rgb;",
            "vec3 mapS = mix(mapLin * 12.92, 1.055 * pow(max(mapLin, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), mapLin));",
            "float lum = dot(mapS, vec3(0.2126, 0.7152, 0.0722));",
            "float blueBias = mapS.b - max(mapS.r, mapS.g);",
            "float ocean = smoothstep(0.02, 0.09, blueBias) * (1.0 - smoothstep(0.72, 0.88, lum));",
            "vec3 navy = mix(vec3(0.012, 0.031, 0.071), vec3(0.031, 0.071, 0.141), clamp(lum * 1.4, 0.0, 1.0));",
            "vec3 land = lit;",
            "vec3 graded = mix(land, navy, ocean);",
            "graded *= mix(1.0, 0.88, nightAmt * uNightOpacity);",
            "vec3 viewDir = normalize(cameraPosition - vNightWorldPos);",
            "float fresnel = pow(1.0 - max(dot(normalize(vNightWorldNormal), viewDir), 0.0), 3.6);",
            "float dayRim = mix(0.46, 1.0, smoothstep(-0.08, 0.38, nightNdotL));",
            "graded += vec3(0.20, 0.46, 0.60) * fresnel * 0.22 * dayRim;",
            "#ifdef USE_MAP",
            "if (uLightsEnabled > 0.5 && uHasLightsTex > 0.5) {",
            "  float nightMask = 1.0 - smoothstep(" + NIGHT_LIGHTS_TERMINATOR.map(glslFloat).join(", ") + ", nightNdotL);",
            // Work in sRGB like the source image, then return to the space of `graded`.
            "  vec3 lightsLin = max(texture2D(uLightsMap, vMapUv).rgb, vec3(0.0));",
            "  vec3 rawLights = mix(lightsLin * 12.92, 1.055 * pow(lightsLin, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), lightsLin));",
            "  float lightsLum = max(rawLights.r, max(rawLights.g, rawLights.b));",
            "  float cleaned = smoothstep(" + glslList([LIGHTS_NOISE_LOW, LIGHTS_NOISE_HIGH]) + ", lightsLum);",
            "  float core = pow(max(lightsLum, 0.0), " + glslFloat(LIGHTS_GAMMA) + ") * cleaned;",
            "  vec3 lightsLow = vec3(" + glslList(LIGHTS_COLOR_LOW) + ");",
            "  vec3 rampColor = mix(lightsLow, vec3(" + glslList(LIGHTS_COLOR_HIGH) + "), smoothstep(" + glslList(LIGHTS_RAMP) + ", lightsLum));",
            "  vec3 directLights = rampColor * core * uLightsIntensity;",
            "  vec3 haloLin = max(texture2D(uLightsMap, vMapUv, " + glslFloat(LIGHTS_HALO_BIAS) + ").rgb, vec3(0.0));",
            "  vec3 rawHalo = mix(haloLin * 12.92, 1.055 * pow(haloLin, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), haloLin));",
            "  float haloLum = max(rawHalo.r, max(rawHalo.g, rawHalo.b));",
            "  float haloMask = smoothstep(" + glslList(LIGHTS_HALO_NOISE) + ", haloLum);",
            "  vec3 halo = lightsLow * pow(max(haloLum, 0.0), " + glslFloat(LIGHTS_HALO_GAMMA) + ") * haloMask * " + glslFloat(LIGHTS_HALO_STRENGTH) + ";",
            "  vec3 combined = min(directLights + halo, vec3(" + glslFloat(LIGHTS_MAX_ADD) + ")) * nightMask;",
            "  combined = mix(combined / 12.92, pow((combined + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), combined));",
            "  graded = clamp(graded + linearToOutputTexel(vec4(combined, 1.0)).rgb, 0.0, 1.0);",
            "}",
            "#endif",
            "float dither = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);",
            "graded += (dither - 0.5) * (1.5 / 255.0);",
            "gl_FragColor.rgb = graded;",
            "#include <dithering_fragment>"
          ].join("\n"));
      };
      material.customProgramCacheKey = function () { return "ilc-radio-ocean-land-night-lights-2"; };
      material.needsUpdate = true;
      earth.renderOrder = 0;
      nightMesh = earth;
      updateNightLayer(new Date());
      syncNightLights();
    }

    // The host draws the layer menu; this reports what it should show.
    function updateNightLightsButton() {
      if (!onLayersChange) return;
      var failed = nightLightsState === "failed";
      var on = nightLightsOn && !failed;
      var key = layerMode + on + failed;
      if (key === layersKey) return;
      layersKey = key;
      onLayersChange({ mode: layerMode, lightsOn: on, lightsFailed: failed });
    }

    // Outside listeners exist only while the credits popup is open.
    function setCreditsOpen(open) {
      ui.creditDetail.hidden = !open;
      ui.creditBtn.setAttribute("aria-expanded", open ? "true" : "false");
      if (open) {
        document.addEventListener("pointerdown", onCreditsOutside, true);
        document.addEventListener("keydown", onCreditsOutside);
      } else {
        document.removeEventListener("pointerdown", onCreditsOutside, true);
        document.removeEventListener("keydown", onCreditsOutside);
      }
    }

    function onCreditsClick(event) {
      event.stopPropagation();
      if (ui.creditBtn.contains(event.target)) setCreditsOpen(ui.creditDetail.hidden);
    }

    // Only closes the popup; the event still reaches whatever was pressed.
    function onCreditsOutside(event) {
      if (event.type === "keydown") {
        if (event.key !== "Escape") return;
        if (ui.creditDetail.contains(document.activeElement)) ui.creditBtn.focus();
      } else if (ui.credit.contains(event.target)) return;
      setCreditsOpen(false);
    }

    function stopCreditsEvent(event) {
      event.stopPropagation();
    }

    var CREDITS_EVENTS = ["pointerdown", "pointermove", "pointerup", "mousedown", "touchstart", "touchmove", "touchend", "dblclick", "wheel"];

    function failNightLights() {
      nightLightsState = "failed";
      nightLightsImage = null;
      disposeNightLightsTexture();
      updateNightLightsButton();
    }

    function loadNightLights() {
      nightLightsState = "loading";
      var img = new Image();
      nightLightsImage = img;
      img.onload = function () {
        img.onload = img.onerror = null;
        if (destroyed) return;
        nightLightsState = "ready";
        syncNightLights();
      };
      img.onerror = function () {
        img.onload = img.onerror = null;
        if (!destroyed) failNightLights();
      };
      img.src = NIGHT_LIGHTS_TEXTURE;
    }

    function createNightLightsTexture(sample) {
      var texture = new sample.constructor(nightLightsImage);
      ["colorSpace", "flipY", "wrapS", "wrapT", "minFilter", "magFilter", "generateMipmaps", "anisotropy"].forEach(function (key) {
        if (sample[key] !== undefined) texture[key] = sample[key];
      });
      texture.needsUpdate = true;
      return texture;
    }

    function disposeNightLightsTexture() {
      if (nightUniforms) {
        nightUniforms.hasLightsTex.value = 0;
        nightUniforms.lightsMap.value = null;
      }
      if (nightLightsTexture) {
        nightLightsTexture.dispose();
        nightLightsTexture = null;
      }
    }

    function syncNightLights() {
      updateNightLightsButton();
      if (destroyed || contextLost || !nightUniforms || !nightMesh) return;
      nightUniforms.lightsEnabled.value = nightLightsOn ? 1 : 0;
      if (nightLightsOn) {
        if (nightLightsState === "idle") loadNightLights();
        else if (nightLightsState === "ready" && !nightLightsTexture) {
          try {
            nightLightsTexture = createNightLightsTexture(nightMesh.material.map);
          } catch (err) {
            failNightLights();
            return;
          }
          nightUniforms.lightsMap.value = nightLightsTexture;
          nightUniforms.hasLightsTex.value = 1;
        }
      }
      // The renderer idles when the globe is still; this draws the change right away.
      wakeRenderer(300);
    }

    function setNightLights(enabled) {
      if (nightLightsState === "failed") return;
      nightLightsOn = !!enabled;
      writeNightLightsPref(nightLightsOn);
      syncNightLights();
    }

    function updateNightLayer(date) {
      if (!nightUniforms || !globe || typeof globe.getCoords !== "function") return;
      var sun = sunSubsolar(date);
      var pos = globe.getCoords(sun.lat, sun.lng, 0);
      var dir = nightUniforms.sunDirection.value;
      dir.set(pos.x, pos.y, pos.z);
      if (dir.normalize) dir.normalize();
    }

    function makeRhythmTexture(sample, core, body) {
      var canvas = document.createElement("canvas");
      canvas.width = 64;
      canvas.height = 64;
      var ctx = canvas.getContext("2d");
      if (!ctx) return null;
      ctx.clearRect(0, 0, 64, 64);
      var gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 30);
      gradient.addColorStop(0, core);
      gradient.addColorStop(0.28, core);
      gradient.addColorStop(0.42, body);
      gradient.addColorStop(0.86, body);
      gradient.addColorStop(0.97, body.replace(/[\d.]+\)$/, "0)"));
      gradient.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(32, 32, 30, 0, Math.PI * 2);
      ctx.fill();
      var texture = new sample.constructor(canvas);
      texture.generateMipmaps = false;
      texture.minFilter = 1006;
      texture.magFilter = 1006;
      texture.needsUpdate = true;
      if (texture.colorSpace !== undefined && sample.colorSpace) texture.colorSpace = sample.colorSpace;
      return texture;
    }

    function makeRhythmMaterial(ctors, texture, opacity) {
      var material = makePinMaterial(ctors, "#ffffff", opacity, false);
      if (texture) material.map = texture;
      material.transparent = true;
      material.opacity = opacity;
      material.depthTest = true;
      material.depthWrite = false;
      material.side = 2;
      material.blending = BLEND_ADDITIVE;
      material.needsUpdate = true;
      return material;
    }

    function ensurePointCtors() {
      if (rhythmPointCtors) return rhythmPointCtors;
      if (!globe || typeof globe.scene !== "function") return null;
      var found = null;
      function scan() {
        globe.scene().traverse(function (obj) {
          if (!found && obj && obj.isPoints && obj.material && obj.material.constructor) found = obj;
        });
      }
      scan();
      if (!found && typeof globe.particlesData === "function") {
        try {
          if (!rhythmParticleProbe) {
            globe.particlesData([[{ lat: 0, lng: 0, altitude: 0.01 }]]);
            rhythmParticleProbe = true;
          }
          scan();
          if (found) globe.particlesData([]);
        } catch (err) {
          found = null;
        }
      }
      if (!found) return null;
      var base = presenceThree();
      if (!base) return null;
      rhythmPointCtors = {
        Points: found.constructor,
        PointsMaterial: found.material.constructor,
        BufferGeometry: base.BufferGeometry,
        Attribute: base.Attribute
      };
      return rhythmPointCtors;
    }

    function makeRhythmPointsMaterial(ctors, texture, opacity) {
      var material = new ctors.PointsMaterial();
      if (texture) material.map = texture;
      material.transparent = true;
      material.opacity = opacity;
      material.depthTest = true;
      material.depthWrite = false;
      material.sizeAttenuation = false;
      material.size = RHYTHM_PIXEL_MIN;
      material.blending = BLEND_ADDITIVE;
      material.color.set("#ffffff");
      material.onBeforeCompile = function (shader) {
        shader.vertexShader = "attribute float pointSize;\n" + shader.vertexShader.replace("gl_PointSize = size;", "gl_PointSize = pointSize;");
      };
      material.customProgramCacheKey = function () { return "ilc-rhythm-point-size"; };
      material.needsUpdate = true;
      return material;
    }

    function makeSelfPointsMaterial(ctors, texture, opacity) {
      var material = makeRhythmPointsMaterial(ctors, texture, opacity);
      material.blending = BLEND_NORMAL;
      material.sizeAttenuation = false;
      material.customProgramCacheKey = function () { return "ilc-self-point-size"; };
      material.needsUpdate = true;
      return material;
    }

    function ensureRhythmMaterials(ctors) {
      if (rhythmMaterials) return rhythmMaterials;
      var sample = findMapTexture();
      if (!sample || !sample.constructor) return null;
      rhythmMaterials = {
        active: makeRhythmPointsMaterial(ctors, makeRhythmTexture(sample, "rgba(220,255,232,1)", "rgba(34,245,126,1)"), RHYTHM_ACTIVE_OPACITY),
        transition: makeRhythmPointsMaterial(ctors, makeRhythmTexture(sample, "rgba(220,255,232,0.92)", "rgba(28,217,112,1)"), RHYTHM_TRANSITION_OPACITY),
        quiet: makeRhythmPointsMaterial(ctors, makeRhythmTexture(sample, "rgba(186,236,206,0.78)", "rgba(20,168,88,1)"), RHYTHM_QUIET_OPACITY)
      };
      return rhythmMaterials;
    }

    function clusterBandForAltitude(altitude) {
      var alt = typeof altitude === "number" ? altitude : FOCUS_ALTITUDE;
      if (rhythmClusterBand === "far") {
        if (alt >= 1.75) return "far";
        return alt < 1.06 ? "near" : "mid";
      }
      if (rhythmClusterBand === "mid") {
        if (alt > 1.85) return "far";
        if (alt < 1.06) return "near";
        return "mid";
      }
      if (rhythmClusterBand === "near") {
        if (alt < 1.14) return "near";
        return alt > 1.85 ? "far" : "mid";
      }
      if (alt >= 1.8) return "far";
      if (alt >= 1.1) return "mid";
      return "near";
    }

    function clusterRhythmNodes(nodes, band) {
      if (band === "near" || !nodes.length) {
        return nodes.map(function (node) {
          return { node: node, count: 1, weight: node.weight || 1 };
        });
      }
      var cell = band === "far" ? 6 : 2.4;
      var buckets = {};
      var order = [];
      for (var i = 0; i < nodes.length; i++) {
        var node = nodes[i];
        var key = Math.floor((node.lat + 90) / cell) + ":" + Math.floor((node.lng + 180) / cell);
        if (!buckets[key]) {
          buckets[key] = { node: node, count: 1, weight: node.weight || 1 };
          order.push(key);
        } else {
          var bucket = buckets[key];
          bucket.count += 1;
          var weight = node.weight || 1;
          if (weight > bucket.weight || (weight === bucket.weight && String(node.id) < String(bucket.node.id))) {
            bucket.node = node;
            bucket.weight = weight;
          }
        }
      }
      return order.map(function (key) { return buckets[key]; });
    }

    function rhythmCellKey(lat, lng) {
      var safeLat = Math.max(-90, Math.min(89.999, lat));
      var wrappedLng = (((lng + 180) % 360) + 360) % 360;
      return Math.floor((safeLat + 90) / 2) + ":" + Math.floor(wrappedLng / 2);
    }

    function indexRhythmNode(map, node) {
      var key = rhythmCellKey(node.lat, node.lng);
      if (!map[key]) map[key] = [];
      map[key].push(node);
      rhythmNodeById[node.id] = node;
      if (node.tz && rhythmTzList.indexOf(node.tz) < 0) rhythmTzList.push(node.tz);
    }

    function prepareRhythmData() {
      if (!microRhythmNodesCache.length) microRhythmNodesCache = microRhythmNodes();
      rhythmClusterSets = {
        city: {
          far: clusterRhythmNodes(internetNodes, "far"),
          mid: clusterRhythmNodes(internetNodes, "mid"),
          near: clusterRhythmNodes(internetNodes, "near")
        },
        micro: {
          far: clusterRhythmNodes(microRhythmNodesCache, "far"),
          mid: clusterRhythmNodes(microRhythmNodesCache, "mid"),
          near: clusterRhythmNodes(microRhythmNodesCache, "near")
        }
      };
      airportClusterSets = {
        far: clusterRhythmNodes(airportNodes, "far"),
        mid: clusterRhythmNodes(airportNodes, "mid"),
        near: clusterRhythmNodes(airportNodes, "near")
      };
      rebuildRhythmIndex();
    }

    function activeRhythmNodes() {
      if (layerMode === "off") return [];
      if (layerMode === "airports") return airportNodes;
      if (layerMode === "both") return internetNodes.concat(airportNodes);
      return internetNodes;
    }

    function rebuildRhythmIndex() {
      rhythmGrid = {};
      rhythmNodeById = {};
      rhythmTzList = [];
      var i;
      var active = activeRhythmNodes();
      for (i = 0; i < active.length; i++) indexRhythmNode(rhythmGrid, active[i]);
      if (layerMode === "cities" || layerMode === "both") {
        for (i = 0; i < microRhythmNodesCache.length; i++) indexRhythmNode(rhythmGrid, microRhythmNodesCache[i]);
      }
      var pools = [internetNodes, airportNodes, microRhythmNodesCache];
      for (var p = 0; p < pools.length; p++) {
        for (i = 0; i < pools[p].length; i++) {
          if (pools[p][i].tz && rhythmTzList.indexOf(pools[p][i].tz) < 0) rhythmTzList.push(pools[p][i].tz);
        }
      }
    }

    function warmRhythmClocks(date) {
      for (var i = 0; i < rhythmTzList.length; i++) localClock(rhythmTzList[i], date);
    }

    function rhythmPixelRatio() {
      var renderer = globe && globe.renderer && globe.renderer();
      var ratio = renderer && typeof renderer.getPixelRatio === "function" ? renderer.getPixelRatio() : 1;
      return ratio > 0 ? ratio : 1;
    }

    function fillRhythmPoints(ctors, points, items, altitude, band) {
      var count = items.length;
      var capacity = Math.max(count, points.userData.capacity || 0, 1);
      var geometry = points.geometry;
      var positions = geometry.getAttribute("position");
      var sizes = geometry.getAttribute("pointSize");
      if (!positions || !sizes || positions.count < capacity) {
        var nextPositions = new Float32Array(capacity * 3);
        var nextSizes = new Float32Array(capacity);
        if (geometry && geometry.dispose) geometry.dispose();
        geometry = new ctors.BufferGeometry();
        geometry.setAttribute("position", new ctors.Attribute(nextPositions, 3));
        geometry.setAttribute("pointSize", new ctors.Attribute(nextSizes, 1));
        points.geometry = geometry;
        points.userData.capacity = capacity;
        positions = geometry.getAttribute("position");
        sizes = geometry.getAttribute("pointSize");
      }
      var ratio = rhythmPixelRatio();
      for (var i = 0; i < count; i++) {
        var item = items[i];
        var pos = globe.getCoords(item.node.lat, item.node.lng, altitude);
        positions.setXYZ(i, pos.x, pos.y, pos.z);
        sizes.setX(i, rhythmBandSize(item.weight, item.count, band, item.tierScale) * ratio);
      }
      positions.needsUpdate = true;
      sizes.needsUpdate = true;
      if (geometry.setDrawRange) geometry.setDrawRange(0, count);
      points.userData.count = count;
    }

    function microRhythmNodes() {
      var list = [];
      var catalog = catalogList();
      for (var i = 0; i < catalog.length; i++) {
        var item = catalog[i];
        if (!item || !item.micro) continue;
        list.push({
          id: "micro-" + item.isoA2,
          isoA2: item.isoA2,
          nameKo: item.nameKo,
          nameEn: item.nameEn,
          countryKo: item.nameKo,
          countryEn: item.nameEn,
          lat: item.lat,
          lng: item.lng,
          tz: item.tz || MICRO_TZ[item.isoA2] || "UTC",
          weight: 1,
          micro: true
        });
      }
      return list;
    }

    function ensureRhythmLayerMeshes(ctors) {
      var bands = ["far", "mid", "near"];
      var tiers = ["active", "transition", "quiet"];
      if (internetMeshes.length) {
        if (!airportMeshes.length) {
          for (var ab0 = 0; ab0 < bands.length; ab0++) {
            for (var at0 = 0; at0 < tiers.length; at0++) {
              var airportPoints0 = new ctors.Points(new ctors.BufferGeometry(), rhythmMaterials[tiers[at0]]);
              airportPoints0.raycast = function () {};
              airportPoints0.frustumCulled = false;
              airportPoints0.renderOrder = 3;
              airportPoints0.visible = false;
              airportPoints0.userData = { tier: tiers[at0], micro: false, band: bands[ab0], capacity: 0, count: 0, airports: true };
              globe.scene().add(airportPoints0);
              airportMeshes.push(airportPoints0);
            }
          }
        }
        return;
      }
      for (var b = 0; b < bands.length; b++) {
        for (var i = 0; i < tiers.length; i++) {
          var cityPoints = new ctors.Points(new ctors.BufferGeometry(), rhythmMaterials[tiers[i]]);
          cityPoints.raycast = function () {};
          cityPoints.frustumCulled = false;
          cityPoints.renderOrder = 3;
          cityPoints.visible = false;
          cityPoints.userData = { tier: tiers[i], micro: false, band: bands[b], capacity: 0, count: 0 };
          globe.scene().add(cityPoints);
          internetMeshes.push(cityPoints);
          var microPoints = new ctors.Points(new ctors.BufferGeometry(), rhythmMaterials[tiers[i]]);
          microPoints.raycast = function () {};
          microPoints.frustumCulled = false;
          microPoints.renderOrder = 4;
          microPoints.userData = { tier: tiers[i], micro: true, band: bands[b], capacity: 0, count: 0 };
          microPoints.visible = false;
          globe.scene().add(microPoints);
          internetMeshes.push(microPoints);
        }
      }
      if (airportMeshes.length) return;
      for (var ab = 0; ab < bands.length; ab++) {
        for (var at = 0; at < tiers.length; at++) {
          var airportPoints = new ctors.Points(new ctors.BufferGeometry(), rhythmMaterials[tiers[at]]);
          airportPoints.raycast = function () {};
          airportPoints.frustumCulled = false;
          airportPoints.renderOrder = 3;
          airportPoints.visible = false;
          airportPoints.userData = { tier: tiers[at], micro: false, band: bands[ab], capacity: 0, count: 0, airports: true };
          globe.scene().add(airportPoints);
          airportMeshes.push(airportPoints);
        }
      }
    }

    // Dot size in CSS px. Single dots grow as the camera gets closer.
    function rhythmBandSize(weight, count, band, tierScale) {
      if (band !== "near" && band !== "mid") return Math.max(1.2, rhythmPixelSize(weight, count) * (tierScale || 1));
      var w = Math.max(1, Math.min(3, Number(weight) || 1));
      var n = Math.max(1, Number(count) || 1);
      if (band === "near") return 3 + (w - 1) * 0.5;
      var px = 2.4 + (w - 1) * 0.4;
      if (n > 1) px = Math.min(RHYTHM_CLUSTER_PIXEL_MAX, px + Math.min(2, Math.log(n) / Math.LN2 * 0.5));
      return px;
    }

    function syncRhythmVisibility(pov) {
      if (!globe) return;
      var altitude = pov && typeof pov.altitude === "number" ? pov.altitude : null;
      if (altitude == null) {
        var current = globe.pointOfView();
        altitude = current && typeof current.altitude === "number" ? current.altitude : FOCUS_ALTITUDE;
      }
      rhythmClusterBand = clusterBandForAltitude(altitude);
      microRhythmVisible = altitude < MICROSTATE_VISIBLE_ALTITUDE;
      var citiesOn = layerMode === "cities" || layerMode === "both";
      var airportsOn = layerMode === "airports" || layerMode === "both";
      for (var i = 0; i < internetMeshes.length; i++) {
        var mesh = internetMeshes[i];
        var show = citiesOn && mesh.userData.band === rhythmClusterBand && mesh.userData.count > 0;
        if (mesh.userData.micro && (!microRhythmVisible || !citiesOn)) show = false;
        mesh.visible = show;
      }
      for (i = 0; i < airportMeshes.length; i++) {
        var airportMesh = airportMeshes[i];
        airportMesh.visible = airportsOn && airportMesh.userData.band === rhythmClusterBand && airportMesh.userData.count > 0;
      }
    }

    function renderInternetNodes() {
      if (!globe || typeof globe.scene !== "function") return;
      var ctors = ensurePointCtors();
      if (!ctors) return;
      if (!ensureRhythmMaterials(ctors)) return;
      if (!internetGroup) internetGroup = { meshes: [] };
      if (!microRhythmNodesCache.length) microRhythmNodesCache = microRhythmNodes();
      if (!rhythmClusterSets) prepareRhythmData();
      ensureRhythmLayerMeshes(ctors);
      applyRhythmColors(new Date());
      syncRhythmVisibility();
      renderPresenceDots();
      rhythmLayerReady = internetNodes.length > 0 && internetMeshes.length === 18 && (!airportNodes.length || airportMeshes.length === 9);
    }

    function bucketRhythmClusters(clusters, date) {
      var buckets = { active: [], transition: [], quiet: [] };
      for (var i = 0; i < clusters.length; i++) {
        var item = clusters[i];
        var tier = localClock(item.node.tz, date).tier;
        buckets[tier].push({
          node: item.node,
          count: item.count,
          weight: item.weight,
          tierScale: rhythmTierScale(tier)
        });
      }
      return buckets;
    }

    function applyRhythmColors(date) {
      if (!globe || !rhythmMaterials || !internetMeshes.length) return;
      if (!rhythmClusterSets) prepareRhythmData();
      warmRhythmClocks(date);
      var ctors = rhythmPointCtors || ensurePointCtors();
      if (!ctors) return;
      var bands = ["far", "mid", "near"];
      for (var b = 0; b < bands.length; b++) {
        var band = bands[b];
        var cityBuckets = bucketRhythmClusters(rhythmClusterSets.city[band] || [], date);
        var microBuckets = bucketRhythmClusters(rhythmClusterSets.micro[band] || [], date);
        for (var i = 0; i < internetMeshes.length; i++) {
          var mesh = internetMeshes[i];
          if (mesh.userData.band !== band) continue;
          var tier = mesh.userData.tier;
          var items = mesh.userData.micro ? microBuckets[tier] : cityBuckets[tier];
          mesh.material = rhythmMaterials[tier];
          fillRhythmPoints(ctors, mesh, items || [], mesh.userData.micro ? MICRO_ALTITUDE : INTERNET_ALTITUDE, band);
          mesh.userData.count = (items || []).length;
        }
      }
      if (!airportClusterSets) prepareRhythmData();
      for (b = 0; b < bands.length; b++) {
        var airportBand = bands[b];
        var airportBuckets = bucketRhythmClusters((airportClusterSets && airportClusterSets[airportBand]) || [], date);
        for (i = 0; i < airportMeshes.length; i++) {
          var airportMesh = airportMeshes[i];
          if (airportMesh.userData.band !== airportBand) continue;
          var airportTier = airportMesh.userData.tier;
          var airportItems = airportBuckets[airportTier] || [];
          airportMesh.material = rhythmMaterials[airportTier];
          fillRhythmPoints(ctors, airportMesh, airportItems, INTERNET_ALTITUDE, airportBand);
          airportMesh.userData.count = airportItems.length;
        }
      }
      syncRhythmVisibility();
    }

    function syncPresenceScale() {
      if (!globe || typeof globe.scene !== "function") return;
      if (presenceScaleApplied && presenceScaleApplied === presencePointSize()) return;
      renderPresenceDots();
    }

    function applyRhythmScale(altitude) {
      syncRhythmVisibility(typeof altitude === "number" ? { altitude: altitude } : null);
    }

    function syncMicroRhythmVisibility(pov) {
      syncRhythmVisibility(pov);
    }

    function visibleRhythmNodes() {
      var list = internetNodes.slice();
      if (microRhythmVisible) list = list.concat(microRhythmNodesCache);
      return list;
    }

    function hideCityLabel() {
      if (placeCardId) {
        placeCardId = "";
        onPlaceCard(null);
      }
      if (!ui.city) return;
      if (!cityLabelKey && ui.city.hidden) return;
      cityLabelKey = "";
      ui.city.hidden = true;
      ui.city.textContent = "";
    }

    function placeCityLabel(node) {
      if (!ui.city || !node || !globe || typeof globe.getScreenCoords !== "function") return false;
      var altitude = node.micro ? MICRO_ALTITUDE : INTERNET_ALTITUDE;
      if (!rhythmPointFacesCamera(node.lat, node.lng, altitude)) return false;
      var screen = globe.getScreenCoords(node.lat, node.lng, altitude);
      if (!screen) return false;
      var canvas = globe.renderer && globe.renderer() && globe.renderer().domElement;
      var rect = canvas && canvas.getBoundingClientRect ? canvas.getBoundingClientRect() : null;
      var width = rect ? rect.width : 0;
      var height = rect ? rect.height : 0;
      if (!width || !height) return false;
      if (screen.x < 0 || screen.y < 0 || screen.x > width || screen.y > height) return false;
      if (onPlaceCard) {
        // Report the anchor once; later refreshes of the same node keep the card still.
        if (placeCardId !== node.id) {
          placeCardId = node.id;
          onPlaceCard({ node: node, x: rect.left + screen.x, y: rect.top + screen.y });
        }
        return true;
      }
      ui.city.hidden = false;
      var labelWidth = ui.city.offsetWidth || 0;
      var half = labelWidth / 2;
      var pad = 8;
      var x = screen.x;
      if (x < half + pad) x = half + pad;
      if (x > width - half - pad) x = width - half - pad;
      // Keep tall labels below the top edge; 10px is the gap set in CSS.
      var y = Math.max(screen.y, (ui.city.offsetHeight || 0) + 10 + pad);
      ui.city.style.left = Math.round(x) + "px";
      ui.city.style.top = Math.round(y) + "px";
      return true;
    }

    function showCityLabel(node) {
      if (!ui.city) return;
      if (!node) {
        hideCityLabel();
        return;
      }
      var clock = localClock(node.tz, new Date());
      var text;
      if (node.airportType === "large" || node.airportType === "medium") {
        var code = node.iata || node.icao || "";
        var airportLabel = node.airportType === "large" ? "대형 공항" : "중형 공항";
        var airportPlace = [node.city, node.countryKo].filter(Boolean).join(", ");
        text = node.nameKo + (code ? " · " + code : "") + " · " + airportLabel + (airportPlace ? " · " + airportPlace : "");
      } else {
        text = node.nameKo + ", " + node.countryKo;
      }
      cityLabelKey = node.id + "|" + clock.hhmm;
      var timeLine = document.createElement("span");
      timeLine.className = "ilc-globe-city-time";
      timeLine.textContent = "현지 " + clock.hhmm;
      ui.city.textContent = text;
      ui.city.appendChild(timeLine);
      if (!placeCityLabel(node)) hideCityLabel();
    }

    function dismissCityLabel() {
      closeMapUser();
      if (!selectedCityId && (!ui.city || ui.city.hidden)) return;
      selectedCityId = "";
      hideCityLabel();
    }

    // The host's place card stays open while the camera moves; only a tap or an explicit close ends it.
    function dismissOnCameraMove() {
      if (onPlaceCard) closeMapUser();
      else dismissCityLabel();
    }

    function setLayerMode(next) {
      var mode = next === "airports" || next === "both" || next === "off" ? next : "cities";
      if (layerMode === mode) return;
      layerMode = mode;
      selectedCityId = "";
      cityLabelKey = "";
      if (!rhythmClusterSets || !airportClusterSets) prepareRhythmData();
      else rebuildRhythmIndex();
      updateNightLightsButton();
      syncRhythmVisibility();
      renderPresenceDots();
      refreshCityLabel();
      renderCard();
      state.onLayerMode(layerMode);
      wakeRenderer(1400);
    }

    function refreshCityLabel() {
      if (!globe) {
        showCityLabel(null);
        return;
      }
      // Keep an open card even when its dot is off screen or hidden by zooming out.
      if (placeCardId && placeCardId === selectedCityId) return;
      var node = null;
      if (selectedCityId) {
        if (!rhythmNodeById) prepareRhythmData();
        node = rhythmNodeById[selectedCityId] || null;
        if (node && node.micro && (!microRhythmVisible || (layerMode !== "cities" && layerMode !== "both"))) node = null;
        if (node && layerMode === "airports" && node.airportType !== "large" && node.airportType !== "medium") node = null;
        if (node && layerMode === "cities" && (node.airportType === "large" || node.airportType === "medium")) node = null;
      }
      showCityLabel(node);
    }

    function visibleTapClusters() {
      if (!rhythmClusterSets) prepareRhythmData();
      var altitude = globe && globe.pointOfView ? ((globe.pointOfView() || {}).altitude) : FOCUS_ALTITUDE;
      var band = rhythmClusterBand || clusterBandForAltitude(altitude);
      var clusters = [];
      if (layerMode === "off") {
        return { band: band, clusters: clusters };
      } else if (layerMode === "airports") {
        clusters = ((airportClusterSets && airportClusterSets[band]) || []).slice();
      } else {
        clusters = ((rhythmClusterSets && rhythmClusterSets.city && rhythmClusterSets.city[band]) || []).slice();
        if (microRhythmVisible) {
          clusters = clusters.concat((rhythmClusterSets.micro && rhythmClusterSets.micro[band]) || []);
        }
        if (layerMode === "both") clusters = clusters.concat((airportClusterSets && airportClusterSets[band]) || []);
      }
      return { band: band, clusters: clusters };
    }

    function rhythmPointFacesCamera(lat, lng, altitude) {
      if (!globe || typeof globe.camera !== "function" || typeof globe.getCoords !== "function") return false;
      var camera = globe.camera();
      var pos = globe.getCoords(lat, lng, altitude);
      if (!camera || !camera.position || !pos) return false;
      var cam = camera.position;
      return (cam.x * pos.x + cam.y * pos.y + cam.z * pos.z) > (pos.x * pos.x + pos.y * pos.y + pos.z * pos.z);
    }

    function rhythmNodeAtScreen(clientX, clientY) {
      if (!globe || typeof globe.getScreenCoords !== "function") return null;
      var canvas = globe.renderer && globe.renderer() && globe.renderer().domElement;
      if (!canvas || !canvas.getBoundingClientRect) return null;
      var rect = canvas.getBoundingClientRect();
      var tapX = clientX - rect.left;
      var tapY = clientY - rect.top;
      var pack = visibleTapClusters();
      var buckets = bucketRhythmClusters(pack.clusters, new Date());
      var tiers = ["active", "transition", "quiet"];
      var best = null;
      var bestDist = Infinity;
      for (var t = 0; t < tiers.length; t++) {
        var items = buckets[tiers[t]] || [];
        for (var i = 0; i < items.length; i++) {
          var item = items[i];
          var node = item && item.node;
          if (!node) continue;
          var altitude = node.micro ? MICRO_ALTITUDE : INTERNET_ALTITUDE;
          if (!rhythmPointFacesCamera(node.lat, node.lng, altitude)) continue;
          var screen = globe.getScreenCoords(node.lat, node.lng, altitude);
          if (!screen) continue;
          var dx = screen.x - tapX;
          var dy = screen.y - tapY;
          var dist = Math.sqrt(dx * dx + dy * dy);
          if (dist <= RHYTHM_TAP_RADIUS_PX && dist < bestDist) {
            best = node;
            bestDist = dist;
          }
        }
      }
      return best;
    }

    function selectCityNearTap() {
      if (!globe || !lastGlobePointer) {
        selectedCityId = "";
        tapSelectedRhythmNode = false;
        refreshCityLabel();
        return;
      }
      var node = rhythmNodeAtScreen(lastGlobePointer.x, lastGlobePointer.y);
      selectedCityId = node ? node.id : "";
      tapSelectedRhythmNode = !!node;
      refreshCityLabel();
      wakeRenderer(1400);
    }

    function refreshRhythm() {
      if (destroyed || !globe) return;
      if (!sceneRevealed) return;
      var now = new Date();
      renderInternetNodes();
      ensureNightLayer();
      updateNightLayer(now);
      if (rhythmMaterials) applyRhythmColors(now);
      refreshCityLabel();
      wakeRenderer(1400);
    }

    function stopRhythmClock() {
      if (rhythmTimer) {
        clearTimeout(rhythmTimer);
        rhythmTimer = null;
      }
    }

    function scheduleRhythmClock() {
      stopRhythmClock();
      if (destroyed || document.hidden) return;
      rhythmTimer = setTimeout(function () {
        refreshRhythm();
        scheduleRhythmClock();
      }, 60000);
    }

    function poseSignature() {
      if (!globe || typeof globe.pointOfView !== "function") return "";
      var pov = globe.pointOfView() || {};
      var camera = globe.camera && globe.camera();
      var up = camera && camera.up ? camera.up : null;
      return [
        Number(pov.lat || 0).toFixed(4),
        Number(pov.lng || 0).toFixed(4),
        Number(pov.altitude || 0).toFixed(4),
        up ? Number(up.x).toFixed(4) : "0",
        up ? Number(up.y).toFixed(4) : "0",
        up ? Number(up.z).toFixed(4) : "0"
      ].join(",");
    }

    function stopRenderMonitor() {
      if (renderMonitorRaf) {
        global.cancelAnimationFrame(renderMonitorRaf);
        renderMonitorRaf = 0;
      }
    }

    function pauseGlobeRenderer() {
      stopRenderMonitor();
      if (!globe || typeof globe.pauseAnimation !== "function") return;
      renderPaused = true;
      try { globe.pauseAnimation(); } catch (err) {}
    }

    // globe.gl draws a frame synchronously inside resumeAnimation and still reports
    // itself as paused meanwhile. A nested resume from onZoom would start another
    // render loop that can never be stopped, so resume only once.
    function resumeGlobeRenderer() {
      if (!renderPaused || renderResuming || typeof globe.resumeAnimation !== "function") return;
      renderPaused = false;
      renderResuming = true;
      try { globe.resumeAnimation(); } catch (err) {}
      renderResuming = false;
      if (renderPaused) pauseGlobeRenderer();
    }

    // Safety net: never draw the scene more than twice within one display frame.
    function limitFrameRenders() {
      var composer = typeof globe.postProcessingComposer === "function" ? globe.postProcessingComposer() : null;
      if (!composer || typeof composer.render !== "function") return;
      var draw = composer.render;
      var frameTime = -1;
      var draws = 0;
      composer.render = function () {
        if (contextLost) return;
        var now = document.timeline ? document.timeline.currentTime : null;
        if (now != null) {
          if (now !== frameTime) {
            frameTime = now;
            draws = 0;
          }
          if (++draws > 2) return;
        }
        return draw.apply(this, arguments);
      };
    }

    function watchRenderer() {
      renderMonitorRaf = 0;
      if (destroyed || document.hidden || !globe) return;
      var pose = poseSignature();
      var moving = pose !== renderLastPose;
      renderLastPose = pose;
      if (renderPointerActive || moving) renderAwakeUntil = Date.now() + 1400;
      if (Date.now() < renderAwakeUntil) {
        renderMonitorRaf = global.requestAnimationFrame(watchRenderer);
        return;
      }
      pauseGlobeRenderer();
    }

    function wakeRenderer(graceMs) {
      if (destroyed || document.hidden || !globe || contextLost) return;
      renderAwakeUntil = Math.max(renderAwakeUntil, Date.now() + (graceMs || 1400));
      resumeGlobeRenderer();
      if (!renderMonitorRaf) renderMonitorRaf = global.requestAnimationFrame(watchRenderer);
    }

    // ---- Active route overlay ------------------------------------------------
    var ROUTE_ALTITUDE = 0.0045;
    var ROUTE_RENDER_ORDER = 4.5;
    var ROUTE_FLIGHT_COLOR = "#7DD3FC";
    var ROUTE_FLIGHT_OPACITY = 0.85;
    var ROUTE_ROAD_COLOR = "#E2E8F0";
    var ROUTE_ROAD_OPACITY = 0.78;
    var ROUTE_MARKER_COLOR = "#BAE6FD";
    var ROUTE_MARKER_OPACITY = 0.9;
    var ROUTE_MARKER_PX = 3.5;
    var ROUTE_ARC_MIN = 0.03;
    var ROUTE_ARC_MAX = 0.22;
    var ROUTE_ARC_PER_RAD = 0.15;
    var ROUTE_TUBE_PX = 1.5;
    var ROUTE_TUBE_RADIAL = 6;
    var ROUTE_TUBE_MIN_SEGMENTS = 24;
    var ROUTE_TUBE_MAX_SEGMENTS = 64;
    var ROUTE_DASH_PX = 5;
    var ROUTE_GAP_PX = 3.5;
    var ROUTE_MIN_DASHES = 3;
    var ROUTE_MAX_CHORD = Math.PI / 180;
    var ROUTE_MIN_ANGLE = 1e-6;
    var routeOverlayGroup = null;
    var routeCtors = null;
    var routeMaterials = null;
    var activeRoute = null;

    function routeVector(p) {
      return globe.camera().position.clone().set(p.x, p.y, p.z);
    }

    function routeValidPoint(p) {
      return !!p && typeof p.lat === "number" && typeof p.lng === "number" && isFinite(p.lat) && isFinite(p.lng);
    }

    function routeArc(from, to) {
      var a = routeVector(globe.getCoords(from.lat, from.lng, 0)).normalize();
      var b = routeVector(globe.getCoords(to.lat, to.lng, 0)).normalize();
      var angle = a.angleTo(b);
      var sin = Math.sin(angle);
      return {
        angle: angle,
        normal: a.clone().cross(b).normalize(),
        at: function (t, out) {
          if (angle < ROUTE_MIN_ANGLE || sin < ROUTE_MIN_ANGLE) return out.lerpVectors(a, b, t).normalize();
          var wa = Math.sin((1 - t) * angle) / sin;
          var wb = Math.sin(t * angle) / sin;
          return out.set(a.x * wa + b.x * wb, a.y * wa + b.y * wb, a.z * wa + b.z * wb).normalize();
        }
      };
    }

    // World units covered by one CSS pixel on the near side of the globe.
    function routeUnitsPerPixel() {
      var camera = globe.camera();
      var canvas = globe.renderer().domElement;
      var height = Math.max(1, canvas.clientHeight || container.clientHeight || 480);
      var radius = globeRadiusValue();
      var dist = Math.max(radius * 0.5, camera.position.length() - radius);
      return (2 * Math.tan(((camera.fov || 50) * Math.PI) / 360) * dist) / height;
    }

    function routeMaterial(material, color, opacity) {
      material.color.set(color);
      material.transparent = true;
      material.opacity = opacity;
      material.depthTest = true;
      material.depthWrite = false;
      material.blending = BLEND_NORMAL;
      material.visible = true;
      material.needsUpdate = true;
      return material;
    }

    function ensureRouteOverlay() {
      if (routeOverlayGroup) return true;
      var base = presenceThree();
      var line = detailLineCtors();
      var points = ensurePointCtors();
      var Group = null;
      globe.scene().traverse(function (obj) {
        if (!Group && obj.isGroup) Group = obj.constructor;
      });
      // Skip globe.gl's own subclasses to reach the plain THREE.Group.
      while (Group && !Object.prototype.hasOwnProperty.call(Object.getPrototypeOf(Group).prototype || {}, "add")) {
        Group = Object.getPrototypeOf(Group);
        if (!Group || !Group.prototype) Group = null;
      }
      if (!base || !line || !points || !Group) return false;
      routeCtors = {
        Mesh: base.Mesh,
        LineSegments: line.LineSegments,
        Points: points.Points,
        BufferGeometry: base.BufferGeometry,
        Attribute: base.Attribute
      };
      var flight = routeMaterial(makePinMaterial(base, ROUTE_FLIGHT_COLOR, ROUTE_FLIGHT_OPACITY, false), ROUTE_FLIGHT_COLOR, ROUTE_FLIGHT_OPACITY);
      flight.side = 0;
      flight.vertexColors = false;
      flight.toneMapped = false;
      var road = routeMaterial(new line.LineBasicMaterial(), ROUTE_ROAD_COLOR, ROUTE_ROAD_OPACITY);
      road.toneMapped = false;
      var sample = findMapTexture();
      var texture = sample ? makeRhythmTexture(sample, "rgba(255,255,255,1)", "rgba(255,255,255,1)") : null;
      var marker = new points.PointsMaterial();
      if (texture) marker.map = texture;
      marker.sizeAttenuation = false;
      marker.toneMapped = false;
      routeMaterial(marker, ROUTE_MARKER_COLOR, ROUTE_MARKER_OPACITY);
      routeMaterials = { flight: flight, road: road, marker: marker };
      routeOverlayGroup = new Group();
      routeOverlayGroup.name = "routeOverlayGroup";
      routeOverlayGroup.raycast = noRaycast;
      globe.scene().add(routeOverlayGroup);
      return true;
    }

    function addRouteObject(Ctor, geometry, material, kind) {
      var obj = new Ctor(geometry, material);
      obj.renderOrder = ROUTE_RENDER_ORDER;
      obj.frustumCulled = false;
      obj.raycast = noRaycast;
      obj.userData.route = kind;
      routeOverlayGroup.add(obj);
      return obj;
    }

    function routeGeometry(positions) {
      var geometry = new routeCtors.BufferGeometry();
      geometry.setAttribute("position", new routeCtors.Attribute(new Float32Array(positions), 3));
      return geometry;
    }

    function addRouteFlight(arc, perPixel) {
      var radius = globeRadiusValue();
      var base = radius * (1 + ROUTE_ALTITUDE);
      var height = radius * Math.max(ROUTE_ARC_MIN, Math.min(ROUTE_ARC_MAX, arc.angle * ROUTE_ARC_PER_RAD));
      var segments = Math.max(ROUTE_TUBE_MIN_SEGMENTS, Math.min(ROUTE_TUBE_MAX_SEGMENTS, Math.round(ROUTE_TUBE_MIN_SEGMENTS + arc.angle * 28)));
      // globe.gl does not expose THREE.TubeGeometry, so build the same ring layout here.
      var side = arc.normal;
      var ring = ROUTE_TUBE_RADIAL;
      var tube = (ROUTE_TUBE_PX * perPixel) / 2;
      var center = [], positions = [], indices = [];
      var i, k;
      for (i = 0; i <= segments; i++) {
        var t = i / segments;
        center.push(arc.at(t, routeVector({ x: 0, y: 0, z: 0 })).multiplyScalar(base + Math.sin(Math.PI * t) * height));
      }
      var tangent = routeVector({ x: 0, y: 0, z: 0 });
      var up = routeVector({ x: 0, y: 0, z: 0 });
      for (i = 0; i <= segments; i++) {
        tangent.subVectors(center[Math.min(segments, i + 1)], center[Math.max(0, i - 1)]).normalize();
        up.crossVectors(side, tangent).normalize();
        for (k = 0; k < ring; k++) {
          var angle = (k / ring) * Math.PI * 2;
          var c = Math.cos(angle) * tube, d = Math.sin(angle) * tube;
          positions.push(center[i].x + up.x * c + side.x * d, center[i].y + up.y * c + side.y * d, center[i].z + up.z * c + side.z * d);
          if (i < segments) {
            var p = i * ring + k, q = i * ring + ((k + 1) % ring);
            indices.push(p, q, p + ring, q, q + ring, p + ring);
          }
        }
      }
      var geometry = routeGeometry(positions);
      geometry.setIndex(indices);
      addRouteObject(routeCtors.Mesh, geometry, routeMaterials.flight, "flight");
    }

    function pushRouteDashes(arc, perPixel, out) {
      var radius = globeRadiusValue() * (1 + ROUTE_ALTITUDE);
      var lengthPx = (arc.angle * radius) / perPixel;
      var count = Math.max(ROUTE_MIN_DASHES, Math.round((lengthPx + ROUTE_GAP_PX) / (ROUTE_DASH_PX + ROUTE_GAP_PX)));
      var unit = 1 / (count * ROUTE_DASH_PX + (count - 1) * ROUTE_GAP_PX);
      var dash = ROUTE_DASH_PX * unit;
      var period = (ROUTE_DASH_PX + ROUTE_GAP_PX) * unit;
      var parts = Math.max(1, Math.ceil((dash * arc.angle) / ROUTE_MAX_CHORD));
      var v = routeVector({ x: 0, y: 0, z: 0 });
      for (var i = 0; i < count; i++) {
        for (var k = 0; k < parts; k++) {
          for (var e = 0; e < 2; e++) {
            arc.at(Math.min(1, i * period + (dash * (k + e)) / parts), v).multiplyScalar(radius);
            out.push(v.x, v.y, v.z);
          }
        }
      }
    }

    function removeRouteObjects() {
      if (!routeOverlayGroup) return false;
      var had = routeOverlayGroup.children.length > 0;
      while (routeOverlayGroup.children.length) {
        var obj = routeOverlayGroup.children[0];
        routeOverlayGroup.remove(obj);
        obj.geometry.dispose();
      }
      return had;
    }

    function drawActiveRoute() {
      removeRouteObjects();
      if (!activeRoute || destroyed || contextLost || !globe || !ensureRouteOverlay()) return;
      var perPixel = routeUnitsPerPixel();
      var dashes = [];
      var markers = [];
      var seen = {};
      var addMarker = function (p) {
        var key = p.lat.toFixed(4) + "," + p.lng.toFixed(4);
        if (seen[key]) return;
        seen[key] = true;
        var pos = globe.getCoords(p.lat, p.lng, ROUTE_ALTITUDE);
        markers.push(pos.x, pos.y, pos.z);
      };
      for (var i = 0; i < activeRoute.length; i++) {
        var step = activeRoute[i];
        var arc = routeArc(step.from, step.to);
        if (step.type === "road") {
          if (arc.angle > 0) pushRouteDashes(arc, perPixel, dashes);
        } else {
          addMarker(step.from);
          addMarker(step.to);
          if (arc.angle < ROUTE_MIN_ANGLE) continue;
          addRouteFlight(arc, perPixel);
        }
      }
      if (dashes.length) addRouteObject(routeCtors.LineSegments, routeGeometry(dashes), routeMaterials.road, "road");
      if (markers.length) {
        routeMaterials.marker.size = ROUTE_MARKER_PX * rhythmPixelRatio();
        addRouteObject(routeCtors.Points, routeGeometry(markers), routeMaterials.marker, "marker");
      }
      wakeRenderer(300);
    }

    function setActiveRoute(steps) {
      var list = (Array.isArray(steps) ? steps : []).filter(function (s) {
        return s && (s.type === "road" || s.type === "flight") && routeValidPoint(s.from) && routeValidPoint(s.to);
      });
      if (!list.length) return clearActiveRoute();
      activeRoute = list;
      try {
        drawActiveRoute();
      } catch (err) {
        clearActiveRoute();
      }
    }

    function clearActiveRoute() {
      activeRoute = null;
      if (removeRouteObjects()) wakeRenderer(300);
    }

    function disposeRouteOverlay() {
      removeRouteObjects();
      if (routeOverlayGroup && routeOverlayGroup.parent) routeOverlayGroup.parent.remove(routeOverlayGroup);
      if (routeMaterials) {
        disposeMaterial(routeMaterials.flight);
        disposeMaterial(routeMaterials.road);
        disposeMaterial(routeMaterials.marker);
      }
      routeOverlayGroup = null;
      routeMaterials = null;
      routeCtors = null;
    }

    function onContextLost(event) {
      if (event && event.preventDefault) event.preventDefault();
      contextLost = true;
      if (freeRotate && freeRotate.stop) freeRotate.stop();
      pauseGlobeRenderer();
      stopRhythmClock();
      disposeDetailBorders(false);
      disposeNightLightsTexture();
      disposeRouteOverlay();
      clearCoordPin();
      clearCoordTap();
      if (ui.recover) ui.recover.hidden = false;
    }

    function onContextRestored() {
      contextLost = false;
      if (ui.recover) ui.recover.hidden = true;
      applyPixelRatio();
      if (detailBorderState === "loaded" && detailBorderTopology) {
        buildDetailBorderLines(detailBorderTopology);
        syncDetailBorders();
      }
      if (sceneRevealed) refreshRhythm();
      syncNightLights();
      drawActiveRoute();
      wakeRenderer(1400);
      scheduleRhythmClock();
    }

    function onRecoverClick() {
      global.location.reload();
    }

    function bindContextCanvas() {
      var renderer = globe && globe.renderer && globe.renderer();
      var canvas = renderer && renderer.domElement;
      if (!canvas || canvas === contextCanvas) return;
      unbindContextCanvas();
      contextCanvas = canvas;
      contextCanvas.addEventListener("webglcontextlost", onContextLost, false);
      contextCanvas.addEventListener("webglcontextrestored", onContextRestored, false);
    }

    function unbindContextCanvas() {
      if (!contextCanvas) return;
      contextCanvas.removeEventListener("webglcontextlost", onContextLost, false);
      contextCanvas.removeEventListener("webglcontextrestored", onContextRestored, false);
      contextCanvas = null;
    }

    function onRhythmVisibility() {
      if (document.hidden) {
        stopRhythmClock();
        renderPointerActive = false;
        if (freeRotate && freeRotate.stop) freeRotate.stop();
        pauseGlobeRenderer();
        return;
      }
      refreshRhythm();
      scheduleRhythmClock();
      wakeRenderer(1400);
    }

    function startRhythmClock() {
      refreshRhythm();
      scheduleRhythmClock();
      document.addEventListener("visibilitychange", onRhythmVisibility);
    }

    function disposeMaterial(material) {
      if (!material) return;
      if (material.map && material.map.dispose) material.map.dispose();
      if (material.dispose) material.dispose();
    }

    function clearRhythmLayer() {
      stopRhythmClock();
      stopRenderMonitor();
      document.removeEventListener("visibilitychange", onRhythmVisibility);
      var i;
      if (globe && typeof globe.scene === "function") {
        var scene = globe.scene();
        for (i = 0; i < internetMeshes.length; i++) {
          if (internetMeshes[i].geometry && internetMeshes[i].geometry.dispose) internetMeshes[i].geometry.dispose();
          scene.remove(internetMeshes[i]);
        }
        for (i = 0; i < airportMeshes.length; i++) {
          if (airportMeshes[i].geometry && airportMeshes[i].geometry.dispose) airportMeshes[i].geometry.dispose();
          scene.remove(airportMeshes[i]);
        }
        if (presenceSelfPoints) {
          if (presenceSelfPoints.geometry && presenceSelfPoints.geometry.dispose) presenceSelfPoints.geometry.dispose();
          scene.remove(presenceSelfPoints);
        }
        if (presenceOtherPoints) {
          if (presenceOtherPoints.geometry && presenceOtherPoints.geometry.dispose) presenceOtherPoints.geometry.dispose();
          scene.remove(presenceOtherPoints);
        }
        for (i = 0; i < microRhythmMeshes.length; i++) scene.remove(microRhythmMeshes[i].mesh);
      }
      internetMeshes = [];
      airportMeshes = [];
      microRhythmMeshes = [];
      microRhythmNodesCache = [];
      rhythmClusterBand = "";
      rhythmClusterSets = null;
      airportClusterSets = null;
      rhythmGrid = null;
      rhythmNodeById = null;
      rhythmTzList = [];
      rhythmPointCtors = null;
      rhythmParticleProbe = false;
      rhythmLayerReady = false;
      internetGroup = null;
      disposeNightLightsTexture();
      if (nightLightsImage) nightLightsImage.onload = nightLightsImage.onerror = null;
      nightLightsImage = null;
      nightMesh = null;
      nightUniforms = null;
      if (rhythmMaterials) {
        disposeMaterial(rhythmMaterials.active);
        disposeMaterial(rhythmMaterials.transition);
        disposeMaterial(rhythmMaterials.quiet);
      }
      if (presenceMaterials) {
        disposeMaterial(presenceMaterials.self);
        disposeMaterial(presenceMaterials.other);
      }
      if (pinTexture && pinTexture.dispose) pinTexture.dispose();
      rhythmMaterials = null;
      presenceMaterials = null;
      presenceSelfPoints = null;
      presenceOtherPoints = null;
      pinTexture = null;
      selectedCityId = "";
    }

    function loadInternetNodes(url, signal) {
      if (!url || typeof fetch !== "function") return Promise.resolve([]);
      return fetch(url, signal ? { signal: signal } : undefined)
        .then(function (res) {
          if (!res.ok) throw new Error("internet-nodes");
          return res.json();
        })
        .then(function (json) {
          return Array.isArray(json) ? json : [];
        })
        .catch(function () {
          return [];
        });
    }

    function refreshPoints() {
      if (!globe) return;
      globe
        .pointsData(allPins())
        .pointLat("lat")
        .pointLng("lng")
        .pointColor(function (pin) {
          return pin && pin.kind === "micro" ? "#34d399" : "#22c55e";
        })
        .pointAltitude(0.018)
        .pointRadius(function (pin) {
          return pin && pin.kind === "micro" ? 0.42 : 0.34;
        })
        .pointResolution(8)
        .pointsMerge(false)
        .pointsTransitionDuration(0);
    }

    function applyPixelRatio() {
      if (!globe || !globe.renderer) return;
      var renderer = globe.renderer();
      if (renderer && renderer.setPixelRatio) renderer.setPixelRatio(pixelRatio());
      if (rhythmMaterials && internetMeshes.length) applyRhythmColors(new Date());
      renderPresenceDots();
    }

    function hostSize() {
      return {
        width: container.clientWidth || global.innerWidth || 320,
        height: container.clientHeight || global.innerHeight || 480
      };
    }

    function resize() {
      if (destroyed) return;
      var size = hostSize();
      wakeRenderer(1400);
      drawSpaceBackground(ui.space, size.width, size.height);
      if (!globe) return;
      globe.width(size.width).height(size.height);
      applyCameraDistanceLimits();
      clampCameraDistance();
      syncDetailBorders();
      applyPixelRatio();
      refreshCityLabel();
      placeSelfDot();
      closeMapUser();
      placeMapUsers();
    }

    function globeSurfaceMesh() {
      if (!globe || typeof globe.scene !== "function") return null;
      var mapped = null;
      var fallback = null;
      globe.scene().traverse(function (obj) {
        if (!obj || !obj.isMesh || !obj.material || obj.material.isShaderMaterial) return;
        if (obj.__globeObjType === "atmosphere") return;
        if (!obj.geometry || obj.geometry.type !== "SphereGeometry") return;
        if (obj.material.map && obj.material.map.image) mapped = obj;
        else if (!fallback) fallback = obj;
      });
      return mapped || fallback;
    }

    function globeHasTextureMap() {
      if (!globe || typeof globe.scene !== "function") return false;
      var found = false;
      globe.scene().traverse(function (obj) {
        if (found || !obj || !obj.isMesh || !obj.material || obj.material.isShaderMaterial) return;
        if (obj.material.map && obj.material.map.image) found = true;
      });
      return found;
    }

    function applyFallbackGlobeColor() {
      var mesh = globeSurfaceMesh();
      if (!mesh || !mesh.material || mesh.material.map) return;
      if (!mesh.material.color && mesh.material.color !== null) return;
      if (!mesh.material.color) return;
      if (mesh.material.color.set) mesh.material.color.set(FALLBACK_GLOBE);
    }

    function cancelRevealWork() {
      if (revealTimer) {
        clearTimeout(revealTimer);
        revealTimer = null;
      }
      if (revealRaf) {
        global.cancelAnimationFrame(revealRaf);
        revealRaf = 0;
      }
      if (textureWaitRaf) {
        global.cancelAnimationFrame(textureWaitRaf);
        textureWaitRaf = 0;
      }
      if (internetRetryRaf) {
        global.cancelAnimationFrame(internetRetryRaf);
        internetRetryRaf = 0;
      }
      if (rhythmRetryTimer) {
        clearTimeout(rhythmRetryTimer);
        rhythmRetryTimer = null;
      }
      if (startGeoTimer) {
        clearTimeout(startGeoTimer);
        startGeoTimer = 0;
      }
      stopRenderMonitor();
    }

    function showScene() {
      if (destroyed) return;
      container.classList.add("is-ready");
      if (!globe) return;
      renderPresenceDots();
      renderInternetNodes();
      markPolygonOrder();
      ensureNightLayer();
      updateNightLayer(new Date());
      refreshCityLabel();
    }

    function countryPose(code, lat, lng) {
      var country = lookupCountry(code);
      var nextLat = typeof lat === "number" ? lat : (country && typeof country.lat === "number" ? country.lat : null);
      var nextLng = typeof lng === "number" ? lng : (country && typeof country.lng === "number" ? country.lng : null);
      if (nextLat == null || nextLng == null) return null;
      return { code: normalizeCode(code), lat: nextLat, lng: nextLng };
    }

    function timezoneStartCountry() {
      var tz = "";
      try {
        tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
      } catch (tzErr) {
        tz = "";
      }
      if (!tz || !internetNodes.length) return null;
      var counts = {};
      var best = "";
      var bestCount = 0;
      for (var i = 0; i < internetNodes.length; i++) {
        var node = internetNodes[i];
        if (!node || node.tz !== tz || !node.isoA2) continue;
        counts[node.isoA2] = (counts[node.isoA2] || 0) + 1;
        if (counts[node.isoA2] > bestCount) {
          best = node.isoA2;
          bestCount = counts[node.isoA2];
        }
      }
      return best ? countryPose(best) : null;
    }

    function applyStartCountryCamera() {
      if (!globe || hasUserInteracted || !startCountry || typeof globe.pointOfView !== "function") return;
      var current = globe.pointOfView() || {};
      var altitude = typeof current.altitude === "number" ? current.altitude : initialCameraAltitude();
      setGlobePointOfView({ lat: startCountry.lat, lng: startCountry.lng, altitude: altitude }, 0);
      if (freeRotate && freeRotate.alignNorth) freeRotate.alignNorth();
      wakeRenderer(1400);
    }

    function settleStartCountry(country, allowLate) {
      if (startFocusSet) return;
      if (startFocusPending && allowLate) {
        heldStartCountry = { country: country };
        return;
      }
      if (startFocusPending && heldStartCountry && heldStartCountry.country) country = heldStartCountry.country;
      startFocusPending = false;
      if (country) startCountry = country;
      if (!startCountryApplied) {
        startCountryApplied = true;
        if (startGeoTimer) {
          clearTimeout(startGeoTimer);
          startGeoTimer = 0;
        }
        applyStartCountryCamera();
        tryReveal();
        return;
      }
      if (allowLate && country && !hasUserInteracted) applyStartCountryCamera();
    }

    function setStartFocus(lat, lng) {
      if (startFocusSet) return;
      if (typeof lat !== "number" || typeof lng !== "number" || !isFinite(lat) || !isFinite(lng)) {
        if (!startFocusPending) return;
        startFocusPending = false;
        if (heldStartCountry) settleStartCountry(heldStartCountry.country, true);
        return;
      }
      startFocusPending = false;
      var pose = { code: startCountry ? startCountry.code : "", lat: lat, lng: lng };
      if (sceneRevealed && globe && !hasUserInteracted) {
        // Arrived after the globe was shown, so glide there instead of jumping.
        startCountry = pose;
        var current = globe.pointOfView() || {};
        if (freeRotate) freeRotate.fly(true, 800);
        wakeRenderer(2200);
        setGlobePointOfView({ lat: lat, lng: lng, altitude: current.altitude }, 800);
      } else {
        settleStartCountry(pose, true);
      }
      startFocusSet = true;
    }

    function beginStartCountryLookup() {
      startGeoTimer = setTimeout(function () {
        startGeoTimer = 0;
        if (destroyed || startCountryApplied) return;
        settleStartCountry(timezoneStartCountry(), false);
      }, START_GEO_TIMEOUT_MS);
      if (typeof fetch !== "function") {
        settleStartCountry(timezoneStartCountry(), false);
        return;
      }
      fetch("/api/geo", { cache: "no-store" })
        .then(function (res) { return res.json(); })
        .then(function (geo) {
          if (destroyed) return;
          startGeoSettled = true;
          var pose = null;
          if (geo && geo.available && geo.countryCode) pose = countryPose(geo.countryCode, geo.lat, geo.lng);
          if (!pose) pose = timezoneStartCountry();
          settleStartCountry(pose, true);
        })
        .catch(function () {
          if (destroyed) return;
          startGeoSettled = true;
          settleStartCountry(timezoneStartCountry(), true);
        });
    }

    function tryReveal() {
      if (destroyed) return;
      if (!revealForced && !(textureApplied && polygonsApplied && nodesApplied && viewApplied && startCountryApplied)) return;
      if (revealTimer) {
        clearTimeout(revealTimer);
        revealTimer = null;
      }
      if (sceneRevealed) {
        showScene();
        return;
      }
      sceneRevealed = true;
      // Prepare detailed borders ahead of time so the first zoom-in doesn't stall.
      if (!isCoarsePointer()) {
        detailPreloadTimer = setTimeout(function () {
          detailPreloadTimer = null;
          loadDetailBorders();
        }, 2500);
      }
      revealRaf = global.requestAnimationFrame(function () {
        revealRaf = 0;
        showScene();
      });
    }

    function markTextureApplied() {
      if (destroyed || textureApplied) return;
      textureApplied = true;
      tryReveal();
    }

    function waitForTextureMap() {
      if (destroyed || textureApplied || textureWaitRaf) return;
      if (globeHasTextureMap()) {
        markTextureApplied();
        return;
      }
      textureWaitRaf = global.requestAnimationFrame(function () {
        textureWaitRaf = 0;
        waitForTextureMap();
      });
    }

    function ensureNodesApplied() {
      if (destroyed || nodesApplied) return;
      renderInternetNodes();
      if (!internetNodes.length || rhythmLayerReady) {
        nodesApplied = true;
        tryReveal();
        return;
      }
      internetRetryRaf = global.requestAnimationFrame(function () {
        internetRetryRaf = 0;
        ensureNodesApplied();
      });
    }

    function countryFocus(code) {
      var country = lookupCountry(code) || currentCountryFromCode(code);
      if (country) return country;
      return { isoA2: normalizeCode(code), nameKo: normalizeCode(code), nameEn: normalizeCode(code), lat: 20, lng: 0 };
    }

    function currentCountryFromCode(code) {
      var key = normalizeCode(code);
      if (!key) return null;
      var matched = featuresForCode(key);
      if (!matched.length) return null;
      var names = resolveCountryNames(matched[0], catalogIndex);
      var center = countryCentroid(matched[0]);
      return {
        isoA2: key,
        nameKo: names.nameKo || key,
        nameEn: names.nameEn || key,
        lat: center.lat,
        lng: center.lng,
        aliases: [],
        micro: false
      };
    }

    function countryCentroid(feature) {
      var polygons = geometryPolygons(feature && feature.geometry);
      if (!polygons.length) return { lat: 20, lng: 0 };
      var best = polygons[0];
      var bestArea = -1;
      for (var i = 0; i < polygons.length; i++) {
        var area = ringArea((polygons[i] && polygons[i][0]) || []);
        if (area > bestArea) {
          bestArea = area;
          best = polygons[i];
        }
      }
      var ring = (best && best[0]) || [];
      if (!ring.length) return { lat: 20, lng: 0 };
      var ref = Number(ring[0][0]) || 0;
      var sumLng = 0;
      var sumLat = 0;
      for (var p = 0; p < ring.length; p++) {
        sumLng += unwrapLng(ring[p][0], ref);
        sumLat += Number(ring[p][1]) || 0;
      }
      var lng = sumLng / ring.length;
      while (lng > 180) lng -= 360;
      while (lng < -180) lng += 360;
      return { lat: sumLat / ring.length, lng: lng };
    }

    function rebuildCountryIndex() {
      var byA2 = {};
      var list = [];
      var catalog = catalogIndex.list;
      for (var c = 0; c < catalog.length; c++) {
        var item = catalog[c];
        byA2[item.isoA2] = item;
        list.push(item);
      }
      for (var f = 0; f < features.length; f++) {
        var feature = features[f];
        var code = countryCodeOf(feature);
        if (!code || byA2[code]) continue;
        var names = resolveCountryNames(feature, catalogIndex);
        var center = countryCentroid(feature);
        var entry = {
          isoA2: code,
          nameKo: names.nameKo || code,
          nameEn: names.nameEn || code,
          aliases: [],
          lat: center.lat,
          lng: center.lng,
          micro: false
        };
        byA2[code] = entry;
        list.push(entry);
      }
      countryIndex = { byA2: byA2, list: list };
    }

    function featuresForCode(code) {
      var matched = [];
      var want = normalizeCode(code);
      var pools = [features, microFeatures];
      for (var p = 0; p < pools.length; p++) {
        var pool = pools[p];
        for (var i = 0; i < pool.length; i++) {
          if (countryCodeOf(pool[i]) === want) matched.push(pool[i]);
        }
      }
      return matched;
    }

    function ringArea(ring) {
      var area = 0;
      for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        area += (ring[j][0] * ring[i][1]) - (ring[i][0] * ring[j][1]);
      }
      return Math.abs(area) / 2;
    }

    function createFreeRotate(controls) {
      var camera = globe.camera();
      var Vec3 = camera.position.constructor;
      var Quat = camera.quaternion.constructor;
      var origin = new Vec3(0, 0, 0);
      var north = new Vec3(0, 1, 0);
      var view = new Vec3();
      var lastView = camera.position.clone().normalize();
      var right = new Vec3();
      var east = new Vec3();
      var facing = 1;
      var northUp = new Vec3();
      var turn = new Quat();
      var pointers = {};
      var pointerCount = 0;
      var dragId = null;
      var pendingX = 0;
      var pendingY = 0;
      var twistAngle = null;
      var flight = null;
      var zoomTarget = 0;
      var zoomDir = new Vec3();
      var zoomClock = 0;
      var orbitUpdate = controls.update;

      // Eases wheel notches over a few frames, moving toward the cursor like OrbitControls.
      function zoomBy(event) {
        var delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 100 : 1);
        if (event.ctrlKey) delta *= 10;
        if (!delta) return;
        delta = Math.max(-300, Math.min(300, delta));
        var dist = camera.position.length();
        var radius = globeRadiusValue();
        if (!zoomTarget) {
          // Setting the current view cancels any camera flight in progress.
          globe.pointOfView(globe.pointOfView(), 0);
          zoomTarget = dist;
          zoomClock = performance.now();
        }
        var speed = Math.sqrt(Math.max(0.01, zoomTarget / radius - 1)) * 0.5;
        zoomTarget = clampDistanceRatio((zoomTarget * Math.pow(0.95, -speed * delta * 0.01)) / radius) * radius;
        var rect = controls.domElement.getBoundingClientRect();
        zoomDir.set(
          ((event.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
          -((event.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1,
          1
        ).unproject(camera).sub(camera.position).normalize();
      }

      function stepZoom() {
        if (!zoomTarget) return;
        var now = performance.now();
        var dt = Math.max(4, Math.min(64, now - zoomClock));
        zoomClock = now;
        var dist = camera.position.length();
        var remaining = zoomTarget - dist;
        var done = Math.abs(remaining) < 0.05;
        var step = done ? remaining : remaining * (1 - Math.exp(-dt / 70));
        camera.position.addScaledVector(zoomDir, -step);
        camera.position.setLength(dist + step);
        if (done) zoomTarget = 0;
      }

      function orthogonalize() {
        view.copy(camera.position).normalize();
        camera.up.addScaledVector(view, -camera.up.dot(view));
        if (camera.up.lengthSq() < 1e-10) {
          camera.up.set(0, 0, 1).addScaledVector(view, -view.z);
        }
        camera.up.normalize();
      }

      function computeNorthUp() {
        northUp.copy(north).addScaledVector(view, -north.dot(view));
        if (northUp.lengthSq() < 1e-8) northUp.copy(camera.up);
        northUp.normalize();
        return northUp;
      }

      function currentRoll() {
        var base = computeNorthUp();
        right.crossVectors(base, view).normalize();
        return Math.atan2(camera.up.dot(right), camera.up.dot(base));
      }

      function rotateBy(dx, dy) {
        var height = (controls.domElement && controls.domElement.clientHeight) || container.clientHeight || 480;
        var scale = (Math.PI * 2 * controls.rotateSpeed) / height;
        orthogonalize();
        view.copy(camera.position).normalize();
        if (dx) {
          turn.setFromAxisAngle(camera.up, -dx * scale);
          camera.position.applyQuaternion(turn);
          orthogonalize();
        }
        if (dy) {
          right.crossVectors(camera.up, view).normalize();
          turn.setFromAxisAngle(right, -dy * scale);
          camera.position.applyQuaternion(turn);
          camera.up.applyQuaternion(turn);
          orthogonalize();
        }
        lastView.copy(camera.position).normalize();
      }

      function pointerPair() {
        var ids = Object.keys(pointers);
        if (ids.length < 2) return null;
        var a = pointers[ids[0]];
        var b = pointers[ids[1]];
        var dx = b.x - a.x;
        var dy = b.y - a.y;
        return {
          angle: Math.atan2(dy, dx),
          dist: Math.sqrt(dx * dx + dy * dy)
        };
      }

      function rollBy(angle) {
        if (!angle) return;
        view.copy(camera.position).normalize();
        camera.up.applyAxisAngle(view, angle);
        orthogonalize();
        camera.lookAt(origin);
        lastView.copy(view);
      }

      function alignNorth() {
        flight = null;
        view.copy(camera.position).normalize();
        camera.up.copy(computeNorthUp());
        orthogonalize();
        camera.lookAt(origin);
        lastView.copy(view);
      }

      function followView() {
        view.copy(camera.position).normalize();
        if (lastView.distanceToSquared(view) > 1e-14) {
          turn.setFromUnitVectors(lastView, view);
          camera.up.applyQuaternion(turn);
          lastView.copy(view);
        }
        orthogonalize();
      }

      function applyFlightRoll() {
        if (!flight) return;
        var t = flight.duration > 0 ? Math.min(1, (Date.now() - flight.start) / flight.duration) : 1;
        var eased = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
        var base = computeNorthUp();
        camera.up.copy(base).applyAxisAngle(view, -flight.roll * (1 - eased));
        if (t >= 1) flight = null;
      }

      function update(deltaTime) {
        stepZoom();
        followView();
        if (pendingX || pendingY) {
          var stepX = pendingX * controls.dampingFactor;
          var stepY = pendingY * controls.dampingFactor;
          pendingX -= stepX;
          pendingY -= stepY;
          if (Math.abs(pendingX) < 0.01) pendingX = 0;
          if (Math.abs(pendingY) < 0.01) pendingY = 0;
          rotateBy(stepX, stepY);
        }
        applyFlightRoll();
        var changed = orbitUpdate.call(controls, deltaTime);
        followView();
        camera.lookAt(origin);
        return changed;
      }

      function onDown(event) {
        if (destroyed || !controls.enabled) return;
        if (event.pointerType === "mouse" && event.button !== 0) return;
        if (!pointers[event.pointerId]) pointerCount++;
        pointers[event.pointerId] = { x: event.clientX, y: event.clientY };
        dragId = pointerCount === 1 ? event.pointerId : null;
        if (pointerCount > 1) {
          pendingX = 0;
          pendingY = 0;
          var pair = pointerPair();
          twistAngle = pair && pair.dist >= 24 ? pair.angle : null;
        }
      }

      function onMove(event) {
        var point = pointers[event.pointerId];
        if (!point) return;
        if (event.pointerType === "mouse" && event.buttons === 0) {
          onUp(event);
          return;
        }
        var dx = event.clientX - point.x;
        var dy = event.clientY - point.y;
        point.x = event.clientX;
        point.y = event.clientY;
        if (pointerCount >= 2) {
          var pair = pointerPair();
          if (!pair || pair.dist < 24) {
            twistAngle = null;
            return;
          }
          if (twistAngle == null) {
            twistAngle = pair.angle;
            return;
          }
          var delta = pair.angle - twistAngle;
          if (delta > Math.PI) delta -= Math.PI * 2;
          if (delta < -Math.PI) delta += Math.PI * 2;
          twistAngle = pair.angle;
          if (!delta || !controls.enabled) return;
          flight = null;
          rollBy(delta);
          wakeRenderer(1400);
          return;
        }
        if (dragId !== event.pointerId || !controls.enabled || (!dx && !dy)) return;
        flight = null;
        pendingX += dx;
        pendingY += dy;
      }

      function onUp(event) {
        if (!pointers[event.pointerId]) return;
        delete pointers[event.pointerId];
        pointerCount = Math.max(0, pointerCount - 1);
        dragId = pointerCount === 1 ? Number(Object.keys(pointers)[0]) : null;
        if (pointerCount < 2) twistAngle = null;
      }

      function stop() {
        pointers = {};
        pointerCount = 0;
        dragId = null;
        pendingX = 0;
        pendingY = 0;
        twistAngle = null;
        zoomTarget = 0;
      }

      orthogonalize();
      controls.enableRotate = false;
      controls.update = update;
      ui.stage.addEventListener("pointerdown", onDown);
      global.addEventListener("pointermove", onMove);
      global.addEventListener("pointerup", onUp);
      global.addEventListener("pointercancel", onUp);
      global.addEventListener("blur", stop);

      return {
        stop: stop,
        zoomBy: zoomBy,
        fly: function (resetNorth, duration) {
          zoomTarget = 0;
          pendingX = 0;
          pendingY = 0;
          followView();
          flight = resetNorth ? { roll: currentRoll(), start: Date.now(), duration: duration } : null;
        },
        alignNorth: alignNorth,
        dispose: function () {
          stop();
          flight = null;
          ui.stage.removeEventListener("pointerdown", onDown);
          global.removeEventListener("pointermove", onMove);
          global.removeEventListener("pointerup", onUp);
          global.removeEventListener("pointercancel", onUp);
          global.removeEventListener("blur", stop);
          controls.update = orbitUpdate;
        }
      };
    }

    function clearSingleTapTimer() {
      if (singleTapTimer) {
        clearTimeout(singleTapTimer);
        singleTapTimer = null;
      }
    }

    function clearPendingGlobeTap() {
      clearSingleTapTimer();
      clearCoordTap();
      if (previewCountryCode) {
        previewCountryCode = "";
        refreshPolygons();
      }
    }

    function clearCoordTap() {
      if (coordTapTimer) {
        clearTimeout(coordTapTimer);
        coordTapTimer = null;
      }
      if (coordTapHoldTimer) {
        clearTimeout(coordTapHoldTimer);
        coordTapHoldTimer = null;
      }
      coordTapPoint = null;
      coordTapHold = false;
    }

    function clearCoordPin() {
      if (!coordPin) return;
      if (coordPin.parent) coordPin.parent.remove(coordPin);
      if (coordPin.geometry && coordPin.geometry.dispose) coordPin.geometry.dispose();
      if (coordPin.material) disposeMaterial(coordPin.material);
      coordPin = null;
      if (globe) wakeRenderer(300);
    }

    function setCoordPin(lat, lng) {
      if (!globe || typeof lat !== "number" || typeof lng !== "number") return;
      clearCoordPin();
      var ctors = ensurePointCtors();
      if (!ctors) return;
      var geometry = new ctors.BufferGeometry();
      var pos = globe.getCoords(lat, lng, 0.018);
      geometry.setAttribute("position", new ctors.Attribute(new Float32Array([pos.x, pos.y, pos.z]), 3));
      var material = new ctors.PointsMaterial();
      material.color.set("#5EEAD4");
      material.size = 11 * rhythmPixelRatio();
      material.sizeAttenuation = false;
      material.transparent = true;
      material.opacity = 0.95;
      material.depthTest = true;
      material.depthWrite = false;
      material.toneMapped = false;
      coordPin = new ctors.Points(geometry, material);
      coordPin.renderOrder = 4;
      coordPin.frustumCulled = false;
      coordPin.raycast = function () {};
      globe.scene().add(coordPin);
      wakeRenderer(400);
    }

    function scheduleEmptyLandTap(clientX, clientY) {
      if (!onEmptyLandTap || !globe || typeof globe.toGlobeCoords !== "function") return;
      var canvas = globe.renderer && globe.renderer() && globe.renderer().domElement;
      var rect = canvas && canvas.getBoundingClientRect ? canvas.getBoundingClientRect() : null;
      if (!rect) return;
      var geo = globe.toGlobeCoords(clientX - rect.left, clientY - rect.top);
      if (!geo || typeof geo.lat !== "number" || typeof geo.lng !== "number") return;
      clearCoordTap();
      coordTapPoint = { lat: geo.lat, lng: geo.lng, x: clientX, y: clientY };
      coordTapArmedAt = Date.now();
      coordTapHold = true;
      coordTapTimer = setTimeout(function () {
        var point = coordTapPoint;
        coordTapTimer = null;
        coordTapPoint = null;
        if (!point || destroyed) return;
        onEmptyLandTap(point);
        coordTapHoldTimer = setTimeout(function () {
          coordTapHoldTimer = null;
          coordTapHold = false;
        }, 400);
      }, GLOBE_SINGLE_TAP_MS);
    }

    function confirmCountryLocate(code, silent, resetNorth, preserveAltitude) {
      var next = normalizeCode(code);
      if (!next) return;
      clearSingleTapTimer();
      previewCountryCode = "";
      state.selectedCountryCode = next;
      renderCard();
      refreshPolygons();
      var country = countryFocus(next);
      if (globe) {
        if (freeRotate) freeRotate.fly(!!resetNorth, 700);
        wakeRenderer(2200);
        var current = globe.pointOfView() || {};
        var altitude = preserveAltitude && typeof current.altitude === "number"
          ? current.altitude
          : (isMicroCode(next) ? MICROSTATE_SEARCH_ALTITUDE : COUNTRY_ALTITUDE);
        setGlobePointOfView({
          lat: country.lat,
          lng: country.lng,
          altitude: altitude
        }, 700);
      }
      if (!silent) state.onSelectCountry(next);
    }

    function clearCountrySelection(silent) {
      clearPendingGlobeTap();
      state.selectedCountryCode = null;
      renderCard();
      refreshPolygons();
      if (!silent) state.onSelectCountry(null);
    }

    // Selects the tapped node's country and keeps the camera still so the label stays open.
    function selectTappedNodeCountry(polygonCode) {
      if (!rhythmNodeById) prepareRhythmData();
      var node = selectedCityId ? rhythmNodeById[selectedCityId] : null;
      var own = node ? normalizeCode(node.isoA2) : "";
      var under = normalizeCode(polygonCode);
      var code = own;
      // Overseas territories are drawn as part of their parent country's outline.
      if (under && (!own || !featuresForCode(own).length)) code = under;
      clearPendingGlobeTap();
      if (!code) return;
      state.selectedCountryCode = code;
      renderCard();
      refreshPolygons();
      wakeRenderer(1400);
      state.onSelectCountry(code);
    }

    function keepsCameraOnNodeTap() {
      return tapSelectedRhythmNode && POINT_TAP_CAMERA === "keep-everything";
    }

    function handleGlobeCountryTap(code, x, y) {
      if (coordTapTimer || coordTapPoint || coordTapHold) return;
      var next = normalizeCode(code);
      if (!next) return;
      if (keepsCameraOnNodeTap()) {
        selectTappedNodeCountry(next);
        return;
      }
      previewCountryCode = next;
      refreshPolygons();
      clearSingleTapTimer();
      singleTapTimer = setTimeout(function () {
        singleTapTimer = null;
        previewCountryCode = "";
        if (tapSelectedRhythmNode && POINT_TAP_CAMERA === "keep-height-only") {
          confirmCountryLocate(next, false, false, true);
          return;
        }
        confirmCountryLocate(next, false);
      }, GLOBE_SINGLE_TAP_MS);
    }

    function handleGlobeOceanTap() {
      // Coastal and island nodes can sit just outside the country outline.
      if (keepsCameraOnNodeTap()) {
        selectTappedNodeCountry("");
        return;
      }
      var hadSelection = !!state.selectedCountryCode;
      clearPendingGlobeTap();
      if (hadSelection) clearCountrySelection(false);
    }

    function selectCountry(code, silent) {
      var next = code ? normalizeCode(code) : null;
      if (next === "") next = null;
      if (!next) {
        clearCountrySelection(silent);
        return;
      }
      confirmCountryLocate(next, silent);
    }

    function focusCountry(code) {
      var country = lookupCountry(code);
      if (!country || !globe) return;
      markUserInteracted();
      confirmCountryLocate(country.isoA2, false, true);
    }

    // Flies back to the viewer's own dot with north up, keeping any closer zoom.
    function focusSelf(lat, lng, code) {
      if (!globe || typeof lat !== "number" || typeof lng !== "number") return;
      markUserInteracted();
      clearPendingGlobeTap();
      dismissCityLabel();
      var selected = normalizeCode(state.selectedCountryCode);
      if (selected && selected !== normalizeCode(code)) clearCountrySelection(false);
      var current = globe.pointOfView() || {};
      var altitude = typeof current.altitude === "number" ? Math.min(current.altitude, FOCUS_ALTITUDE) : FOCUS_ALTITUDE;
      var duration = 800;
      if (freeRotate) freeRotate.fly(true, duration);
      wakeRenderer(2200);
      setGlobePointOfView({ lat: lat, lng: lng, altitude: altitude }, duration);
    }

    function pointerPos(event) {
      var point = event.changedTouches ? event.changedTouches[0] : event;
      return { x: point.clientX, y: point.clientY, t: Date.now() };
    }

    function markUserInteracted() {
      hasUserInteracted = true;
    }

    // Tracked on window so releases outside the globe still count, and so the
    // credits popup state is read before its own outside handler closes it.
    var activePointers = {};
    var hadMultiTouch = false;
    var creditsTap = false;

    function trackPointerDown(event) {
      // The primary pointer starts a fresh gesture, which also drops any stale entries.
      if (event.isPrimary) {
        activePointers = {};
        hadMultiTouch = false;
      }
      activePointers[event.pointerId] = true;
      if (Object.keys(activePointers).length > 1) hadMultiTouch = true;
      creditsTap = !!placeCardId && !!ui.creditDetail && !ui.creditDetail.hidden;
    }

    function trackPointerUp(event) {
      delete activePointers[event.pointerId];
    }

    function onPointerDown(event) {
      if (event.target && event.target.closest && event.target.closest(".ilc-globe-ui")) {
        markUserInteracted();
        pointerStart = null;
        lastTap = false;
        return;
      }
      markUserInteracted();
      resumeHover();
      if (coordTapTimer && Date.now() - coordTapArmedAt < GLOBE_SINGLE_TAP_MS + 80) {
        clearCoordTap();
        coordTapSuppress = true;
      } else coordTapSuppress = false;
      pointerStart = pointerPos(event);
      lastTap = false;
      pinTapHandled = false;
      tapSelectedRhythmNode = false;
      mapUserTap = false;
      renderPointerActive = true;
      wakeRenderer(1400);
    }

    function onPointerMove(event) {
      if (!pointerStart) return;
      var now = pointerPos(event);
      var dx = now.x - pointerStart.x;
      var dy = now.y - pointerStart.y;
      if ((dx * dx + dy * dy) >= (GLOBE_TAP_DRAG_PX * GLOBE_TAP_DRAG_PX)) {
        pointerStart.dragged = true;
        clearPendingGlobeTap();
        dismissOnCameraMove();
        wakeRenderer(1400);
      }
    }

    function onPointerUp(event) {
      if (!pointerStart) {
        lastTap = false;
        return;
      }
      var now = pointerPos(event);
      var dx = now.x - pointerStart.x;
      var dy = now.y - pointerStart.y;
      var moved = pointerStart.dragged || ((dx * dx + dy * dy) >= (GLOBE_TAP_DRAG_PX * GLOBE_TAP_DRAG_PX));
      var elapsed = now.t - pointerStart.t;
      lastTap = !moved && elapsed <= TAP_MAX_MS;
      if (onPlaceCard && (hadMultiTouch || creditsTap || event.type === "pointercancel")) {
        lastTap = false;
        pointerStart = null;
        renderPointerActive = false;
        wakeRenderer(1400);
        return;
      }
      lastGlobePointer = { x: now.x, y: now.y };
      if (moved) clearPendingGlobeTap();
      var foundUser = lastTap ? mapUserAt(now.x, now.y) : null;
      if (foundUser) {
        if (foundUser.label.user.handle === selectedMapUser) closeMapUser();
        else openMapUser(foundUser);
        mapUserTap = true;
      } else if (lastTap) {
        closeMapUser();
        selectCityNearTap();
        if (!selectedCityId && !coordTapSuppress) scheduleEmptyLandTap(now.x, now.y);
        coordTapSuppress = false;
      }
      else if (moved) dismissOnCameraMove();
      else refreshCityLabel();
      pointerStart = null;
      renderPointerActive = false;
      wakeRenderer(1400);
    }

    function resumeHover() {
      if (hoverResumeTimer) clearTimeout(hoverResumeTimer);
      hoverResumeTimer = null;
      if (!destroyed && globe && !globe.enablePointerInteraction()) {
        globe.enablePointerInteraction(true);
        wakeRenderer(300);
      }
    }

    function onGlobeWheel(event) {
      markUserInteracted();
      if (globe && freeRotate && event.target === globe.controls().domElement) {
        event.preventDefault();
        event.stopPropagation();
        freeRotate.zoomBy(event);
        // Skip hover hit-testing while the camera is moving.
        if (globe.enablePointerInteraction()) globe.enablePointerInteraction(false);
        if (hoverResumeTimer) clearTimeout(hoverResumeTimer);
        hoverResumeTimer = setTimeout(resumeHover, 200);
      }
      wakeRenderer(1400);
      dismissOnCameraMove();
    }

    function bindUi() {
      updateNightLightsButton();
      CREDITS_EVENTS.forEach(function (type) { ui.credit.addEventListener(type, stopCreditsEvent, { passive: true }); });
      ui.credit.addEventListener("click", onCreditsClick);
      if (ui.recoverBtn) ui.recoverBtn.addEventListener("click", onRecoverClick);
      global.addEventListener("pointerdown", trackPointerDown, true);
      global.addEventListener("pointerup", trackPointerUp, true);
      global.addEventListener("pointercancel", trackPointerUp, true);
      container.addEventListener("pointerdown", onPointerDown, true);
      container.addEventListener("pointermove", onPointerMove, true);
      container.addEventListener("pointerup", onPointerUp, true);
      container.addEventListener("pointercancel", onPointerUp, true);
      ui.stage.addEventListener("wheel", onGlobeWheel, { passive: false, capture: true });
    }

    function unbindUi() {
      CREDITS_EVENTS.forEach(function (type) { ui.credit.removeEventListener(type, stopCreditsEvent); });
      ui.credit.removeEventListener("click", onCreditsClick);
      setCreditsOpen(false);
      if (ui.recoverBtn) ui.recoverBtn.removeEventListener("click", onRecoverClick);
      ui.stage.removeEventListener("wheel", onGlobeWheel, { capture: true });
      if (hoverResumeTimer) clearTimeout(hoverResumeTimer);
      if (detailPreloadTimer) clearTimeout(detailPreloadTimer);
      global.removeEventListener("pointerdown", trackPointerDown, true);
      global.removeEventListener("pointerup", trackPointerUp, true);
      global.removeEventListener("pointercancel", trackPointerUp, true);
      activePointers = {};
      container.removeEventListener("pointerdown", onPointerDown, true);
      container.removeEventListener("pointermove", onPointerMove, true);
      container.removeEventListener("pointerup", onPointerUp, true);
      container.removeEventListener("pointercancel", onPointerUp, true);
    }

    function setupGlobe(textureOk) {
      var GlobeCtor = global.Globe;
      var size = hostSize();
      globe = new GlobeCtor(ui.stage, { animateIn: false, waitForGlobeReady: true });
      globe
        .width(size.width)
        .height(size.height)
        .backgroundColor("rgba(0, 0, 0, 0)")
        .showAtmosphere(true)
        .atmosphereColor("#d5e4f0")
        .atmosphereAltitude(0.18)
        .globeImageUrl(textureOk ? state.satelliteTextureUrl : darkGlobeDataUrl())
        .showGraticules(false)
        .polygonsTransitionDuration(0)
        .polygonCapCurvatureResolution(3)
        .polygonGeoJsonGeometry("geometry")
        .enablePointerInteraction(true);
      applyFallbackGlobeColor();
      if (typeof globe.onGlobeReady === "function") {
        globe.onGlobeReady(function () {
          if (destroyed) return;
          applyFallbackGlobeColor();
          if (globeHasTextureMap() || !state.satelliteTextureUrl) markTextureApplied();
          else waitForTextureMap();
        });
      }

      var controls = globe.controls();
      if (controls) {
        controls.autoRotate = false;
        controls.enablePan = false;
      }

      globe.onPolygonClick(function (polygon) {
        if (!lastTap || pinTapHandled || mapUserTap) return;
        var code = countryCodeOf(polygon);
        var point = lastGlobePointer || { x: 0, y: 0 };
        if (code) handleGlobeCountryTap(code, point.x, point.y);
        else if (keepsCameraOnNodeTap()) selectTappedNodeCountry("");
      });

      globe.onPointClick(function (pin) {
        if (!lastTap || mapUserTap) return;
        if (!pin) return;
        pinTapHandled = true;
        state.onSelectPin(pin);
        if (pin.countryCode) {
          var point = lastGlobePointer || { x: 0, y: 0 };
          handleGlobeCountryTap(pin.countryCode, point.x, point.y);
        }
      });

      globe.onGlobeClick(function () {
        if (!lastTap || pinTapHandled || mapUserTap) return;
        handleGlobeOceanTap();
      });

      applyCameraDistanceLimits();
      setGlobePointOfView({ lat: 22, lng: 18, altitude: initialCameraAltitude() }, 0);
      if (controls && typeof globe.camera === "function") {
        controls.update();
        freeRotate = createFreeRotate(controls);
      }
      var scene = globe.scene();
      var previousBeforeRender = scene.onBeforeRender;
      scene.onBeforeRender = function () {
        if (previousBeforeRender) previousBeforeRender.apply(this, arguments);
        if (destroyed || !polygonBatchCheckUntil) return;
        if (Date.now() > polygonBatchCheckUntil && (polygonRoots.length || !features.length || Date.now() > polygonBatchCheckUntil + 8000)) {
          polygonBatchCheckUntil = 0;
        }
        collectPolygons();
        syncPolygonBatch();
      };
      globe.onZoom(function (pov) {
        clampCameraDistance();
        syncMicroOutlineVisibility(pov);
        syncMicroRhythmVisibility(pov);
        syncPresenceScale(pov);
        syncDetailBorders(pov);
        wakeRenderer(1400);
        dismissOnCameraMove();
      });
      applyPixelRatio();
      limitFrameRenders();
      bindContextCanvas();
      resize();
      wakeRenderer(1600);
      setGlobePointOfView({ lat: 22, lng: 18, altitude: initialCameraAltitude() }, 0);
      if (startCountry) applyStartCountryCamera();
      else if (freeRotate && freeRotate.alignNorth) freeRotate.alignNorth();
      viewApplied = true;
      syncMicroOutlineVisibility();
      syncDetailBorders();
      refreshPolygons();
      polygonsApplied = true;
      refreshPoints();
      ensureNodesApplied();
      waitForTextureMap();
      startRhythmClock();
      rhythmRetryTimer = setTimeout(function () {
        rhythmRetryTimer = null;
        if (destroyed) return;
        ensureNodesApplied();
        if (!sceneRevealed) return;
        renderInternetNodes();
        ensureNightLayer();
        updateNightLayer(new Date());
        applyRhythmColors(new Date());
      }, 400);
      renderCard();
      if (state.selectedCountryCode) confirmCountryLocate(state.selectedCountryCode, true);
      tryReveal();
    }

    function rebuildPolygonSets() {
      basePolygonFeatures = features.slice();
      zoomedPolygonFeatures = features.concat(microFeatures);
    }

    function ingestGeoJson(geojson) {
      features = [];
      polygonCodes = {};
      if (geojson && geojson.features) {
        for (var i = 0; i < geojson.features.length; i++) {
          var feature = geojson.features[i];
          feature.__ilcCode = "";
          var code = countryCodeOf(feature);
          if (code) polygonCodes[code] = true;
          features.push(feature);
        }
      }
      rebuildPolygonSets();
      rebuildCountryIndex();
    }

    function ingestMicroGeoJson(geojson) {
      microFeatures = [];
      if (geojson && geojson.features) {
        for (var i = 0; i < geojson.features.length; i++) {
          var feature = geojson.features[i];
          var geometryType = feature && feature.geometry && feature.geometry.type;
          if (geometryType !== "Polygon" && geometryType !== "MultiPolygon") continue;
          feature.__ilcCode = "";
          var code = countryCodeOf(feature);
          if (!isMicroCode(code)) continue;
          polygonCodes[code] = true;
          microFeatures.push(feature);
        }
      }
      rebuildPolygonSets();
    }

    rebuildCountryIndex();
    bindUi();
    resize();
    beginStartCountryLookup();
    revealTimer = setTimeout(function () {
      revealTimer = null;
      if (destroyed || sceneRevealed) return;
      revealForced = true;
      textureApplied = true;
      polygonsApplied = true;
      nodesApplied = true;
      viewApplied = true;
      if (!startCountryApplied) settleStartCountry(startCountry || timezoneStartCountry(), false);
      tryReveal();
    }, 1800);

    Promise.all([
      probeTexture(state.satelliteTextureUrl, loadSignal),
      loadGeoJson(state.countriesGeoJsonUrl, loadSignal),
      loadGeoJson(state.microstatesGeoJsonUrl, loadSignal),
      loadInternetNodes(state.internetNodesUrl, loadSignal),
      loadInternetNodes(state.airportNodesUrl, loadSignal)
    ]).then(function (result) {
      if (destroyed || (loadSignal && loadSignal.aborted)) return;
      if (result[0]) state.satelliteTextureUrl = result[0];
      ingestGeoJson(result[1]);
      ingestMicroGeoJson(result[2]);
      internetNodes = Array.isArray(result[3]) ? result[3] : [];
      airportNodes = Array.isArray(result[4]) ? result[4] : [];
      if (!startCountry && startGeoSettled && !hasUserInteracted) {
        var tzCountry = timezoneStartCountry();
        if (tzCountry) settleStartCountry(tzCountry, true);
      }
      prepareRhythmData();
      setupGlobe(!!result[0]);
    });

    if (typeof ResizeObserver === "function") {
      resizeObserver = new ResizeObserver(function () { resize(); });
      resizeObserver.observe(container);
    } else {
      global.addEventListener("resize", resize);
    }

    return {
      setData: function (next) {
        if (destroyed) return;
        var data = next || {};
        if (data.highlightedCountries) state.highlightedCountries = data.highlightedCountries.slice();
        if (data.countrySummaries) state.countrySummaries = data.countrySummaries;
        if (data.pins) state.pins = data.pins.slice();
        if (Object.prototype.hasOwnProperty.call(data, "selectedCountryCode")) {
          selectCountry(data.selectedCountryCode || null, true);
        } else {
          renderCard();
          refreshPolygons();
        }
        refreshPoints();
      },
      selectCountry: function (code) {
        if (destroyed) return;
        selectCountry(code, false);
      },
      focusCountry: function (code) {
        if (destroyed) return;
        focusCountry(code);
      },
      focusSelf: function (lat, lng, code) {
        if (destroyed) return;
        focusSelf(lat, lng, code);
      },
      setMapUsers: function (users) {
        if (destroyed) return;
        setMapUsers(users);
      },
      closeMapUser: function () {
        selectedMapUser = "";
      },
      setLayerMode: function (mode) {
        if (destroyed) return;
        setLayerMode(mode);
      },
      setNightLights: function (enabled) {
        if (destroyed) return;
        setNightLights(enabled);
      },
      closePlaceCard: function () {
        if (destroyed) return;
        dismissCityLabel();
      },
      setActiveRoute: function (steps) {
        if (destroyed) return;
        setActiveRoute(steps);
      },
      clearActiveRoute: function () {
        if (destroyed) return;
        clearActiveRoute();
      },
      setCoordPin: function (lat, lng) {
        if (destroyed) return;
        setCoordPin(lat, lng);
      },
      clearCoordPin: function () {
        if (destroyed) return;
        clearCoordPin();
      },
      clearPendingGlobeTap: function () {
        if (destroyed) return;
        clearPendingGlobeTap();
      },
      // Read access for separately mounted layers.
      getLayerContext: function () {
        if (destroyed || !globe || !sceneRevealed || !rhythmPointCtors) return null;
        return {
          globe: globe,
          ctors: rhythmPointCtors,
          nodes: internetNodes.length ? internetNodes : airportNodes,
          wake: function () { wakeRenderer(600); }
        };
      },
      setStartFocus: function (lat, lng) {
        if (destroyed) return;
        setStartFocus(lat, lng);
      },
      setPresenceDots: function (dots) {
        if (destroyed) return;
        setPresenceDots(dots);
      },
      resize: resize,
      destroy: function () {
        if (destroyed) return;
        destroyed = true;
        sceneRevealed = false;
        presenceDots = [];
        if (loadAbort) {
          try { loadAbort.abort(); } catch (abortErr) {}
        }
        abortDetailBorderLoad();
        disposeDetailBorders(true);
        disposePolygonBatch();
        disposeRouteOverlay();
        clearCoordPin();
        clearCoordTap();
        activeRoute = null;
        cancelRevealWork();
        unbindContextCanvas();
        clearRhythmLayer();
        internetNodes = [];
        airportNodes = [];
        clearPendingGlobeTap();
        unbindUi();
        if (resizeObserver) {
          resizeObserver.disconnect();
          resizeObserver = null;
        } else {
          global.removeEventListener("resize", resize);
        }
        if (freeRotate) {
          freeRotate.dispose();
          freeRotate = null;
        }
        if (globe) {
          try { if (globe.pauseAnimation) globe.pauseAnimation(); } catch (e1) {}
          try {
            var controls = globe.controls && globe.controls();
            if (controls && controls.dispose) controls.dispose();
          } catch (e2) {}
          try {
            var renderer = globe.renderer && globe.renderer();
            if (renderer) {
              if (renderer.dispose) renderer.dispose();
              if (renderer.forceContextLoss) renderer.forceContextLoss();
            }
          } catch (e3) {}
          try { if (globe._destructor) globe._destructor(); } catch (e4) {}
          globe = null;
        }
        container.innerHTML = "";
        container.classList.remove("ilc-globe-root");
        container.classList.remove("is-ready");
      }
    };
  }

  global.ILCGlobeNebula = {
    create: create,
    resolveIsoA2: function (props) {
      return resolveIsoA2(props, indexCatalog());
    }
  };
})(typeof window !== "undefined" ? window : this);
