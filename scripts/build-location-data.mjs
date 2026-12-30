// Builds the worldwide country list and Korean city names used for the connection location.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const write = (file, data) => fs.writeFileSync(path.join(root, file), JSON.stringify(data) + "\n");

const nodes = JSON.parse(read("public/data/global-internet-nodes.json"));
const existing = JSON.parse(read("src/data/country-centroids.json"));
const features = JSON.parse(read("public/data/countries-110m.geojson")).features;
const raw = read("scripts/raw/cities15000.txt")
  .split("\n")
  .map((line) => line.split("\t"))
  .filter((row) => row.length > 17)
  .map((row) => ({
    names: [row[1], row[2]],
    alternates: row[3] ? row[3].split(",") : [],
    lat: Number(row[4]),
    lng: Number(row[5]),
    feature: row[7],
    code: row[8],
    population: Number(row[14]) || 0,
    tz: row[17].trim()
  }))
  .sort((a, b) => b.population - a.population);

const HANGUL = /[\uAC00-\uD7A3]/;
const round = (value) => Math.round(value * 100) / 100;

// Must match cityKey in src/lib/server/location.ts.
function cityKey(code, name) {
  let text = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  text = text.replace(/^city of /, "").replace(/[\s-]+city$/, "");
  if (code === "KR") text = text.replace(/[\s-]+(si|gun|gu|eup|shi)$/, "");
  return text.replace(/[^a-z0-9]/g, "");
}

// Countries
const NAME_FIXES = {
  CG: "콩고공화국",
  PS: "팔레스타인",
  CF: "중앙아프리카공화국",
  SJ: "스발바르 얀마옌 제도",
  WF: "왈리스 푸투나"
};
const countries = new Map(existing.map((c) => [c.isoA2, { ...c }]));
const labelPoints = new Map();
for (const { properties: p } of features) {
  const code = /^[A-Z]{2}$/.test(p.ISO_A2) ? p.ISO_A2 : p.ISO_A2_EH;
  if (/^[A-Z]{2}$/.test(code)) labelPoints.set(code, { lat: p.LABEL_Y, lng: p.LABEL_X });
}
for (const node of [...nodes].sort((a, b) => b.weight - a.weight)) {
  if (countries.has(node.isoA2)) continue;
  const point = labelPoints.get(node.isoA2) || node;
  countries.set(node.isoA2, {
    isoA2: node.isoA2,
    nameKo: NAME_FIXES[node.isoA2] || node.countryKo,
    nameEn: node.countryEn,
    lat: round(point.lat),
    lng: round(point.lng),
    gridDeg: 0.5
  });
}
const EXTRA = [
  ["SX", "신트마르턴", "Sint Maarten", 18.03, -63.05],
  ["IO", "영국령 인도양 지역", "British Indian Ocean Territory", -7.31, 72.41],
  ["TK", "토켈라우", "Tokelau", -9.2, -171.85],
  ["AQ", "남극", "Antarctica", -77.85, 166.67]
];
for (const [isoA2, nameKo, nameEn, lat, lng] of EXTRA) {
  if (!countries.has(isoA2)) countries.set(isoA2, { isoA2, nameKo, nameEn, lat, lng, gridDeg: 0.5 });
}

// Time zones
const zoneCounts = new Map();
const countZone = (tz, code) => {
  if (!tz || !countries.has(code)) return;
  const counts = zoneCounts.get(tz) || new Map();
  counts.set(code, (counts.get(code) || 0) + 1);
  zoneCounts.set(tz, counts);
};
for (const city of raw) countZone(city.tz, city.code);
for (const node of nodes) countZone(node.tz, node.isoA2);
const zones = {};
for (const [tz, counts] of zoneCounts) zones[tz] = [...counts].sort((a, b) => b[1] - a[1])[0][0];
Object.assign(zones, {
  "Asia/Singapore": "SG",
  "Europe/Malta": "MT",
  "Europe/Monaco": "MC",
  "Europe/Vatican": "VA",
  "Europe/Belgrade": "RS",
  "Asia/Calcutta": "IN",
  "Asia/Saigon": "VN",
  "Asia/Katmandu": "NP",
  "Asia/Rangoon": "MM",
  "Europe/Kiev": "UA",
  "America/Buenos_Aires": "AR"
});

// Korean city names
function hangulName(city) {
  const options = city.alternates.map((a) => a.trim()).filter((a) => /^[\uAC00-\uD7A3]{2,}$/.test(a));
  if (!options.length) return "";
  // Prefer a base name that also appears with an administrative suffix.
  const withSuffix = options.find((o) => options.some((p) => p !== o && p.startsWith(o) && /(시|군|구)$/.test(p)));
  return withSuffix || options.sort((a, b) => a.length - b.length)[0];
}

