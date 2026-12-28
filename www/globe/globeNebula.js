(function (global) {
  "use strict";

  var DEFAULT_TEXTURE = "./textures/earth-2k.jpg";
  var DEFAULT_GEOJSON = "./data/countries-110m.geojson";
  var DEFAULT_MICRO_GEOJSON = "./data/microstates-outline.geojson";
  var FALLBACK_GLOBE = "#152230";
  var TAP_MOVE_PX = 12;
  var TAP_MAX_MS = 480;
  var FOCUS_ALTITUDE = 1.85;
  var COUNTRY_ALTITUDE = 1.12;
  var MICROSTATE_VISIBLE_ALTITUDE = 1.2;
  var MICROSTATE_SEARCH_ALTITUDE = 0.08;
  var MICROSTATE_CODES = { SG: true, MT: true, MC: true, VA: true };
  var FLAT_ZOOM_MIN = 1;
  var FLAT_ZOOM_MAX = 4;
  var FLAT_DRAG_PX = 6;
  var FLAT_PIN_HIT_PX = 14;
  var FLAT_DOUBLE_MS = 280;
  var GLOBE_TAP_DRAG_PX = 6;
  var GLOBE_SINGLE_TAP_MS = 300;
  var GLOBE_DOUBLE_TAP_MS = 320;
  var GLOBE_DOUBLE_TAP_PX = 28;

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

  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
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

  function probeImage(url) {
    return new Promise(function (resolve) {
      if (!url) {
        resolve("");
        return;
      }
      var img = new Image();
      img.onload = function () { resolve(url); };
      img.onerror = function () { resolve(""); };
      img.src = url;
    });
  }

  function probeTexture(preferredUrl) {
    var candidates = [];
    var seen = {};
    function add(url) {
      if (!url || seen[url]) return;
      seen[url] = true;
      candidates.push(url);
    }
    add(preferredUrl);
    add("./textures/earth-2k.jpg");
    add("./textures/earth-2k.webp");
    var index = 0;
    function next() {
      if (index >= candidates.length) return Promise.resolve("");
      var url = candidates[index++];
      return probeImage(url).then(function (okUrl) {
        return okUrl || next();
      });
    }
    return next();
  }

  function loadGeoJson(url) {
    if (!url || typeof fetch !== "function") {
      return Promise.resolve(null);
    }
    return fetch(url)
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
    return Math.min(global.devicePixelRatio || 1, 1.5);
  }

  function isCoarsePointer() {
    return !!(global.matchMedia && global.matchMedia("(pointer: coarse)").matches);
  }

  function svgIcon(paths) {
    return '<svg viewBox="0 0 24 24" aria-hidden="true">' + paths + "</svg>";
  }

  var ICONS = {
    close: svgIcon('<path d="M6 6l12 12M18 6L6 18"/>'),
    search: svgIcon('<circle cx="11" cy="11" r="6.2"/><path d="M16 16.5L20 20.5"/>'),
    plus: svgIcon('<path d="M12 6v12M6 12h12"/>'),
    minus: svgIcon('<path d="M6 12h12"/>'),
    reset: svgIcon('<path d="M7 8H4V5"/><path d="M4.4 8.2A7.2 7.2 0 1 1 5 16.5"/>'),
    expand: svgIcon('<path d="M8 4H4v4"/><path d="M16 4h4v4"/><path d="M8 20H4v-4"/><path d="M16 20h4v-4"/>'),
    globe: svgIcon('<circle cx="12" cy="12" r="8"/><path d="M4 12h16"/><path d="M12 4c2.4 2.6 2.4 13.4 0 16"/><path d="M12 4c-2.4 2.6-2.4 13.4 0 16"/>')
  };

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
    if (canvas.width === pixelWidth && canvas.height === pixelHeight && canvas.__ilcDrawn) return;
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
    var ctx = canvas.getContext("2d");
    if (!ctx) return;
    canvas.__ilcDrawn = true;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);

    var span = Math.max(width, height);
    var base = ctx.createLinearGradient(0, 0, width, height);
    base.addColorStop(0, "#03050c");
    base.addColorStop(0.55, "#050a16");
    base.addColorStop(1, "#020308");
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, width, height);

    var rand = seededRandom(20261228);
    var nebulae = [
      { x: 0.12, y: 0.22, r: 0.42, color: "52, 86, 170", alpha: 0.16 },
      { x: 0.88, y: 0.74, r: 0.46, color: "96, 58, 150", alpha: 0.13 },
      { x: 0.78, y: 0.14, r: 0.3, color: "30, 120, 140", alpha: 0.1 },
      { x: 0.18, y: 0.86, r: 0.32, color: "70, 60, 140", alpha: 0.1 }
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
      '<div class="ilc-globe-flat" data-ilc-flat="1">' +
        '<canvas data-ilc-flat-canvas="1"></canvas>' +
      "</div>" +
      '<div class="ilc-globe-ui">' +
        '<div class="ilc-globe-top">' +
          '<button type="button" class="ilc-globe-icon-btn" data-ilc-close="1" aria-label="성운 나가기">' + ICONS.close + "</button>" +
          '<div class="ilc-globe-search-wrap">' +
            '<label class="ilc-globe-search">' +
              '<span class="ilc-globe-search-icon">' + ICONS.search + "</span>" +
              '<input type="search" data-ilc-search="1" placeholder="나라 검색 · 한글/영문/별칭" autocomplete="off" enterkeyhint="search" />' +
            "</label>" +
            '<div class="ilc-globe-search-list" data-ilc-results="1"></div>' +
          "</div>" +
        "</div>" +
        '<button type="button" class="ilc-globe-flat-close" data-ilc-flat-close="1" aria-label="지도 닫기">' + ICONS.close + "</button>" +
        '<div class="ilc-globe-zoom" data-ilc-zoom="1">' +
          '<button type="button" class="ilc-globe-icon-btn" data-ilc-zoom-in="1" aria-label="지도 확대">' + ICONS.plus + "</button>" +
          '<button type="button" class="ilc-globe-icon-btn" data-ilc-zoom-out="1" aria-label="지도 축소">' + ICONS.minus + "</button>" +
          '<button type="button" class="ilc-globe-icon-btn" data-ilc-zoom-reset="1" aria-label="지도 초기화">' + ICONS.reset + "</button>" +
        "</div>" +
        '<div class="ilc-globe-card" data-ilc-card="1">' +
          '<div class="ilc-globe-card-head">' +
            "<div>" +
              '<p class="ilc-globe-card-kicker">LOCAL NEBULA</p>' +
              '<h2 class="ilc-globe-card-title" data-ilc-name-ko="1"></h2>' +
              '<p class="ilc-globe-card-en" data-ilc-name-en="1"></p>' +
            "</div>" +
            '<button type="button" class="ilc-globe-card-close" data-ilc-card-close="1" aria-label="카드 닫기">' + ICONS.close + "</button>" +
          "</div>" +
          '<button type="button" class="ilc-globe-map-btn" data-ilc-map-toggle="1">' + ICONS.expand + "<span data-ilc-map-label=\"1\">지형 펼치기</span></button>" +
        "</div>" +
      "</div>";

    return {
      space: root.querySelector("[data-ilc-space]"),
      stage: root.querySelector("[data-ilc-stage]"),
      flat: root.querySelector("[data-ilc-flat]"),
      flatCanvas: root.querySelector("[data-ilc-flat-canvas]"),
      closeBtn: root.querySelector("[data-ilc-close]"),
      searchInput: root.querySelector("[data-ilc-search]"),
      results: root.querySelector("[data-ilc-results]"),
      zoomBar: root.querySelector("[data-ilc-zoom]"),
      zoomIn: root.querySelector("[data-ilc-zoom-in]"),
      zoomOut: root.querySelector("[data-ilc-zoom-out]"),
      zoomReset: root.querySelector("[data-ilc-zoom-reset]"),
      flatClose: root.querySelector("[data-ilc-flat-close]"),
      card: root.querySelector("[data-ilc-card]"),
      mapToggle: root.querySelector("[data-ilc-map-toggle]"),
      mapLabel: root.querySelector("[data-ilc-map-label]"),
      cardClose: root.querySelector("[data-ilc-card-close]"),
      nameKo: root.querySelector("[data-ilc-name-ko]"),
      nameEn: root.querySelector("[data-ilc-name-en]")
    };
  }

  function includesText(haystack, needle) {
    return String(haystack || "").toLowerCase().indexOf(needle) !== -1;
  }

  function searchCatalog(query, countryIndex) {
    var q = String(query || "").trim().toLowerCase();
    if (!q) return [];
    var out = [];
    var list = (countryIndex && countryIndex.list) || [];
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      var matched = includesText(item.nameKo, q) || includesText(item.nameEn, q) || includesText(item.isoA2, q);
      if (!matched && item.aliases) {
        for (var a = 0; a < item.aliases.length; a++) {
          if (includesText(item.aliases[a], q)) {
            matched = true;
            break;
          }
        }
      }
      if (matched) out.push(item);
      if (out.length >= 8) break;
    }
    return out;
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

  function unwrapPolygons(polygons, refLng) {
    var result = [];
    for (var p = 0; p < polygons.length; p++) {
      var rings = polygons[p] || [];
      var nextPoly = [];
      for (var r = 0; r < rings.length; r++) {
        var ring = rings[r] || [];
        var nextRing = [];
        var prev = null;
        for (var i = 0; i < ring.length; i++) {
          var lng = Number(ring[i][0]);
          var lat = Number(ring[i][1]);
          var unwrapped = prev == null ? unwrapLng(lng, refLng) : unwrapLng(lng, prev);
          nextRing.push([unwrapped, lat]);
          prev = unwrapped;
        }
        nextPoly.push(nextRing);
      }
      result.push(nextPoly);
    }
    return result;
  }

  function polygonsBBox(polygons) {
    var minLng = Infinity;
    var maxLng = -Infinity;
    var minLat = Infinity;
    var maxLat = -Infinity;
    for (var p = 0; p < polygons.length; p++) {
      var rings = polygons[p] || [];
      for (var r = 0; r < rings.length; r++) {
        var ring = rings[r] || [];
        for (var i = 0; i < ring.length; i++) {
          var lng = ring[i][0];
          var lat = ring[i][1];
          if (lng < minLng) minLng = lng;
          if (lng > maxLng) maxLng = lng;
          if (lat < minLat) minLat = lat;
          if (lat > maxLat) maxLat = lat;
        }
      }
    }
    if (!isFinite(minLng)) return null;
    return { minLng: minLng, maxLng: maxLng, minLat: minLat, maxLat: maxLat };
  }

  function loadCachedImage(url) {
    return new Promise(function (resolve) {
      if (!url) {
        resolve(null);
        return;
      }
      var img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = function () { resolve(null); };
      img.src = url;
    });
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
    var polygonCodes = {};
    var hoveredCode = "";
    var lastTap = false;
    var pointerStart = null;
    var lastGlobePointer = null;
    var lastGlobeTap = null;
    var singleTapTimer = null;
    var previewCountryCode = "";
    var pinTapHandled = false;
    var isMapExpanded = false;
    var expandRequestCode = "";
    var resizeObserver = null;
    var globe = null;
    var freeRotate = null;
    var textureImage = null;
    var textureImagePromise = null;
    var flatTimer = null;
    var flatVisibleTimer = null;
    var flatHit = null;
    var flatZoom = FLAT_ZOOM_MIN;
    var flatPanX = 0;
    var flatPanY = 0;
    var flatRaf = 0;
    var flatPointers = {};
    var flatGesture = null;
    var flatLastTap = null;

    var state = {
      highlightedCountries: Array.isArray(opts.highlightedCountries) ? opts.highlightedCountries.slice() : [],
      countrySummaries: opts.countrySummaries || {},
      pins: Array.isArray(opts.pins) ? opts.pins.slice() : [],
      selectedCountryCode: opts.selectedCountryCode || null,
      isMapExpanded: false,
      satelliteTextureUrl: opts.satelliteTextureUrl || DEFAULT_TEXTURE,
      countriesGeoJsonUrl: opts.countriesGeoJsonUrl || DEFAULT_GEOJSON,
      microstatesGeoJsonUrl: opts.microstatesGeoJsonUrl || DEFAULT_MICRO_GEOJSON,
      onSelectCountry: typeof opts.onSelectCountry === "function" ? opts.onSelectCountry : function () {},
      onSelectPin: typeof opts.onSelectPin === "function" ? opts.onSelectPin : function () {},
      onClose: typeof opts.onClose === "function" ? opts.onClose : function () {}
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
      if (ui.mapLabel) ui.mapLabel.textContent = isMapExpanded ? "지구본 보기" : "지형 펼치기";
      if (ui.mapToggle) {
        ui.mapToggle.setAttribute("aria-label", isMapExpanded ? "지구본 보기" : "지형 펼치기");
        ui.mapToggle.innerHTML = (isMapExpanded ? ICONS.globe : ICONS.expand) + '<span data-ilc-map-label="1">' + (isMapExpanded ? "지구본 보기" : "지형 펼치기") + "</span>";
        ui.mapLabel = ui.mapToggle.querySelector("[data-ilc-map-label]");
      }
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
          if (code && code === selected) return "rgba(52, 211, 153, 0.28)";
          if (code && highlights[code]) return "rgba(34, 197, 94, 0.16)";
          if (code && code === hoveredCode) return "rgba(226, 232, 240, 0.08)";
          return "rgba(255, 255, 255, 0.015)";
        })
        .polygonStrokeColor(function (feat) {
          var code = countryCodeOf(feat);
          if (code && code === selected) return "rgba(52, 211, 153, 0.98)";
          if (code && highlights[code]) return "rgba(74, 222, 128, 0.62)";
          if (code && code === hoveredCode) return "rgba(226, 232, 240, 0.72)";
          return "rgba(214, 222, 230, 0.42)";
        })
        .polygonSideColor(function (feat) {
          var code = countryCodeOf(feat);
          return code && code === selected ? "rgba(34, 197, 94, 0.22)" : "rgba(0, 0, 0, 0)";
        })
        .polygonAltitude(function (feat) {
          var code = countryCodeOf(feat);
          if (isMicroCode(code)) return code && code === selected ? 0.016 : 0.0065;
          return code && code === selected ? 0.014 : 0.005;
        });
      var nextPolygons = microOutlinesVisible ? zoomedPolygonFeatures : basePolygonFeatures;
      if (globe.polygonsData() !== nextPolygons) {
        globe.polygonsData(nextPolygons);
      }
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
    }

    function resize() {
      if (destroyed) return;
      var width = container.clientWidth || global.innerWidth || 320;
      var height = container.clientHeight || global.innerHeight || 480;
      drawSpaceBackground(ui.space, width, height);
      if (!globe) return;
      globe.width(width).height(height);
      applyPixelRatio();
      if (ui.flat.classList.contains("is-open") && state.selectedCountryCode) {
        drawFlatCountry(state.selectedCountryCode);
      }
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

    function polygonCentroid(polygon) {
      var ring = (polygon && polygon[0]) || [];
      if (!ring.length) return { lng: 0, lat: 0 };
      var lng = 0;
      var lat = 0;
      for (var i = 0; i < ring.length; i++) {
        lng += ring[i][0];
        lat += ring[i][1];
      }
      return { lng: lng / ring.length, lat: lat / ring.length };
    }

    function keepPrimaryPolygons(polygons) {
      if (!polygons.length) return polygons;
      var best = 0;
      var bestArea = -1;
      for (var i = 0; i < polygons.length; i++) {
        var area = ringArea(polygons[i][0] || []);
        if (area > bestArea) {
          bestArea = area;
          best = i;
        }
      }
      var primary = polygons[best];
      var primaryBox = polygonsBBox([primary]);
      var primaryCenter = polygonCentroid(primary);
      var span = primaryBox ? Math.max(primaryBox.maxLng - primaryBox.minLng, primaryBox.maxLat - primaryBox.minLat) : 8;
      var keepDist = Math.max(22, span * 3.2);
      var kept = [];
      for (var p = 0; p < polygons.length; p++) {
        var center = polygonCentroid(polygons[p]);
        var dx = center.lng - primaryCenter.lng;
        var dy = center.lat - primaryCenter.lat;
        if ((dx * dx + dy * dy) <= (keepDist * keepDist)) kept.push(polygons[p]);
      }
      return kept.length ? kept : polygons;
    }

    function polygonsForCode(code, refLng) {
      var matched = featuresForCode(code);
      var polygons = [];
      for (var i = 0; i < matched.length; i++) {
        polygons = polygons.concat(geometryPolygons(matched[i].geometry));
      }
      return keepPrimaryPolygons(unwrapPolygons(polygons, refLng));
    }

    function pinsForCode(code) {
      var want = normalizeCode(code);
      var list = [];
      var source = allPins();
      for (var i = 0; i < source.length; i++) {
        if (normalizeCode(source[i].countryCode) === want) list.push(source[i]);
      }
      return list;
    }

    function ensureTextureImage() {
      if (textureImage && textureImage.naturalWidth) return Promise.resolve(textureImage);
      if (textureImagePromise) return textureImagePromise;
      if (!state.satelliteTextureUrl) return Promise.resolve(null);
      textureImagePromise = loadCachedImage(state.satelliteTextureUrl).then(function (img) {
        textureImage = img;
        return img;
      });
      return textureImagePromise;
    }

    function clearFlatTimers() {
      if (flatTimer) {
        clearTimeout(flatTimer);
        flatTimer = null;
      }
      if (flatVisibleTimer) {
        clearTimeout(flatVisibleTimer);
        flatVisibleTimer = null;
      }
    }

    function setGlobeControlsEnabled(enabled) {
      if (!globe || !globe.controls) return;
      var controls = globe.controls();
      if (controls) controls.enabled = !!enabled;
      if (!enabled && freeRotate) freeRotate.stop();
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
      var flight = null;
      var orbitUpdate = controls.update;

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
        if (dx) {
          east.crossVectors(north, view);
          if (east.lengthSq() > 1e-6) {
            right.crossVectors(camera.up, view);
            facing = right.dot(east) < 0 ? -1 : 1;
          }
          turn.setFromAxisAngle(north, -dx * scale * facing);
          camera.position.applyQuaternion(turn);
          camera.up.applyQuaternion(turn);
          orthogonalize();
        }
        if (dy) {
          right.crossVectors(camera.up, view).normalize();
          turn.setFromAxisAngle(right, -dy * scale);
          camera.position.applyQuaternion(turn);
          camera.up.applyQuaternion(turn);
          orthogonalize();
        }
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
      }

      function stop() {
        pointers = {};
        pointerCount = 0;
        dragId = null;
        pendingX = 0;
        pendingY = 0;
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
        fly: function (resetNorth, duration) {
          pendingX = 0;
          pendingY = 0;
          followView();
          flight = resetNorth ? { roll: currentRoll(), start: Date.now(), duration: duration } : null;
        },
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

    function resetFlatView() {
      flatZoom = FLAT_ZOOM_MIN;
      flatPanX = 0;
      flatPanY = 0;
    }

    function cancelFlatRedraw() {
      if (flatRaf) {
        global.cancelAnimationFrame(flatRaf);
        flatRaf = 0;
      }
    }

    function requestFlatRedraw() {
      if (flatRaf || destroyed) return;
      flatRaf = global.requestAnimationFrame(function () {
        flatRaf = 0;
        if (!destroyed && state.selectedCountryCode && ui.flat.classList.contains("is-open")) {
          drawFlatCountry(state.selectedCountryCode);
        }
      });
    }

    function clampFlatView() {
      if (flatZoom <= FLAT_ZOOM_MIN + 0.001) {
        flatZoom = FLAT_ZOOM_MIN;
        flatPanX = 0;
        flatPanY = 0;
        return;
      }
      if (!flatHit || !flatHit.bounds) return;
      var margin = 24;
      var cx = flatHit.cx;
      var cy = flatHit.cy;
      var viewW = flatHit.cssW;
      var viewH = flatHit.cssH;
      var b = flatHit.bounds;
      var minPanX = margin - cx - (b.maxX - cx) * flatZoom;
      var maxPanX = viewW - margin - cx - (b.minX - cx) * flatZoom;
      var minPanY = margin - cy - (b.maxY - cy) * flatZoom;
      var maxPanY = viewH - margin - cy - (b.minY - cy) * flatZoom;
      if (flatPanX < minPanX) flatPanX = minPanX;
      if (flatPanX > maxPanX) flatPanX = maxPanX;
      if (flatPanY < minPanY) flatPanY = minPanY;
      if (flatPanY > maxPanY) flatPanY = maxPanY;
    }

    function flatBasePoint(cssX, cssY) {
      if (!flatHit) return { x: cssX, y: cssY };
      return {
        x: (cssX - flatPanX - flatHit.cx) / flatZoom + flatHit.cx,
        y: (cssY - flatPanY - flatHit.cy) / flatZoom + flatHit.cy
      };
    }

    function flatScreenPoint(baseX, baseY) {
      if (!flatHit) return { x: baseX, y: baseY };
      return {
        x: (baseX - flatHit.cx) * flatZoom + flatHit.cx + flatPanX,
        y: (baseY - flatHit.cy) * flatZoom + flatHit.cy + flatPanY
      };
    }

    function setFlatZoomAt(nextZoom, cssX, cssY) {
      var zoom = Math.max(FLAT_ZOOM_MIN, Math.min(FLAT_ZOOM_MAX, nextZoom));
      if (!flatHit) {
        flatZoom = zoom;
        clampFlatView();
        requestFlatRedraw();
        return;
      }
      var base = flatBasePoint(cssX, cssY);
      flatZoom = zoom;
      flatPanX = cssX - ((base.x - flatHit.cx) * flatZoom + flatHit.cx);
      flatPanY = cssY - ((base.y - flatHit.cy) * flatZoom + flatHit.cy);
      clampFlatView();
      requestFlatRedraw();
    }

    function closeFlatOverlay() {
      clearFlatTimers();
      cancelFlatRedraw();
      flatHit = null;
      flatPointers = {};
      flatGesture = null;
      flatLastTap = null;
      resetFlatView();
      isMapExpanded = false;
      state.isMapExpanded = false;
      container.classList.remove("is-flat-open");
      ui.flat.classList.remove("is-open");
      ui.flat.classList.remove("is-visible");
      if (ui.zoomBar) ui.zoomBar.classList.remove("is-open");
      if (ui.flatClose) ui.flatClose.classList.remove("is-open");
      setGlobeControlsEnabled(true);
      expandRequestCode = "";
    }

    function addPolygonPath(ctx, polygons, project) {
      ctx.beginPath();
      for (var p = 0; p < polygons.length; p++) {
        var rings = polygons[p] || [];
        for (var r = 0; r < rings.length; r++) {
          var ring = rings[r] || [];
          if (!ring.length) continue;
          var start = project(ring[0][0], ring[0][1]);
          ctx.moveTo(start.x, start.y);
          for (var i = 1; i < ring.length; i++) {
            var pt = project(ring[i][0], ring[i][1]);
            ctx.lineTo(pt.x, pt.y);
          }
          ctx.closePath();
        }
      }
    }

    function buildPolygonPath2D(polygons, project) {
      var path = typeof Path2D === "function" ? new Path2D() : null;
      if (!path) return null;
      for (var p = 0; p < polygons.length; p++) {
        var rings = polygons[p] || [];
        for (var r = 0; r < rings.length; r++) {
          var ring = rings[r] || [];
          if (!ring.length) continue;
          var start = project(ring[0][0], ring[0][1]);
          path.moveTo(start.x, start.y);
          for (var i = 1; i < ring.length; i++) {
            var pt = project(ring[i][0], ring[i][1]);
            path.lineTo(pt.x, pt.y);
          }
          path.closePath();
        }
      }
      return path;
    }

    function drawWrappedTexture(ctx, img, bbox, project, cssW, cssH) {
      if (!img || !img.naturalWidth) return;
      var imgW = img.naturalWidth;
      var imgH = img.naturalHeight;
      var srcY = ((90 - bbox.maxLat) / 180) * imgH;
      var srcH = ((bbox.maxLat - bbox.minLat) / 180) * imgH;
      if (srcH <= 0) return;
      for (var k = -1; k <= 1; k++) {
        var worldMin = -180 + 360 * k;
        var worldMax = 180 + 360 * k;
        var a = Math.max(bbox.minLng, worldMin);
        var b = Math.min(bbox.maxLng, worldMax);
        if (b - a <= 0.0001) continue;
        var srcX = (((a - 360 * k) + 180) / 360) * imgW;
        var srcW = ((b - a) / 360) * imgW;
        var left = project(a, bbox.maxLat);
        var right = project(b, bbox.minLat);
        ctx.drawImage(img, srcX, srcY, srcW, srcH, left.x, left.y, right.x - left.x, right.y - left.y);
      }
    }

    function drawFlatCountry(code) {
      var canvas = ui.flatCanvas;
      if (!canvas) return;
      var country = countryFocus(code);
      var refLng = country.lng;
      var polygons = polygonsForCode(code, refLng);
      var circular = !polygons.length;
      var bbox;
      if (circular) {
        var radius = country.micro ? 0.85 : 1.4;
        bbox = {
          minLng: refLng - radius,
          maxLng: refLng + radius,
          minLat: country.lat - radius,
          maxLat: country.lat + radius
        };
      } else {
        bbox = polygonsBBox(polygons);
        if (!bbox) return;
        var microPad = isMicroCode(code);
        var padLng = microPad ? Math.max(0.00015, (bbox.maxLng - bbox.minLng) * 0.22) : Math.max(0.35, (bbox.maxLng - bbox.minLng) * 0.08);
        var padLat = microPad ? Math.max(0.00012, (bbox.maxLat - bbox.minLat) * 0.22) : Math.max(0.25, (bbox.maxLat - bbox.minLat) * 0.08);
        bbox.minLng -= padLng;
        bbox.maxLng += padLng;
        bbox.minLat = Math.max(-85, bbox.minLat - padLat);
        bbox.maxLat = Math.min(85, bbox.maxLat + padLat);
      }

      var midLat = (bbox.minLat + bbox.maxLat) / 2;
      var cosLat = Math.max(0.18, Math.cos(midLat * Math.PI / 180));
      var minSpan = isMicroCode(code) && !circular ? 0.0008 : 0.2;
      var lngSpan = Math.max(minSpan, (bbox.maxLng - bbox.minLng) * cosLat);
      var latSpan = Math.max(minSpan, bbox.maxLat - bbox.minLat);
      var viewW = Math.max(1, container.clientWidth || global.innerWidth || 320);
      var viewH = Math.max(1, container.clientHeight || global.innerHeight || 480);
      var safeTop = 64;
      var safeBottom = 208;
      var maxW = Math.max(160, Math.min(viewW * 0.62, viewW * 0.65));
      var maxH = Math.max(140, Math.min(viewH * 0.52, viewH - safeTop - safeBottom - 28));
      var scale = Math.min(maxW / lngSpan, maxH / latSpan);
      var fitW = Math.max(1, lngSpan * scale);
      var fitH = Math.max(1, latSpan * scale);
      var cx = viewW / 2;
      var cy = safeTop + (viewH - safeTop - safeBottom) / 2;
      var fitLeft = cx - fitW / 2;
      var fitTop = cy - fitH / 2;
      var dpr = pixelRatio();
      canvas.style.width = "100%";
      canvas.style.height = "100%";
      canvas.width = Math.max(1, Math.round(viewW * dpr));
      canvas.height = Math.max(1, Math.round(viewH * dpr));
      if (!flatHit) flatHit = { cssW: viewW, cssH: viewH, cx: cx, cy: cy };
      else {
        flatHit.cssW = viewW;
        flatHit.cssH = viewH;
        flatHit.cx = cx;
        flatHit.cy = cy;
      }
      clampFlatView();
      var ctx = canvas.getContext("2d");
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, viewW, viewH);

      function project(lng, lat) {
        return {
          x: fitLeft + ((unwrapLng(lng, refLng) - bbox.minLng) * cosLat / lngSpan) * fitW,
          y: fitTop + ((bbox.maxLat - lat) / latSpan) * fitH
        };
      }

      var pins = pinsForCode(code);
      var pinHits = [];
      for (var pi = 0; pi < pins.length; pi++) {
        var basePin = project(pins[pi].lng, pins[pi].lat);
        pinHits.push({ pin: pins[pi], x: basePin.x, y: basePin.y });
      }

      ctx.save();
      ctx.translate(cx + flatPanX, cy + flatPanY);
      ctx.scale(flatZoom, flatZoom);
      ctx.translate(-cx, -cy);

      var microSilhouette = isMicroCode(code) && !circular;
      ctx.save();
      if (circular) {
        var center = project(refLng, country.lat);
        var rx = (Math.min(bbox.maxLng - bbox.minLng, bbox.maxLat - bbox.minLat) * 0.42 * cosLat / lngSpan) * fitW;
        var ry = (Math.min(bbox.maxLng - bbox.minLng, bbox.maxLat - bbox.minLat) * 0.42 / latSpan) * fitH;
        var radiusPx = Math.min(rx, ry);
        ctx.beginPath();
        ctx.arc(center.x, center.y, radiusPx, 0, Math.PI * 2);
        ctx.clip();
        flatHit = {
          type: "circle",
          x: center.x,
          y: center.y,
          r: radiusPx,
          cssW: viewW,
          cssH: viewH,
          cx: cx,
          cy: cy,
          bounds: { minX: center.x - radiusPx, maxX: center.x + radiusPx, minY: center.y - radiusPx, maxY: center.y + radiusPx },
          pins: pinHits
        };
      } else {
        addPolygonPath(ctx, polygons, project);
        if (!microSilhouette) ctx.clip("evenodd");
        var polyBox = polygonsBBox(polygons);
        var tl = project(polyBox.minLng, polyBox.maxLat);
        var br = project(polyBox.maxLng, polyBox.minLat);
        flatHit = {
          type: "path",
          path: buildPolygonPath2D(polygons, project),
          polygons: polygons,
          project: project,
          cssW: viewW,
          cssH: viewH,
          cx: cx,
          cy: cy,
          bounds: { minX: Math.min(tl.x, br.x), maxX: Math.max(tl.x, br.x), minY: Math.min(tl.y, br.y), maxY: Math.max(tl.y, br.y) },
          pins: pinHits
        };
      }

      if (microSilhouette) {
        ctx.fillStyle = "rgba(16, 28, 34, 0.92)";
        ctx.fill("evenodd");
      } else if (textureImage && textureImage.naturalWidth) {
        drawWrappedTexture(ctx, textureImage, bbox, project, viewW, viewH);
      } else {
        ctx.fillStyle = FALLBACK_GLOBE;
        ctx.fillRect(fitLeft, fitTop, fitW, fitH);
      }
      ctx.restore();

      ctx.save();
      ctx.strokeStyle = "#34d399";
      ctx.lineWidth = (microSilhouette ? 1.35 : 1.6) / flatZoom;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      if (circular) {
        ctx.beginPath();
        ctx.arc(flatHit.x, flatHit.y, flatHit.r, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        addPolygonPath(ctx, polygons, project);
        ctx.stroke();
      }
      for (var i = 0; i < pinHits.length; i++) {
        ctx.beginPath();
        ctx.fillStyle = pinHits[i].pin.kind === "micro" ? "#34d399" : "#22c55e";
        ctx.arc(pinHits[i].x, pinHits[i].y, 4.2 / flatZoom, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      ctx.restore();
      clampFlatView();
    }

    function openFlatOverlay(code) {
      if (destroyed || !code) return;
      expandRequestCode = normalizeCode(code);
      isMapExpanded = true;
      state.isMapExpanded = true;
      setGlobeControlsEnabled(false);
      container.classList.add("is-flat-open");
      ui.flat.classList.add("is-open");
      ui.flat.classList.remove("is-visible");
      if (ui.zoomBar) ui.zoomBar.classList.add("is-open");
      if (ui.flatClose) ui.flatClose.classList.add("is-open");
      renderCard();
      ensureTextureImage().then(function () {
        if (destroyed || expandRequestCode !== normalizeCode(code)) return;
        if (normalizeCode(state.selectedCountryCode) !== normalizeCode(code)) return;
        resetFlatView();
        drawFlatCountry(code);
        flatVisibleTimer = setTimeout(function () {
          ui.flat.classList.add("is-visible");
        }, 20);
      });
    }

    function clearSingleTapTimer() {
      if (singleTapTimer) {
        clearTimeout(singleTapTimer);
        singleTapTimer = null;
      }
    }

    function clearPendingGlobeTap() {
      clearSingleTapTimer();
      lastGlobeTap = null;
      if (previewCountryCode) {
        previewCountryCode = "";
        refreshPolygons();
      }
    }

    function pointerDistance(a, b) {
      var dx = a.x - b.x;
      var dy = a.y - b.y;
      return Math.sqrt(dx * dx + dy * dy);
    }

    function confirmCountryLocate(code, silent, resetNorth) {
      var next = normalizeCode(code);
      if (!next) return;
      clearSingleTapTimer();
      previewCountryCode = "";
      if (isMapExpanded) closeFlatOverlay();
      state.selectedCountryCode = next;
      state.isMapExpanded = false;
      renderCard();
      refreshPolygons();
      var country = countryFocus(next);
      if (globe) {
        if (freeRotate) freeRotate.fly(!!resetNorth, 700);
        globe.pointOfView({
          lat: country.lat,
          lng: country.lng,
          altitude: isMicroCode(next) ? MICROSTATE_SEARCH_ALTITUDE : COUNTRY_ALTITUDE
        }, 700);
      }
      if (!silent) state.onSelectCountry(next);
    }

    function expandCountryMap(code, silent) {
      var next = normalizeCode(code);
      if (!next) return;
      var changed = normalizeCode(state.selectedCountryCode) !== next;
      clearPendingGlobeTap();
      state.selectedCountryCode = next;
      renderCard();
      refreshPolygons();
      openFlatOverlay(next);
      if (!silent && changed) state.onSelectCountry(next);
    }

    function collapseCountryMap() {
      if (!isMapExpanded && !ui.flat.classList.contains("is-open")) return;
      closeFlatOverlay();
      renderCard();
      refreshPolygons();
    }

    function clearCountrySelection(silent) {
      clearPendingGlobeTap();
      state.selectedCountryCode = null;
      closeFlatOverlay();
      renderCard();
      refreshPolygons();
      if (!silent) state.onSelectCountry(null);
    }

    function handleGlobeCountryTap(code, x, y) {
      var next = normalizeCode(code);
      if (!next || isMapExpanded) return;
      var now = Date.now();
      var point = { x: x, y: y };
      var isDouble = !!(
        lastGlobeTap &&
        lastGlobeTap.code === next &&
        now - lastGlobeTap.time <= GLOBE_DOUBLE_TAP_MS &&
        pointerDistance(lastGlobeTap, point) <= GLOBE_DOUBLE_TAP_PX
      );
      previewCountryCode = next;
      refreshPolygons();
      if (isDouble) {
        expandCountryMap(next, false);
        return;
      }
      clearSingleTapTimer();
      lastGlobeTap = { code: next, time: now, x: x, y: y };
      singleTapTimer = setTimeout(function () {
        singleTapTimer = null;
        previewCountryCode = "";
        confirmCountryLocate(next, false);
      }, GLOBE_SINGLE_TAP_MS);
    }

    function handleGlobeOceanTap() {
      if (isMapExpanded) return;
      var hadSelection = !!state.selectedCountryCode;
      clearPendingGlobeTap();
      if (hadSelection) clearCountrySelection(false);
    }

    function pointInFlatCountry(cssX, cssY) {
      if (!flatHit) return false;
      if (flatHit.type === "circle") {
        var dx = cssX - flatHit.x;
        var dy = cssY - flatHit.y;
        return (dx * dx + dy * dy) <= (flatHit.r * flatHit.r);
      }
      var ctx = ui.flatCanvas.getContext("2d");
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      var inside = false;
      if (flatHit.path) inside = ctx.isPointInPath(flatHit.path, cssX, cssY, "evenodd");
      else {
        addPolygonPath(ctx, flatHit.polygons, flatHit.project);
        inside = ctx.isPointInPath(cssX, cssY, "evenodd");
      }
      ctx.restore();
      return inside;
    }

    function canvasPointFromEvent(event) {
      var rect = ui.flatCanvas.getBoundingClientRect();
      return {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
        inside: event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom
      };
    }

    function hitFlatPin(cssX, cssY) {
      if (!flatHit || !flatHit.pins) return null;
      var base = flatBasePoint(cssX, cssY);
      var limit = FLAT_PIN_HIT_PX / flatZoom;
      for (var i = 0; i < flatHit.pins.length; i++) {
        var dx = base.x - flatHit.pins[i].x;
        var dy = base.y - flatHit.pins[i].y;
        if ((dx * dx + dy * dy) <= (limit * limit)) return flatHit.pins[i].pin;
      }
      return null;
    }

    var flatDoubleLock = 0;

    function toggleFlatDoubleZoom(cssX, cssY) {
      var now = Date.now();
      if (now - flatDoubleLock < 320) return;
      flatDoubleLock = now;
      if (flatZoom > FLAT_ZOOM_MIN + 0.01) {
        resetFlatView();
        requestFlatRedraw();
      } else {
        setFlatZoomAt(2, cssX, cssY);
      }
    }

    function handleFlatTap(cssX, cssY, insideCanvas) {
      var now = Date.now();
      if (
        flatLastTap &&
        now - flatLastTap.t <= FLAT_DOUBLE_MS &&
        Math.abs(cssX - flatLastTap.x) < 24 &&
        Math.abs(cssY - flatLastTap.y) < 24
      ) {
        flatLastTap = null;
        toggleFlatDoubleZoom(cssX, cssY);
        return;
      }
      flatLastTap = { t: now, x: cssX, y: cssY };
      var pin = insideCanvas ? hitFlatPin(cssX, cssY) : null;
      if (pin) {
        state.onSelectPin(pin);
        return;
      }
      var base = flatBasePoint(cssX, cssY);
      if (!insideCanvas || !pointInFlatCountry(base.x, base.y)) {
        collapseCountryMap();
      }
    }

    function pointerCount() {
      var n = 0;
      for (var key in flatPointers) {
        if (Object.prototype.hasOwnProperty.call(flatPointers, key)) n++;
      }
      return n;
    }

    function pointerList() {
      var list = [];
      for (var key in flatPointers) {
        if (Object.prototype.hasOwnProperty.call(flatPointers, key)) list.push(flatPointers[key]);
      }
      return list;
    }

    function onFlatPointerDown(event) {
      if (!ui.flat.classList.contains("is-open")) return;
      event.preventDefault();
      ui.flat.setPointerCapture && ui.flat.setPointerCapture(event.pointerId);
      flatPointers[event.pointerId] = { x: event.clientX, y: event.clientY };
      var pts = pointerList();
      if (pts.length === 1) {
        flatGesture = {
          mode: "pan",
          x: event.clientX,
          y: event.clientY,
          panX: flatPanX,
          panY: flatPanY,
          dragged: false,
          t: Date.now()
        };
      } else if (pts.length >= 2) {
        var dx = pts[0].x - pts[1].x;
        var dy = pts[0].y - pts[1].y;
        flatGesture = {
          mode: "pinch",
          dist: Math.max(1, Math.sqrt(dx * dx + dy * dy)),
          zoom: flatZoom,
          cx: (pts[0].x + pts[1].x) / 2,
          cy: (pts[0].y + pts[1].y) / 2,
          dragged: true
        };
      }
    }

    function onFlatPointerMove(event) {
      if (!flatPointers[event.pointerId] || !flatGesture) return;
      event.preventDefault();
      flatPointers[event.pointerId] = { x: event.clientX, y: event.clientY };
      var pts = pointerList();
      if (flatGesture.mode === "pinch" && pts.length >= 2) {
        var dx = pts[0].x - pts[1].x;
        var dy = pts[0].y - pts[1].y;
        var dist = Math.max(1, Math.sqrt(dx * dx + dy * dy));
        var rect = ui.flatCanvas.getBoundingClientRect();
        var cx = (pts[0].x + pts[1].x) / 2 - rect.left;
        var cy = (pts[0].y + pts[1].y) / 2 - rect.top;
        setFlatZoomAt(flatGesture.zoom * (dist / flatGesture.dist), cx, cy);
        return;
      }
      if (flatGesture.mode === "pan" && pts.length === 1) {
        var mx = event.clientX - flatGesture.x;
        var my = event.clientY - flatGesture.y;
        if ((mx * mx + my * my) > (FLAT_DRAG_PX * FLAT_DRAG_PX)) flatGesture.dragged = true;
        if (flatGesture.dragged && flatZoom > FLAT_ZOOM_MIN + 0.01) {
          flatPanX = flatGesture.panX + mx;
          flatPanY = flatGesture.panY + my;
          clampFlatView();
          requestFlatRedraw();
        }
      }
    }

    function onFlatPointerUp(event) {
      if (!flatPointers[event.pointerId]) return;
      event.preventDefault();
      var wasDrag = flatGesture && flatGesture.dragged;
      var start = flatGesture;
      delete flatPointers[event.pointerId];
      if (pointerCount() === 0) {
        if (!wasDrag && start && start.mode === "pan") {
          var pt = canvasPointFromEvent(event);
          handleFlatTap(pt.x, pt.y, pt.inside);
        }
        flatGesture = null;
      } else if (pointerCount() === 1) {
        var remain = pointerList()[0];
        flatGesture = {
          mode: "pan",
          x: remain.x,
          y: remain.y,
          panX: flatPanX,
          panY: flatPanY,
          dragged: true,
          t: Date.now()
        };
      }
    }

    function onFlatWheel(event) {
      if (!ui.flat.classList.contains("is-open")) return;
      event.preventDefault();
      var pt = canvasPointFromEvent(event);
      var factor = event.deltaY < 0 ? 1.12 : 1 / 1.12;
      setFlatZoomAt(flatZoom * factor, pt.inside ? pt.x : (flatHit ? flatHit.cssW / 2 : 0), pt.inside ? pt.y : (flatHit ? flatHit.cssH / 2 : 0));
    }

    function onFlatDoubleClick(event) {
      if (!ui.flat.classList.contains("is-open")) return;
      event.preventDefault();
      var pt = canvasPointFromEvent(event);
      toggleFlatDoubleZoom(pt.inside ? pt.x : (flatHit ? flatHit.cssW / 2 : 0), pt.inside ? pt.y : (flatHit ? flatHit.cssH / 2 : 0));
    }

    function onZoomIn() {
      if (!flatHit) return;
      setFlatZoomAt(flatZoom * 1.35, flatHit.cx, flatHit.cy);
    }

    function onZoomOut() {
      if (!flatHit) return;
      setFlatZoomAt(flatZoom / 1.35, flatHit.cx, flatHit.cy);
    }

    function onZoomReset() {
      resetFlatView();
      requestFlatRedraw();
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
      confirmCountryLocate(country.isoA2, false, true);
    }

    function hideResults() {
      ui.results.classList.remove("is-open");
      ui.results.innerHTML = "";
    }

    function renderResults(items) {
      if (!items.length) {
        hideResults();
        return;
      }
      var html = "";
      for (var i = 0; i < items.length; i++) {
        html +=
          '<button type="button" class="ilc-globe-search-item" data-ilc-code="' + escapeHtml(items[i].isoA2) + '">' +
            "<strong>" + escapeHtml(items[i].nameKo) + "</strong>" +
            "<span>" + escapeHtml(items[i].nameEn) + " · " + escapeHtml(items[i].isoA2) + "</span>" +
          "</button>";
      }
      ui.results.innerHTML = html;
      ui.results.classList.add("is-open");
    }

    function onSearchInput() {
      renderResults(searchCatalog(ui.searchInput.value, countryIndex));
    }

    function onSearchKey(event) {
      if (event.key === "Enter") {
        var first = searchCatalog(ui.searchInput.value, countryIndex)[0];
        if (first) {
          ui.searchInput.value = first.nameKo;
          hideResults();
          focusCountry(first.isoA2);
        }
      } else if (event.key === "Escape") {
        hideResults();
      }
    }

    function onResultsClick(event) {
      var btn = event.target.closest ? event.target.closest("[data-ilc-code]") : null;
      if (!btn) return;
      var code = btn.getAttribute("data-ilc-code");
      var country = lookupCountry(code);
      if (!country) return;
      ui.searchInput.value = country.nameKo;
      hideResults();
      focusCountry(code);
    }

    function onCloseClick() {
      state.onClose();
    }

    function onCardClose() {
      clearCountrySelection(false);
    }

    function onMapToggle() {
      if (!state.selectedCountryCode) return;
      if (isMapExpanded) collapseCountryMap();
      else expandCountryMap(state.selectedCountryCode, true);
    }

    function onFlatClose() {
      collapseCountryMap();
    }

    function pointerPos(event) {
      var point = event.changedTouches ? event.changedTouches[0] : event;
      return { x: point.clientX, y: point.clientY, t: Date.now() };
    }

    function onPointerDown(event) {
      if (event.target && event.target.closest && (event.target.closest(".ilc-globe-ui") || event.target.closest(".ilc-globe-flat"))) {
        pointerStart = null;
        lastTap = false;
        return;
      }
      pointerStart = pointerPos(event);
      lastTap = false;
      pinTapHandled = false;
    }

    function onPointerMove(event) {
      if (!pointerStart) return;
      var now = pointerPos(event);
      var dx = now.x - pointerStart.x;
      var dy = now.y - pointerStart.y;
      if ((dx * dx + dy * dy) >= (GLOBE_TAP_DRAG_PX * GLOBE_TAP_DRAG_PX)) {
        pointerStart.dragged = true;
        clearPendingGlobeTap();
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
      lastGlobePointer = { x: now.x, y: now.y };
      if (moved) clearPendingGlobeTap();
      pointerStart = null;
    }

    function bindUi() {
      ui.closeBtn.addEventListener("click", onCloseClick);
      ui.cardClose.addEventListener("click", onCardClose);
      if (ui.mapToggle) ui.mapToggle.addEventListener("click", onMapToggle);
      if (ui.flatClose) ui.flatClose.addEventListener("click", onFlatClose);
      ui.searchInput.addEventListener("input", onSearchInput);
      ui.searchInput.addEventListener("keydown", onSearchKey);
      ui.results.addEventListener("click", onResultsClick);
      ui.flat.addEventListener("pointerdown", onFlatPointerDown);
      ui.flat.addEventListener("pointermove", onFlatPointerMove);
      ui.flat.addEventListener("pointerup", onFlatPointerUp);
      ui.flat.addEventListener("pointercancel", onFlatPointerUp);
      ui.flat.addEventListener("wheel", onFlatWheel, { passive: false });
      ui.flat.addEventListener("dblclick", onFlatDoubleClick);
      ui.zoomIn.addEventListener("click", onZoomIn);
      ui.zoomOut.addEventListener("click", onZoomOut);
      ui.zoomReset.addEventListener("click", onZoomReset);
      container.addEventListener("pointerdown", onPointerDown, true);
      container.addEventListener("pointermove", onPointerMove, true);
      container.addEventListener("pointerup", onPointerUp, true);
      container.addEventListener("pointercancel", onPointerUp, true);
    }

    function unbindUi() {
      ui.closeBtn.removeEventListener("click", onCloseClick);
      ui.cardClose.removeEventListener("click", onCardClose);
      if (ui.mapToggle) ui.mapToggle.removeEventListener("click", onMapToggle);
      if (ui.flatClose) ui.flatClose.removeEventListener("click", onFlatClose);
      ui.searchInput.removeEventListener("input", onSearchInput);
      ui.searchInput.removeEventListener("keydown", onSearchKey);
      ui.results.removeEventListener("click", onResultsClick);
      ui.flat.removeEventListener("pointerdown", onFlatPointerDown);
      ui.flat.removeEventListener("pointermove", onFlatPointerMove);
      ui.flat.removeEventListener("pointerup", onFlatPointerUp);
      ui.flat.removeEventListener("pointercancel", onFlatPointerUp);
      ui.flat.removeEventListener("wheel", onFlatWheel);
      ui.flat.removeEventListener("dblclick", onFlatDoubleClick);
      ui.zoomIn.removeEventListener("click", onZoomIn);
      ui.zoomOut.removeEventListener("click", onZoomOut);
      ui.zoomReset.removeEventListener("click", onZoomReset);
      container.removeEventListener("pointerdown", onPointerDown, true);
      container.removeEventListener("pointermove", onPointerMove, true);
      container.removeEventListener("pointerup", onPointerUp, true);
      container.removeEventListener("pointercancel", onPointerUp, true);
    }

    function setupGlobe(textureOk) {
      var GlobeCtor = global.Globe;
      globe = new GlobeCtor(ui.stage);
      globe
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

      var controls = globe.controls();
      if (controls) {
        controls.autoRotate = false;
        controls.enablePan = false;
      }

      globe.onPolygonClick(function (polygon) {
        if (!lastTap || pinTapHandled) return;
        var code = countryCodeOf(polygon);
        var point = lastGlobePointer || { x: 0, y: 0 };
        if (code) handleGlobeCountryTap(code, point.x, point.y);
      });

      globe.onPointClick(function (pin) {
        if (!lastTap) return;
        if (!pin) return;
        pinTapHandled = true;
        state.onSelectPin(pin);
        if (pin.countryCode) {
          var point = lastGlobePointer || { x: 0, y: 0 };
          handleGlobeCountryTap(pin.countryCode, point.x, point.y);
        }
      });

      globe.onGlobeClick(function () {
        if (!lastTap || pinTapHandled) return;
        handleGlobeOceanTap();
      });

      if (!isCoarsePointer()) {
        globe.onPolygonHover(function (polygon) {
          hoveredCode = polygon ? countryCodeOf(polygon) : "";
          refreshPolygons();
        });
      }

      globe.pointOfView({ lat: 22, lng: 18, altitude: FOCUS_ALTITUDE }, 0);
      if (controls && typeof globe.camera === "function") {
        controls.update();
        freeRotate = createFreeRotate(controls);
      }
      globe.onZoom(function (pov) {
        syncMicroOutlineVisibility(pov);
      });
      applyPixelRatio();
      resize();
      syncMicroOutlineVisibility();
      refreshPolygons();
      refreshPoints();
      renderCard();
      if (textureOk) ensureTextureImage();
      if (state.selectedCountryCode) confirmCountryLocate(state.selectedCountryCode, true);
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

    Promise.all([
      probeTexture(state.satelliteTextureUrl),
      loadGeoJson(state.countriesGeoJsonUrl),
      loadGeoJson(state.microstatesGeoJsonUrl)
    ]).then(function (result) {
      if (destroyed) return;
      if (result[0]) state.satelliteTextureUrl = result[0];
      ingestGeoJson(result[1]);
      ingestMicroGeoJson(result[2]);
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
          if (ui.flat.classList.contains("is-open") && state.selectedCountryCode) {
            drawFlatCountry(state.selectedCountryCode);
          }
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
      resize: resize,
      destroy: function () {
        if (destroyed) return;
        destroyed = true;
        clearPendingGlobeTap();
        closeFlatOverlay();
        cancelFlatRedraw();
        textureImage = null;
        textureImagePromise = null;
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