function tidy(code, name) {
  return code === "KR" && name.length > 2 ? name.replace(/(특별자치시|특별시|광역시|시|군)$/, "") : name;
}

const KR_EXTRA =
  "siheung=시흥 gwacheon=과천 dongducheon=동두천 jecheon=제천 gyeryong=계룡 seogwipo=서귀포 muan=무안 " +
  "buan=부안 gimje=김제 yeongcheon=영천 yeongwol=영월 samcheok=삼척 taebaek=태백 dangjin=당진 jeungpyeong=증평 " +
  "gurye=구례 gunwi=군위 geumsan=금산 gochang=고창 jangsu=장수 jincheon=진천 hongcheon=홍천 eumseong=음성 " +
  "danyang=단양 boeun=보은 seocheon=서천 cheongyang=청양 taean=태안 goheung=고흥 gangjin=강진 yeongam=영암 " +
  "hampyeong=함평 wando=완도 jindo=진도 uiseong=의성 yeongyang=영양 yeongdeok=영덕 cheongdo=청도 goryeong=고령 " +
  "seongju=성주 chilgok=칠곡 bonghwa=봉화 uljin=울진 ulleung=울릉 uiryeong=의령 haman=함안 namhae=남해 " +
  "sancheong=산청 hamyang=함양 geochang=거창 hapcheon=합천 hoengseong=횡성 pyeongchang=평창 jeongseon=정선 " +
  "inje=인제 yeoncheon=연천 ongjin=옹진 ganghwa=강화 dalseong=달성 ulju=울주 munsan=문산 ilsan=일산 " +
  "bundang=분당 jinhae=진해 chonan=천안 taejon=대전 taegu=대구 pusan=부산 inchon=인천 kwangju=광주 " +
  "chongju=청주 chonju=전주 cheju=제주 kwangyang=광양 kimhae=김해 chinju=진주 " +
  "gangnam=강남 gangdong=강동 gangbuk=강북 gangseo=강서 gwanak=관악 gwangjin=광진 guro=구로 geumcheon=금천 " +
  "nowon=노원 dobong=도봉 dongdaemun=동대문 dongjak=동작 mapo=마포 seodaemun=서대문 seocho=서초 " +
  "seongdong=성동 seongbuk=성북 songpa=송파 yangcheon=양천 yeongdeungpo=영등포 yongsan=용산 " +
  "eunpyeong=은평 jongno=종로 jungnang=중랑 haeundae=해운대 yeonsu=연수 yuseong=유성";

const ALIASES = {
  US: { newyorkcity: "newyork", nyc: "newyork", washingtondc: "washington" },
  VN: { saigon: "hochiminh" },
  IN: { bangalore: "bengaluru", bombay: "mumbai" },
  MO: { macao: "macau" }
};

const cities = {};
function add(code, name, ko) {
  const key = cityKey(code, name);
  if (!key || !ko) return;
  const table = (cities[code] ||= {});
  if (!table[key]) table[key] = tidy(code, ko);
}

for (const pair of KR_EXTRA.split(" ")) {
  const [en, ko] = pair.split("=");
  add("KR", en, ko);
}
const known = nodes.filter((n) => HANGUL.test(n.nameKo || "")).sort((a, b) => b.weight - a.weight);
for (const node of known) add(node.isoA2, node.nameEn, node.nameKo);

const named = [];
for (const city of raw) {
  const near = known.find(
    (n) => n.isoA2 === city.code && Math.abs(n.lat - city.lat) < 0.03 && Math.abs(n.lng - city.lng) < 0.03
  );
  const ko = near ? near.nameKo : hangulName(city);
  if (!ko) continue;
  named.push({ city, ko });
  for (const name of city.names) add(city.code, name, ko);
}
for (const [code, table] of Object.entries(ALIASES)) {
  for (const [alias, target] of Object.entries(table)) add(code, alias, cities[code]?.[target]);
}
// Alternate spellings come last so they never override a primary name.
for (const { city, ko } of named) {
  if (city.population < 1000000 && city.code !== "KR") continue;
  for (const alt of city.alternates) {
    if (alt.length >= 4 && /^[A-Za-z\u00C0-\u024F' .-]+$/.test(alt)) add(city.code, alt, ko);
  }
}

write("src/data/world-countries.json", [...countries.values()]);
write("src/data/location-lookup.json", { zones, cities });
const total = Object.values(cities).reduce((sum, table) => sum + Object.keys(table).length, 0);
console.log(`${countries.size} countries, ${Object.keys(zones).length} zones, ${total} city keys`);
