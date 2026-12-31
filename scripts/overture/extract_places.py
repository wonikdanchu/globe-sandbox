#!/usr/bin/env python3
"""Extract independent Overture Places restaurants and cafes for globe city nodes.

Reads only the Places theme. Large parquet/DuckDB caches stay outside the repo.
Franchise filters are never relaxed to fill the target count.
"""

from __future__ import annotations

import argparse
import csv
import gzip
import json
import math
import os
import re
import sys
import unicodedata
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path

# ---------------------------------------------------------------------------
# Category mapping
# Confirmed against Overture release 2026-12-16.0 Places parquet.
# The September 2026 schema removed `categories`; selection uses
# taxonomy.primary + basic_category. Only names observed in that release
# are listed. A place belongs to exactly one group via taxonomy.primary.
# ---------------------------------------------------------------------------

RELEASE = "2026-12-16.0"
SOURCE_LABEL = "Overture Maps Places"
PLACES_GLOB = (
    "s3://overturemaps-us-west-2/release/2026-12-16.0/theme=places/type=place/*.parquet"
)
TARGET_COUNT = 4264
CITY_RADIUS_KM = 20.0
NO_COUNTRY_RADIUS_KM = 10.0
DEDUP_RADIUS_M = 50.0
CONFIDENCE_PRIMARY = 0.7
CONFIDENCE_RELAXED = 0.5

# Restaurant group: every taxonomy.primary observed in this release with
# basic_category = restaurant, plus meal categories diner, bistro, canteen,
# and fondue_restaurant. Fast food, bars, and food trucks stay excluded.
RESTAURANT_PRIMARY = [
    "acai_bowls",
    "afghani_restaurant",
    "african_restaurant",
    "algerian_restaurant",
    "american_restaurant",
    "arabian_restaurant",
    "argentine_restaurant",
    "armenian_restaurant",
    "asian_fusion_restaurant",
    "asian_restaurant",
    "australian_restaurant",
    "austrian_restaurant",
    "azerbaijani_restaurant",
    "bangladeshi_restaurant",
    "bar_and_grill_restaurant",
    "barbecue_restaurant",
    "basque_restaurant",
    "beijing_restaurant",
    "belarusian_restaurant",
    "belgian_restaurant",
    "belizean_restaurant",
    "bengali_restaurant",
    "bolivian_restaurant",
    "brasserie",
    "brazilian_restaurant",
    "breakfast_and_brunch_restaurant",
    "british_restaurant",
    "buffet_restaurant",
    "bulgarian_restaurant",
    "burger_restaurant",
    "burmese_restaurant",
    "cafeteria",
    "cajun_and_creole_restaurant",
    "cambodian_restaurant",
    "canadian_restaurant",
    "cantonese_restaurant",
    "caribbean_restaurant",
    "catalan_restaurant",
    "central_american_restaurant",
    "central_european_restaurant",
    "cheesesteak_restaurant",
    "chettinad_restaurant",
    "chicken_restaurant",
    "chicken_wings_restaurant",
    "chilean_restaurant",
    "chinese_restaurant",
    "colombian_restaurant",
    "comfort_food_restaurant",
    "costa_rican_restaurant",
    "cuban_restaurant",
    "curry_sausage_restaurant",
    "czech_restaurant",
    "danish_restaurant",
    "dim_sum_restaurant",
    "diy_foods_restaurant",
    "dominican_restaurant",
    "doner_kebab_restaurant",
    "dongbei_restaurant",
    "dumpling_restaurant",
    "dutch_restaurant",
    "east_african_restaurant",
    "eastern_european_restaurant",
    "ecuadorian_restaurant",
    "egyptian_restaurant",
    "empanada_restaurant",
    "eritrean_restaurant",
    "ethiopian_restaurant",
    "european_restaurant",
    "falafel_restaurant",
    "filipino_restaurant",
    "finnish_restaurant",
    "fish_and_chips_restaurant",
    "fish_restaurant",
    "french_restaurant",
    "fujian_restaurant",
    "georgian_restaurant",
    "german_restaurant",
    "gluten_free_restaurant",
    "greek_restaurant",
    "guamanian_restaurant",
    "guatemalan_restaurant",
    "gujarati_restaurant",
    "haitian_restaurant",
    "halal_restaurant",
    "haute_cuisine_restaurant",
    "hawaiian_restaurant",
    "health_food_restaurant",
    "himalayan_restaurant",
    "honduran_restaurant",
    "hot_dog_restaurant",
    "hunan_restaurant",
    "hungarian_restaurant",
    "hyderabadi_restaurant",
    "iberian_restaurant",
    "indian_restaurant",
    "indo_chinese_restaurant",
    "indonesian_restaurant",
    "international_fusion_restaurant",
    "irish_restaurant",
    "israeli_restaurant",
    "italian_restaurant",
    "jamaican_restaurant",
    "japanese_restaurant",
    "jewish_restaurant",
    "jiangsu_restaurant",
    "kofta_restaurant",
    "korean_restaurant",
    "kosher_restaurant",
    "kurdish_restaurant",
    "laotian_restaurant",
    "latin_american_restaurant",
    "lebanese_restaurant",
    "lithuanian_restaurant",
    "live_and_raw_food_restaurant",
    "malaysian_restaurant",
    "maltese_restaurant",
    "meat_restaurant",
    "mediterranean_restaurant",
    "mexican_restaurant",
    "middle_eastern_restaurant",
    "molecular_gastronomy_restaurant",
    "mongolian_restaurant",
    "moroccan_restaurant",
    "nasi_restaurant",
    "nepalese_restaurant",
    "new_zealand_restaurant",
    "nicaraguan_restaurant",
    "nigerian_restaurant",
    "north_african_restaurant",
    "north_indian_restaurant",
    "norwegian_restaurant",
    "pacific_rim_restaurant",
    "pakistani_restaurant",
    "palestinian_restaurant",
    "pan_asian_restaurant",
    "panamanian_restaurant",
    "pancake_house",
    "paraguayan_restaurant",
    "persian_restaurant",
    "peruvian_restaurant",
    "piadina_restaurant",
    "pizza_restaurant",
    "poke_restaurant",
    "polish_restaurant",
    "polynesian_restaurant",
    "pop_up_restaurant",
    "portuguese_restaurant",
    "poutinerie_restaurant",
    "puerto_rican_restaurant",
    "punjabi_restaurant",
    "rajasthani_restaurant",
    "ramen_restaurant",
    "restaurant",
    "romanian_restaurant",
    "rotisserie_chicken_restaurant",
    "russian_restaurant",
    "salad_bar",
    "salvadoran_restaurant",
    "scandinavian_restaurant",
    "schnitzel_restaurant",
    "scottish_restaurant",
    "seafood_restaurant",
    "senegalese_restaurant",
    "serbo_croatian_restaurant",
    "shandong_restaurant",
    "shanghainese_restaurant",
    "sichuan_restaurant",
    "singaporean_restaurant",
    "slovakian_restaurant",
    "soul_food",
    "soup_restaurant",
    "south_african_restaurant",
    "south_american_restaurant",
    "south_asian_restaurant",
    "south_indian_restaurant",
    "southeast_asian_restaurant",
    "southern_american_restaurant",
    "spanish_restaurant",
    "sri_lankan_restaurant",
    "steakhouse",
    "sundanese_restaurant",
    "supper_club",
    "surinamese_restaurant",
    "sushi_restaurant",
    "swedish_restaurant",
    "swiss_restaurant",
    "syrian_restaurant",
    "taco_restaurant",
    "taiwanese_restaurant",
    "tatar_restaurant",
    "texmex_restaurant",
    "thai_restaurant",
    "theme_restaurant",
    "tibetan_restaurant",
    "trinidadian_restaurant",
    "turkish_restaurant",
    "turkmen_restaurant",
    "ukrainian_restaurant",
    "uruguayan_restaurant",
    "uzbek_restaurant",
    "vegan_restaurant",
    "vegetarian_restaurant",
    "venezuelan_restaurant",
    "vietnamese_restaurant",
    "waffle_restaurant",
    "welsh_restaurant",
    "west_african_restaurant",
    "wild_game_meats_restaurant",
    "wok_restaurant",
    "wrap_restaurant",
    "xinjiang_restaurant",
    "yemenite_restaurant",
    "diner",
    "bistro",
    "canteen",
    "fondue_restaurant",
]

# Cafe group: coffee, tea, and bakery venues. internet_cafe is excluded.
CAFE_PRIMARY = [
    "cafe",
    "hong_kong_style_cafe",
    "animal_cafe",
    "dog_cafe",
    "cat_cafe",
    "coffee_shop",
    "coffee_roastery",
    "tea_room",
    "bubble_tea_shop",
    "bakery",
    "macaron_shop",
    "pretzel_shop",
    "flatbread_shop",
]

# Observed but intentionally excluded from both output files.
EXCLUDED_PRIMARY = {
    "fast_food_restaurant": "fast food category separated from restaurants",
    "bar": "bar / pub",
    "cocktail_bar": "bar / pub",
    "beer_bar": "bar / pub",
    "pub": "bar / pub",
    "sports_bar": "bar / pub",
    "wine_bar": "bar / pub",
    "dive_bar": "bar / pub",
    "gay_bar": "bar / pub",
    "hookah_bar": "bar / pub",
    "speakeasy": "bar / pub",
    "irish_pub": "bar / pub",
    "hotel_bar": "bar / pub",
    "tiki_bar": "bar / pub",
    "internet_cafe": "not a food cafe",
    "gastropub": "pub-like casual eatery",
    "tapas_bar": "bar-like casual eatery",
    "food_court": "food court",
    "food_truck_stand": "food truck or stand",
    "ice_cream_shop": "dessert, not cafe",
    "dessert_shop": "dessert, not cafe",
    "candy_store": "confectionery retail",
    "smoothie_juice_bar": "juice bar, not cafe",
}

GENERIC_CORE_NAMES = {
    "cafe", "coffee", "espresso", "bakery", "restaurant", "bistro", "diner",
    "pizza", "sushi", "ramen", "burger", "tacos", "taco", "kitchen", "tea",
    "grill", "bar", "pub", "food", "shop", "house", "치킨", "카페", "커피",
    "베이커리", "식당", "국밥", "김밥", "분식", "피자", "레스토랑", "빵집",
    "분식집", "중국집", "고깃집", "횟집", "호프", "포차",
}

CLOSED_STATUSES = {
    "permanently_closed",
    "temporarily_closed",
    "temporary_hiatus",
    "temporary hiatus",
    "closed",
}

ROOT = Path(__file__).resolve().parents[2]
SCRIPT_DIR = Path(__file__).resolve().parent
CITY_PATH = ROOT / "public" / "data" / "global-internet-nodes.json"
BLOCKLIST_PATH = SCRIPT_DIR / "franchise-blocklist.json"
LEDGER_PATH = ROOT / "data-private" / "overture" / "used-overture-ids.json"
OUT_RESTAURANT = ROOT / "public" / "data" / "overture-restaurants-tier1.json"
OUT_CAFE = ROOT / "public" / "data" / "overture-cafes-tier1.json"
SUMMARY_PATH = SCRIPT_DIR / "extraction-summary.json"


def default_cache_dir() -> Path:
    override = os.environ.get("OVERTURE_CACHE_DIR")
    if override:
        return Path(override)
    return Path(os.environ.get("TEMP") or os.environ.get("TMP") or "/tmp") / "globe-overture-cache"


def log(message: str) -> None:
    print(message, flush=True)


def connect_duckdb():
    try:
        import duckdb
    except ImportError as exc:
        raise SystemExit(
            "Python package duckdb is required. Install it in a local venv, "
            "not via package.json."
        ) from exc
    con = duckdb.connect()
    con.execute("INSTALL httpfs; LOAD httpfs;")
    con.execute("SET s3_region='us-west-2';")
    con.execute("SET enable_progress_bar=false;")
    con.execute("SET threads=4;")
    con.execute("SET memory_limit='2GB';")
    return con


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0088
    p1 = math.radians(lat1)
    p2 = math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(min(1.0, math.sqrt(a)))


def fold_text(value: str) -> str:
    text = unicodedata.normalize("NFKC", value or "")
    text = text.replace("’", "'").replace("`", "'").replace("´", "'")
    text = text.casefold()
    text = text.replace("'", "")
    text = re.sub(r"[^\w\s%+&]", " ", text, flags=re.UNICODE)
    text = re.sub(r"\s+", " ", text).strip()
    return text


def hangul_len(value: str) -> int:
    return sum(1 for ch in value if "가" <= ch <= "힣")


def latin_len(value: str) -> int:
    return sum(1 for ch in value if ("a" <= ch <= "z") or ("A" <= ch <= "Z"))


BRANCH_PATTERNS = [
    re.compile(r"\s*#\s*\d+\b", re.I),
    re.compile(r"\bno\.?\s*\d+\b", re.I),
    re.compile(r"\bstore\s*#?\s*\d+\b", re.I),
    re.compile(r"\b\d+\s*호점\b"),
    re.compile(r"\([^)]*점\)"),
    re.compile(r"\[[^\]]*점\]"),
    re.compile(r"\s*[-|/]\s*[^-|/]{1,24}$"),
    re.compile(r"\s+\d{1,5}$"),
]

BRANCH_HINT = re.compile(
    r"(#\s*\d+|no\.?\s*\d+|store\s*#?\s*\d+|\d+\s*호점|\([^)]*점\)|[가-힣A-Za-z0-9]{1,12}점)\s*$",
    re.I,
)


def strip_branch(name: str) -> tuple[str, bool]:
    original = name.strip()
    text = original
    changed = False
    for pattern in BRANCH_PATTERNS:
        updated = pattern.sub(" ", text).strip()
        if updated != text:
            changed = True
            text = updated
    # Drop a trailing branch token such as 광안리점 / 강남역점, but keep 본점.
    tokens = text.split()
    if tokens:
        last = tokens[-1]
        if last.endswith("점") and last not in {"본점", "支店"} and len(last) >= 2:
            tokens = tokens[:-1]
            changed = True
            text = " ".join(tokens).strip()
        elif last.endswith("지점") and len(last) > 2:
            tokens = tokens[:-1]
            changed = True
            text = " ".join(tokens).strip()
        elif last.endswith("店") and last not in {"本店", "支店"} and len(tokens) > 1:
            tokens = tokens[:-1]
            changed = True
            text = " ".join(tokens).strip()
    # 上島珈琲店虎ノ門店 -> 上島珈琲店
    if text.endswith("店"):
        first_shop = text.find("店")
        if 0 <= first_shop < len(text) - 1:
            text = text[: first_shop + 1]
            changed = True
    core = fold_text(text)
    if not core:
        return fold_text(original), False
    compact = core.replace(" ", "")
    if hangul_len(compact) and hangul_len(compact) <= 2 and latin_len(compact) == 0:
        return fold_text(original), changed
    if latin_len(compact) and latin_len(compact) <= 3 and hangul_len(compact) == 0:
        return fold_text(original), changed
    if core in GENERIC_CORE_NAMES or compact in GENERIC_CORE_NAMES:
        return fold_text(original), changed
    return core, changed


def has_branch_hint(name: str) -> bool:
    return bool(BRANCH_HINT.search(name or ""))


def load_blocklist(path: Path) -> tuple[list[dict], dict]:
    data = json.loads(path.read_text(encoding="utf-8"))
    rules = data.get("shortAliasRules") or {}
    compiled = []
    for group in data.get("groups") or []:
        for alias in group.get("aliases") or []:
            raw = str(alias).strip()
            if not raw:
                continue
            folded = fold_text(raw)
            rule = rules.get(raw) or rules.get(folded) or rules.get(raw.casefold())
            compiled.append(
                {
                    "group": group.get("id"),
                    "alias": raw,
                    "folded": folded,
                    "rule": rule,
                }
            )
    # Short rules may name a token that is also an alias.
    return compiled, rules


def alias_matches(haystack: str, entry: dict) -> bool:
    folded = entry["folded"]
    if not folded or not haystack:
        return False
    rule = entry["rule"] or {}
    mode = rule.get("mode")
    token = fold_text(rule.get("token") or folded)
    latin_short = bool(re.fullmatch(r"[a-z0-9%&+ ]{1,4}", folded))
    if mode == "word" or (mode is None and latin_short):
        pattern = r"(?<!\w)" + re.escape(token) + r"(?!\w)"
        if not re.search(pattern, haystack):
            return False
    elif mode == "contains" or not latin_short:
        if token not in haystack and folded not in haystack:
            return False
    else:
        if folded not in haystack:
            return False
    required = rule.get("requireAny") or []
    if required:
        return any(fold_text(item) in haystack for item in required)
    return True


def prepare_blocklist(compiled: list[dict]) -> dict:
    special = [entry for entry in compiled if entry.get("rule")]
    contains = []
    words = []
    for entry in compiled:
        if entry.get("rule") or not entry.get("folded"):
            continue
        latin_short = bool(re.fullmatch(r"[a-z0-9%&+ ]{1,4}", entry["folded"]))
        if latin_short:
            words.append(entry)
        else:
            contains.append(entry)
    word_map = {entry["folded"]: entry["group"] for entry in words}
    contains_map = {entry["folded"]: entry["group"] for entry in contains}
    word_re = None
    contains_re = None
    if word_map:
        word_re = re.compile(
            r"(?<!\w)("
            + "|".join(re.escape(token) for token in sorted(word_map, key=len, reverse=True))
            + r")(?!\w)"
        )
    if contains_map:
        contains_re = re.compile(
            "|".join(re.escape(token) for token in sorted(contains_map, key=len, reverse=True))
        )
    return {
        "special": special,
        "word_re": word_re,
        "word_map": word_map,
        "contains_re": contains_re,
        "contains_map": contains_map,
        "raw": compiled,
    }


def blocklist_hit(name: str, brand_name: str | None, compiled) -> str | None:
    matcher = compiled if isinstance(compiled, dict) else prepare_blocklist(compiled)
    haystacks = [fold_text(name)]
    if brand_name:
        haystacks.append(fold_text(brand_name))
    for hay in haystacks:
        for entry in matcher["special"]:
            if alias_matches(hay, entry):
                return entry["group"]
        if matcher["word_re"]:
            match = matcher["word_re"].search(hay)
            if match:
                return matcher["word_map"].get(match.group(1))
        if matcher["contains_re"]:
            match = matcher["contains_re"].search(hay)
            if match:
                return matcher["contains_map"].get(match.group(0))
    return None


def load_cities() -> list[dict]:
    cities = json.loads(CITY_PATH.read_text(encoding="utf-8"))
    if len(cities) != TARGET_COUNT:
        raise SystemExit(f"Expected {TARGET_COUNT} city nodes, found {len(cities)}")
    needed = {"id", "lat", "lng", "isoA2", "nameEn", "nameKo", "tz", "weight"}
    missing = needed - set(cities[0])
    if missing:
        raise SystemExit(f"City nodes missing keys: {sorted(missing)}")
    return cities


def load_ledger() -> tuple[set[str], set[str]]:
    if not LEDGER_PATH.exists():
        return set(), set()
    data = json.loads(LEDGER_PATH.read_text(encoding="utf-8"))
    return set(data.get("ids") or []), set(data.get("dedupKeys") or [])


def sql_list(values: list[str]) -> str:
    return ", ".join("'" + v.replace("'", "''") + "'" for v in values)


def cache_candidates(con, cache_dir: Path, refresh: bool) -> Path:
    cache_dir.mkdir(parents=True, exist_ok=True)
    out = cache_dir / f"places-{RELEASE}-food.parquet"
    stats_path = cache_dir / f"places-{RELEASE}-extract-stats.json"
    if out.exists() and stats_path.exists() and not refresh:
        log(f"Using cached candidates: {out}")
        return out

    files = [
        row[0]
        for row in con.execute(f"SELECT file FROM glob('{PLACES_GLOB}') ORDER BY 1").fetchall()
    ]
    if not files:
        raise SystemExit("No Places parquet files found")
    log(f"Found {len(files)} Places parquet files")

    keep_cats = sorted(set(RESTAURANT_PRIMARY) | set(CAFE_PRIMARY))
    scan_basics = [
        "restaurant",
        "cafe",
        "coffee_shop",
        "casual_eatery",
        "non_alcoholic_beverage_venue",
        "fast_food_restaurant",
        "bar",
        "food_court",
        "food_truck_stand",
        "smoothie_juice_bar",
    ]
    part_paths = []
    stats = {
        "files": len(files),
        "scannedFoodRows": 0,
        "closedExcluded": 0,
        "lowConfidenceExcluded": 0,
        "missingNameOrCoord": 0,
        "fastFoodExcluded": 0,
        "barExcluded": 0,
        "otherExcludedCategory": 0,
        "keptRows": 0,
        "brandPresent": 0,
        "brandWikidata": 0,
        "brandName": 0,
        "operatingStatus": Counter(),
        "sourceBefore": Counter(),
        "observedPrimary": Counter(),
    }

    for index, file in enumerate(files, start=1):
        part = cache_dir / f"part-{index:02d}.parquet"
        log(f"[{index}/{len(files)}] scanning {file}")
        con.execute(
            f"""
            COPY (
              SELECT
                id,
                names.primary AS name,
                bbox.ymin AS lat,
                bbox.xmin AS lng,
                upper(addresses[1].country) AS country,
                confidence,
                operating_status,
                taxonomy.primary AS cat,
                basic_category,
                brand.names.primary AS brand_name,
                brand.wikidata AS brand_wikidata,
                sources[1].dataset AS source_dataset
              FROM read_parquet('{file}')
              WHERE basic_category IN ({sql_list(scan_basics)})
                AND taxonomy.primary IN ({sql_list(keep_cats)})
                AND confidence >= {CONFIDENCE_RELAXED}
                AND names.primary IS NOT NULL
                AND length(trim(names.primary)) > 0
                AND bbox.ymin BETWEEN -90 AND 90
                AND bbox.xmin BETWEEN -180 AND 180
                AND (operating_status IS NULL OR lower(operating_status) = 'open')
            ) TO '{part.as_posix()}' (FORMAT PARQUET)
            """
        )
        part_paths.append(part)

    stats_row = con.execute(
        f"""
        SELECT
          count(*) AS food_rows,
          count(*) FILTER (
            WHERE operating_status IS NOT NULL
              AND lower(operating_status) <> 'open'
          ) AS closed_rows,
          count(*) FILTER (WHERE confidence IS NULL OR confidence < {CONFIDENCE_RELAXED}) AS low_conf,
          count(*) FILTER (
            WHERE names.primary IS NULL OR length(trim(names.primary)) = 0
               OR bbox.ymin IS NULL OR bbox.xmin IS NULL
          ) AS bad_identity,
          count(*) FILTER (WHERE taxonomy.primary = 'fast_food_restaurant'
                              OR basic_category = 'fast_food_restaurant') AS fast_food,
          count(*) FILTER (WHERE basic_category = 'bar') AS bars
        FROM read_parquet('{PLACES_GLOB}')
        WHERE basic_category IN ({sql_list(scan_basics)})
        """
    ).fetchone()
    stats["scannedFoodRows"] = int(stats_row[0])
    stats["closedExcluded"] = int(stats_row[1])
    stats["lowConfidenceExcluded"] = int(stats_row[2])
    stats["missingNameOrCoord"] = int(stats_row[3])
    stats["fastFoodExcluded"] = int(stats_row[4])
    stats["barExcluded"] = int(stats_row[5])
    for status, count in con.execute(
        f"""
        SELECT coalesce(operating_status, '(null)'), count(*)
        FROM read_parquet('{PLACES_GLOB}')
        WHERE basic_category IN ({sql_list(scan_basics)})
        GROUP BY 1
        """
    ).fetchall():
        stats["operatingStatus"][status] = int(count)

    union_sql = " UNION ALL ".join(
        f"SELECT * FROM read_parquet('{path.as_posix()}')" for path in part_paths
    )
    con.execute(
        f"COPY ({union_sql}) TO '{out.as_posix()}' (FORMAT PARQUET)"
    )
    kept = con.execute(
        f"""
        SELECT
          count(*) AS n,
          count(*) FILTER (WHERE brand_name IS NOT NULL OR brand_wikidata IS NOT NULL) AS brand_present,
          count(*) FILTER (WHERE brand_wikidata IS NOT NULL AND brand_wikidata <> '') AS brand_wd,
          count(*) FILTER (WHERE brand_name IS NOT NULL AND brand_name <> '') AS brand_name
        FROM read_parquet('{out.as_posix()}')
        """
    ).fetchone()
    stats["keptRows"] = int(kept[0])
    stats["brandPresent"] = int(kept[1])
    stats["brandWikidata"] = int(kept[2])
    stats["brandName"] = int(kept[3])
    for dataset, count in con.execute(
        f"""
        SELECT coalesce(source_dataset, '(null)'), count(*)
        FROM read_parquet('{out.as_posix()}')
        GROUP BY 1 ORDER BY 2 DESC
        """
    ).fetchall():
        stats["sourceBefore"][dataset] = int(count)
    for cat, count in con.execute(
        f"""
        SELECT cat, count(*)
        FROM read_parquet('{out.as_posix()}')
        GROUP BY 1
        """
    ).fetchall():
        stats["observedPrimary"][cat] = int(count)

    serializable = dict(stats)
    serializable["operatingStatus"] = dict(stats["operatingStatus"])
    serializable["sourceBefore"] = dict(stats["sourceBefore"])
    serializable["observedPrimary"] = dict(stats["observedPrimary"])
    stats_path.write_text(json.dumps(serializable, ensure_ascii=False, indent=2), encoding="utf-8")
    for path in part_paths:
        path.unlink(missing_ok=True)
    log(f"Cached {stats['keptRows']} candidate rows at {out}")
    return out


def read_candidates(con, parquet_path: Path) -> list[dict]:
    rows = con.execute(
        f"""
        SELECT id, name, lat, lng, country, confidence, operating_status, cat,
               basic_category, brand_name, brand_wikidata, source_dataset
        FROM read_parquet('{parquet_path.as_posix()}')
        """
    ).fetchall()
    out = []
    for row in rows:
        out.append(
            {
                "id": row[0],
                "name": row[1],
                "lat": float(row[2]),
                "lng": float(row[3]),
                "country": (row[4] or "").upper() or None,
                "confidence": float(row[5]),
                "operating_status": row[6],
                "cat": row[7],
                "basic_category": row[8],
                "brand_name": row[9],
                "brand_wikidata": row[10],
                "source_dataset": row[11],
            }
        )
    return out


def kind_for(cat: str) -> str | None:
    if cat in RESTAURANT_PRIMARY:
        return "restaurant"
    if cat in CAFE_PRIMARY:
        return "cafe"
    return None


def apply_franchise_filters(rows: list[dict], compiled: list[dict]) -> tuple[list[dict], dict]:
    prepared = []
    for row in rows:
        core, stripped = strip_branch(row["name"])
        row = dict(row)
        row["core"] = core
        row["branchStripped"] = stripped or has_branch_hint(row["name"])
        row["normName"] = fold_text(row["name"])
        row["brandNorm"] = fold_text(row["brand_name"] or "")
        prepared.append(row)

    brand_country = Counter()
    brand_global = Counter()
    core_country = Counter()
    core_global = Counter()
    for row in prepared:
        country = row["country"] or "_"
        if row["brandNorm"]:
            brand_country[(country, row["brandNorm"])] += 1
            brand_global[row["brandNorm"]] += 1
        if row["core"] and row["core"] not in GENERIC_CORE_NAMES:
            core_country[(country, row["core"])] += 1
            core_global[row["core"]] += 1

    kept = []
    reasons = Counter()
    branch_repeat_2_3 = 0
    for row in prepared:
        country = row["country"] or "_"
        if row["brand_wikidata"]:
            reasons["brand_wikidata"] += 1
            continue
        if row["brandNorm"] and (
            brand_country[(country, row["brandNorm"])] >= 3 or brand_global[row["brandNorm"]] >= 3
        ):
            reasons["brand_repeat"] += 1
            continue
        core = row["core"]
        freq_eligible = bool(core) and core not in GENERIC_CORE_NAMES
        if freq_eligible:
            country_freq = core_country[(country, core)]
            global_freq = core_global[core]
            if country_freq >= 4 or global_freq >= 5:
                reasons["core_repeat"] += 1
                continue
            if row["branchStripped"] and (country_freq in (2, 3) or global_freq in (2, 3)):
                branch_repeat_2_3 += 1
        hit = blocklist_hit(row["name"], row["brand_name"], compiled)
        if hit:
            reasons["blocklist"] += 1
            row["blockGroup"] = hit
            continue
        kept.append(row)

    report = {
        "input": len(rows),
        "kept": len(kept),
        "removed": dict(reasons),
        "branchPatternRepeat2or3": branch_repeat_2_3,
        "brandFilled": sum(1 for row in rows if row["brand_name"] or row["brand_wikidata"]),
    }
    return kept, report


def build_city_index(cities: list[dict]) -> dict[tuple[int, int], list[dict]]:
    index = defaultdict(list)
    for city in cities:
        key = (int(math.floor(city["lat"] * 2)), int(math.floor(city["lng"] * 2)))
        index[key].append(city)
    return index


def nearby_cities(index, lat: float, lng: float) -> list[dict]:
    base_lat = int(math.floor(lat * 2))
    base_lng = int(math.floor(lng * 2))
    found = []
    for dlat in (-1, 0, 1):
        for dlng in (-1, 0, 1):
            found.extend(index.get((base_lat + dlat, base_lng + dlng), []))
    return found


def match_to_cities(rows: list[dict], cities: list[dict]) -> dict[str, list[dict]]:
    index = build_city_index(cities)
    by_city = defaultdict(list)
    for row in rows:
        best = None
        for city in nearby_cities(index, row["lat"], row["lng"]):
            dist = haversine_km(row["lat"], row["lng"], city["lat"], city["lng"])
            if row["country"]:
                if row["country"] != city["isoA2"]:
                    continue
                if dist > CITY_RADIUS_KM:
                    continue
            else:
                if dist > NO_COUNTRY_RADIUS_KM:
                    continue
            if best is None or dist < best[0] or (dist == best[0] and city["id"] < best[1]["id"]):
                best = (dist, city)
        if not best:
            continue
        item = dict(row)
        item["cityId"] = best[1]["id"]
        item["isoA2"] = best[1]["isoA2"]
        item["distKm"] = best[0]
        by_city[item["cityId"]].append(item)
    return by_city


def dedup_city(items: list[dict]) -> list[dict]:
    ordered = sorted(items, key=lambda r: (-r["confidence"], r["distKm"], r["id"]))
    kept = []
    buckets: dict[tuple, list[dict]] = defaultdict(list)
    lat_step = DEDUP_RADIUS_M / 111320.0
    for item in ordered:
        lng_scale = max(math.cos(math.radians(item["lat"])), 0.2)
        lng_step = DEDUP_RADIUS_M / (111320.0 * lng_scale)
        lat_i = int(math.floor(item["lat"] / lat_step))
        lng_i = int(math.floor(item["lng"] / lng_step))
        duplicate = False
        for dlat in (-1, 0, 1):
            for dlng in (-1, 0, 1):
                for prev in buckets[(item["normName"], lat_i + dlat, lng_i + dlng)]:
                    if haversine_km(prev["lat"], prev["lng"], item["lat"], item["lng"]) * 1000 <= DEDUP_RADIUS_M:
                        duplicate = True
                        break
                if duplicate:
                    break
            if duplicate:
                break
        if duplicate:
            continue
        kept.append(item)
        buckets[(item["normName"], lat_i, lng_i)].append(item)
    return kept


def rank_key(item: dict) -> tuple:
    return (-item["confidence"], item["distKm"], item["id"])


def assign_kind(
    by_city: dict[str, list[dict]],
    cities: list[dict],
    used_ids: set[str],
    used_keys: set[str],
    target: int,
) -> tuple[list[dict], dict]:
    city_by_id = {city["id"]: city for city in cities}
    queues = {}
    for city in cities:
        items = [
            item
            for item in by_city.get(city["id"], [])
            if item["id"] not in used_ids and dedup_key(item) not in used_keys
        ]
        items.sort(key=rank_key)
        queues[city["id"]] = items

    selected = []
    selected_ids = set()
    selected_cores_by_city = defaultdict(set)
    relaxed = 0
    filled_city = set()

    def take(city_id: str, allow_relaxed: bool) -> dict | None:
        for item in queues[city_id]:
            if item["id"] in selected_ids or item["id"] in used_ids:
                continue
            if dedup_key(item) in used_keys:
                continue
            if item["core"] in selected_cores_by_city[city_id] and selected_cores_by_city[city_id]:
                # First assignment has no core yet; later rounds require a new core.
                if city_id in filled_city:
                    continue
            if item["confidence"] + 1e-9 >= CONFIDENCE_PRIMARY:
                return item
            if allow_relaxed and item["confidence"] + 1e-9 >= CONFIDENCE_RELAXED:
                return item
        return None

    # Pass 1: one place per city. Prefer confidence >= 0.7, then relax that city to 0.5.
    log(f"Assigning places across {len(cities)} cities")
    for index, city in enumerate(sorted(cities, key=lambda c: (-int(c.get("weight") or 0), c["id"])), start=1):
        if len(selected) >= target:
            break
        choice = take(city["id"], allow_relaxed=False)
        used_relaxed = False
        if choice is None:
            choice = take(city["id"], allow_relaxed=True)
            used_relaxed = choice is not None
        if choice is None:
            continue
        selected.append(choice)
        selected_ids.add(choice["id"])
        selected_cores_by_city[city["id"]].add(choice["core"])
        filled_city.add(city["id"])
        if used_relaxed:
            relaxed += 1
        if index % 1000 == 0:
            log(f"  first pass {index}/{len(cities)} selected={len(selected)}")

    # Pass 2: fill shortages from higher-weight cities, still independent only.
    if len(selected) < target:
        order = sorted(cities, key=lambda c: (-int(c.get("weight") or 0), c["id"]))
        progressed = True
        while len(selected) < target and progressed:
            progressed = False
            for city in order:
                if len(selected) >= target:
                    break
                choice = None
                for allow_relaxed in (False, True):
                    for item in queues[city["id"]]:
                        if item["id"] in selected_ids or item["id"] in used_ids:
                            continue
                        if dedup_key(item) in used_keys:
                            continue
                        if item["core"] in selected_cores_by_city[city["id"]]:
                            continue
                        if item["confidence"] + 1e-9 >= CONFIDENCE_PRIMARY or (
                            allow_relaxed and item["confidence"] + 1e-9 >= CONFIDENCE_RELAXED
                        ):
                            if item["confidence"] + 1e-9 < CONFIDENCE_PRIMARY and not allow_relaxed:
                                continue
                            choice = item
                            break
                    if choice is not None:
                        break
                if choice is None:
                    continue
                selected.append(choice)
                selected_ids.add(choice["id"])
                selected_cores_by_city[city["id"]].add(choice["core"])
                if choice["confidence"] + 1e-9 < CONFIDENCE_PRIMARY:
                    relaxed += 1
                progressed = True

    empty_cities = [
        {
            "id": city["id"],
            "nameEn": city["nameEn"],
            "isoA2": city["isoA2"],
        }
        for city in cities
        if city["id"] not in filled_city
    ]
    report = {
        "selected": len(selected),
        "citiesCovered": len(filled_city),
        "coveragePct": round(100.0 * len(filled_city) / len(cities), 2),
        "confidenceRelaxed": relaxed,
        "emptyCityCount": len(empty_cities),
        "emptyCitiesSample": empty_cities[:30],
    }
    return selected, report


def dedup_key(item: dict) -> str:
    return f"{item['normName']}|{round(item['lat'], 4)}|{round(item['lng'], 4)}"


def write_kind_file(path: Path, kind: str, items: list[dict]) -> None:
    payload = {
        "release": RELEASE,
        "source": SOURCE_LABEL,
        "kind": kind,
        "franchiseExcluded": True,
        "generatedAt": datetime.now(timezone.utc).replace(microsecond=0).isoformat(),
        "count": len(items),
        "fields": ["id", "name", "lat", "lng", "cityId", "isoA2", "cat", "conf"],
        "items": [
            [
                item["id"],
                item["name"],
                round(item["lat"], 5),
                round(item["lng"], 5),
                item["cityId"],
                item["isoA2"],
                item["cat"],
                round(item["confidence"], 2),
            ]
            for item in items
        ],
    }
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def file_sizes(path: Path) -> dict:
    raw = path.read_bytes()
    gz = gzip.compress(raw, compresslevel=9)
    return {
        "bytes": len(raw),
        "kb": round(len(raw) / 1024, 1),
        "mb": round(len(raw) / (1024 * 1024), 3),
        "gzipKb": round(len(gz) / 1024, 1),
    }


def top_countries(items: list[dict], n: int = 10) -> list[list]:
    counts = Counter(item["isoA2"] for item in items)
    return [[iso, count] for iso, count in counts.most_common(n)]


def top_cores(items: list[dict], n: int = 20) -> list[list]:
    counts = Counter(item["core"] for item in items)
    return [[name, count] for name, count in counts.most_common(n)]


def sample_cities(items: list[dict], city_ids: list[str], n: int = 3) -> dict:
    out = {}
    for city_id in city_ids:
        rows = [item for item in items if item["cityId"] == city_id][:n]
        out[city_id] = [
            {
                "id": item["id"],
                "name": item["name"],
                "lat": round(item["lat"], 5),
                "lng": round(item["lng"], 5),
                "cat": item["cat"],
                "conf": round(item["confidence"], 2),
                "source": item["source_dataset"],
            }
            for item in rows
        ]
    return out


def residual_blocklist(items: list[dict], compiled: list[dict]) -> list[dict]:
    hits = []
    for item in items:
        group = blocklist_hit(item["name"], item.get("brand_name"), compiled)
        if group:
            hits.append({"id": item["id"], "name": item["name"], "group": group})
    return hits


def annotate_candidates(con, parquet_path: Path, cache_dir: Path) -> Path:
    out = cache_dir / f"places-{RELEASE}-annotated.parquet"
    if out.exists() and out.stat().st_mtime >= parquet_path.stat().st_mtime:
        log(f"Using annotated cache: {out}")
        return out
    log("Annotating candidate names")
    csv_path = cache_dir / f"places-{RELEASE}-annotated.csv"
    reader = con.execute(
        f"""
        SELECT id, name, lat, lng, country, confidence, cat, brand_name,
               brand_wikidata, source_dataset
        FROM read_parquet('{parquet_path.as_posix()}')
        """
    )
    written = 0
    with csv_path.open("w", encoding="utf-8", newline="") as handle:
        csv_writer = csv.writer(handle)
        csv_writer.writerow(
            [
                "id", "name", "lat", "lng", "country", "confidence", "cat",
                "brand_name", "brand_wikidata", "source_dataset", "kind", "core",
                "norm_name", "brand_norm", "branch_stripped",
            ]
        )
        while True:
            rows = reader.fetchmany(50000)
            if not rows:
                break
            for row in rows:
                kind = kind_for(row[6])
                if not kind:
                    continue
                core, stripped = strip_branch(row[1])
                csv_writer.writerow(
                    [
                        row[0],
                        row[1],
                        float(row[2]),
                        float(row[3]),
                        row[4] or "",
                        float(row[5]),
                        row[6],
                        row[7] or "",
                        row[8] or "",
                        row[9] or "",
                        kind,
                        core,
                        fold_text(row[1]),
                        fold_text(row[7] or ""),
                        "true" if (stripped or has_branch_hint(row[1])) else "false",
                    ]
                )
                written += 1
            if written % 400000 < 50000:
                log(f"  annotated {written}")
    con.execute(
        f"""
        COPY (
          SELECT * FROM read_csv('{csv_path.as_posix()}', header=true, auto_detect=true)
        ) TO '{out.as_posix()}' (FORMAT PARQUET)
        """
    )
    csv_path.unlink(missing_ok=True)
    log(f"Annotated {written} rows")
    return out


def filter_independents(con, annotated_path: Path, cache_dir: Path, compiled: list[dict], refresh: bool = False) -> tuple[Path, dict]:
    out = cache_dir / f"places-{RELEASE}-independent.parquet"
    report_path = cache_dir / f"places-{RELEASE}-franchise-report.json"
    if (
        not refresh
        and out.exists()
        and report_path.exists()
        and out.stat().st_mtime >= annotated_path.stat().st_mtime
    ):
        log(f"Using independent cache: {out}")
        return out, json.loads(report_path.read_text(encoding="utf-8"))
    log("Counting brand and core-name frequencies on the global candidate pool")
    brand_country = {
        (country or "_", brand): int(count)
        for country, brand, count in con.execute(
            f"""
            SELECT coalesce(country, '_'), brand_norm, count(*)
            FROM read_parquet('{annotated_path.as_posix()}')
            WHERE brand_norm <> ''
            GROUP BY 1, 2
            """
        ).fetchall()
    }
    brand_global = {
        brand: int(count)
        for brand, count in con.execute(
            f"""
            SELECT brand_norm, count(*)
            FROM read_parquet('{annotated_path.as_posix()}')
            WHERE brand_norm <> ''
            GROUP BY 1
            """
        ).fetchall()
    }
    core_country = {
        (country or "_", core): int(count)
        for country, core, count in con.execute(
            f"""
            SELECT coalesce(country, '_'), core, count(*)
            FROM read_parquet('{annotated_path.as_posix()}')
            WHERE core <> ''
            GROUP BY 1, 2
            """
        ).fetchall()
    }
    core_global = {
        core: int(count)
        for core, count in con.execute(
            f"""
            SELECT core, count(*)
            FROM read_parquet('{annotated_path.as_posix()}')
            GROUP BY 1
            """
        ).fetchall()
    }

    reader = con.execute(
        f"""
        SELECT id, name, lat, lng, country, confidence, cat, brand_name, brand_wikidata,
               source_dataset, kind, core, norm_name, brand_norm, branch_stripped
        FROM read_parquet('{annotated_path.as_posix()}')
        """
    )
    reasons = {"restaurant": Counter(), "cafe": Counter()}
    kept_counts = Counter()
    input_counts = Counter()
    brand_filled = Counter()
    branch_repeat = Counter()
    source_before = {"restaurant": Counter(), "cafe": Counter()}
    source_after = {"restaurant": Counter(), "cafe": Counter()}
    csv_path = cache_dir / f"places-{RELEASE}-independent.csv"
    handle = csv_path.open("w", encoding="utf-8", newline="")
    csv_writer = csv.writer(handle)
    csv_writer.writerow(
        [
            "id", "name", "lat", "lng", "country", "confidence", "cat",
            "brand_name", "brand_wikidata", "source_dataset", "kind", "core", "norm_name",
        ]
    )

    while True:
        rows = reader.fetchmany(50000)
        if not rows:
            break
        for row in rows:
            kind = row[10]
            input_counts[kind] += 1
            source_before[kind][row[9] or "(null)"] += 1
            if row[7] or row[8]:
                brand_filled[kind] += 1
            country = row[4] or "_"
            brand_norm = row[13] or ""
            core = row[11] or ""
            if row[8]:
                reasons[kind]["brand_wikidata"] += 1
                continue
            if brand_norm and (
                brand_country.get((country, brand_norm), 0) >= 3
                or brand_global.get(brand_norm, 0) >= 3
            ):
                reasons[kind]["brand_repeat"] += 1
                continue
            freq_eligible = bool(core) and core not in GENERIC_CORE_NAMES
            if freq_eligible:
                country_freq = core_country.get((country, core), 0)
                global_freq = core_global.get(core, 0)
                if country_freq >= 4 or global_freq >= 5:
                    reasons[kind]["core_repeat"] += 1
                    continue
                if row[14] and (country_freq in (2, 3) or global_freq in (2, 3)):
                    branch_repeat[kind] += 1
            if blocklist_hit(row[1], row[7], compiled):
                reasons[kind]["blocklist"] += 1
                continue
            kept_counts[kind] += 1
            source_after[kind][row[9] or "(null)"] += 1
            csv_writer.writerow(
                [
                    row[0], row[1], row[2], row[3], row[4] or "", row[5], row[6],
                    row[7] or "", row[8] or "", row[9] or "", row[10], row[11], row[12],
                ]
            )
    handle.close()
    if sum(kept_counts.values()) == 0:
        raise SystemExit("No independent candidates remained after franchise filters")
    con.execute(
        f"""
        COPY (
          SELECT * FROM read_csv('{csv_path.as_posix()}', header=true, auto_detect=true)
        ) TO '{out.as_posix()}' (FORMAT PARQUET)
        """
    )
    csv_path.unlink(missing_ok=True)
    report = {}
    for kind in ("restaurant", "cafe"):
        report[kind] = {
            "input": int(input_counts[kind]),
            "kept": int(kept_counts[kind]),
            "removed": dict(reasons[kind]),
            "branchPatternRepeat2or3": int(branch_repeat[kind]),
            "brandFilled": int(brand_filled[kind]),
            "brandFilledPct": round(100.0 * brand_filled[kind] / input_counts[kind], 2)
            if input_counts[kind]
            else 0,
            "sourceBefore": dict(source_before[kind]),
            "sourceAfterFranchise": dict(source_after[kind]),
        }
    report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    return out, report


def match_independents(con, independent_path: Path, cities: list[dict], cache_dir: Path, refresh: bool = False) -> Path:
    out = cache_dir / f"places-{RELEASE}-matched.parquet"
    if not refresh and out.exists() and out.stat().st_mtime >= independent_path.stat().st_mtime:
        log(f"Using matched cache: {out}")
        return out
    log("Matching independent places to city nodes")
    con.execute("DROP TABLE IF EXISTS cities")
    con.execute(
        """
        CREATE TABLE cities (
          id VARCHAR, iso VARCHAR, lat DOUBLE, lng DOUBLE, weight INTEGER
        )
        """
    )
    con.executemany(
        "INSERT INTO cities VALUES (?, ?, ?, ?, ?)",
        [(c["id"], c["isoA2"], float(c["lat"]), float(c["lng"]), int(c.get("weight") or 0)) for c in cities],
    )
    con.execute(
        f"""
        COPY (
          SELECT id, name, lat, lng, country, confidence, cat, brand_name, source_dataset,
                 kind, core, norm_name, city_id, iso, dist_km
          FROM (
            SELECT
              p.*,
              c.id AS city_id,
              c.iso AS iso,
              6371.0088 * 2 * asin(sqrt(
                pow(sin(radians(c.lat - p.lat) / 2), 2)
                + cos(radians(p.lat)) * cos(radians(c.lat))
                * pow(sin(radians(c.lng - p.lng) / 2), 2)
              )) AS dist_km,
              row_number() OVER (
                PARTITION BY p.id
                ORDER BY
                  6371.0088 * 2 * asin(sqrt(
                    pow(sin(radians(c.lat - p.lat) / 2), 2)
                    + cos(radians(p.lat)) * cos(radians(c.lat))
                    * pow(sin(radians(c.lng - p.lng) / 2), 2)
                  )),
                  c.id
              ) AS rn
            FROM read_parquet('{independent_path.as_posix()}') p
            JOIN cities c
              ON abs(c.lat - p.lat) <= 0.30
             AND (abs(c.lng - p.lng) <= 0.45 OR abs(c.lng - p.lng) >= 359.55)
            WHERE (
              p.country IS NOT NULL AND p.country <> '' AND p.country = c.iso
              AND 6371.0088 * 2 * asin(sqrt(
                pow(sin(radians(c.lat - p.lat) / 2), 2)
                + cos(radians(p.lat)) * cos(radians(c.lat))
                * pow(sin(radians(c.lng - p.lng) / 2), 2)
              )) <= {CITY_RADIUS_KM}
            ) OR (
              (p.country IS NULL OR p.country = '')
              AND 6371.0088 * 2 * asin(sqrt(
                pow(sin(radians(c.lat - p.lat) / 2), 2)
                + cos(radians(p.lat)) * cos(radians(c.lat))
                * pow(sin(radians(c.lng - p.lng) / 2), 2)
              )) <= {NO_COUNTRY_RADIUS_KM}
            )
          )
          WHERE rn = 1
        ) TO '{out.as_posix()}' (FORMAT PARQUET)
        """
    )
    log(f"Matched cache written: {out}")
    return out


def load_city_matches(con, matched_path: Path, kind: str) -> dict[str, list[dict]]:
    log(f"Loading and deduplicating {kind} matches by city")
    reader = con.execute(
        f"""
        SELECT id, name, lat, lng, confidence, cat, brand_name, source_dataset,
               core, norm_name, city_id, iso, dist_km
        FROM read_parquet('{matched_path.as_posix()}')
        WHERE kind = '{kind}'
        ORDER BY city_id
        """
    )
    by_city: dict[str, list[dict]] = {}
    current_id = None
    bucket: list[dict] = []
    cities_seen = 0

    def row_to_item(row) -> dict:
        return {
            "id": row[0],
            "name": row[1],
            "lat": float(row[2]),
            "lng": float(row[3]),
            "confidence": float(row[4]),
            "cat": row[5],
            "brand_name": row[6],
            "source_dataset": row[7],
            "core": row[8],
            "normName": row[9],
            "cityId": row[10],
            "isoA2": row[11],
            "distKm": float(row[12]),
        }

    def flush_city() -> None:
        nonlocal bucket, cities_seen
        if current_id is None:
            return
        by_city[current_id] = dedup_city(bucket)
        cities_seen += 1
        if cities_seen % 500 == 0:
            log(f"  {kind} cities prepared {cities_seen}")
        bucket = []

    while True:
        rows = reader.fetchmany(50000)
        if not rows:
            break
        for row in rows:
            item = row_to_item(row)
            if current_id is None:
                current_id = item["cityId"]
            if item["cityId"] != current_id:
                flush_city()
                current_id = item["cityId"]
            bucket.append(item)
    flush_city()
    log(f"Prepared {kind} queues for {len(by_city)} cities")
    return by_city


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Extract independent Overture restaurants and cafes")
    parser.add_argument("--batch", default="tier1", choices=["tier1", "tier2"])
    parser.add_argument("--limit", type=int, default=TARGET_COUNT)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--refresh-cache", action="store_true")
    parser.add_argument("--cache-dir", default=str(default_cache_dir()))
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    cache_dir = Path(args.cache_dir)
    cities = load_cities()
    compiled, _rules = load_blocklist(BLOCKLIST_PATH)
    compiled = prepare_blocklist(compiled)
    used_ids, used_keys = load_ledger()
    if args.batch == "tier1" and not args.dry_run:
        # A fresh tier1 rebuild replaces the ledger instead of excluding itself.
        used_ids, used_keys = set(), set()

    con = connect_duckdb()
    parquet_path = cache_candidates(con, cache_dir, args.refresh_cache)
    stats_path = cache_dir / f"places-{RELEASE}-extract-stats.json"
    extract_stats = json.loads(stats_path.read_text(encoding="utf-8"))

    observed = set(extract_stats.get("observedPrimary") or {})
    missing_map = [cat for cat in RESTAURANT_PRIMARY + CAFE_PRIMARY if cat not in observed]
    if missing_map:
        log("Mapped categories with zero cached rows: " + ", ".join(missing_map))

    annotated_path = annotate_candidates(con, parquet_path, cache_dir)
    independent_path, franchise_reports = filter_independents(
        con, annotated_path, cache_dir, compiled, args.refresh_cache
    )
    matched_path = match_independents(
        con, independent_path, cities, cache_dir, args.refresh_cache
    )

    kind_reports = {}
    selected_by_kind = {}
    for kind in ("restaurant", "cafe"):
        matched = load_city_matches(con, matched_path, kind)
        selected, assign_report = assign_kind(
            matched, cities, used_ids, used_keys, args.limit
        )
        selected_by_kind[kind] = selected
        franchise_report = franchise_reports[kind]
        kind_reports[kind] = {
            "candidates": franchise_report["input"],
            "franchise": franchise_report,
            "matchedCities": len(matched),
            "matchedPlaces": sum(len(v) for v in matched.values()),
            "assignment": assign_report,
            "sourceBefore": franchise_report["sourceBefore"],
            "sourceAfterFranchise": franchise_report["sourceAfterFranchise"],
            "topCountries": top_countries(selected),
            "topCoreNames": top_cores(selected),
            "blocklistResidual": residual_blocklist(selected, compiled),
            "samples": sample_cities(
                selected,
                ["kr-seoul", "kr-busan", "jp-tokyo", "us-newyork", "fr-paris", "cn-shanghai"],
            ),
        }
        log(
            f"{kind}: candidates={franchise_report['input']} independent={franchise_report['kept']} "
            f"selected={len(selected)} coverage={assign_report['coveragePct']}%"
        )

    overlap = set(item["id"] for item in selected_by_kind["restaurant"]) & set(
        item["id"] for item in selected_by_kind["cafe"]
    )
    if overlap:
        raise SystemExit(f"Restaurant/cafe id overlap: {len(overlap)}")

    summary = {
        "release": RELEASE,
        "schemaNote": "categories column absent; used taxonomy.primary and basic_category",
        "license": "CDLA Permissive 2.0 and Apache 2.0; Places contains no OpenStreetMap data",
        "batch": args.batch,
        "dryRun": args.dry_run,
        "cityRadiusKm": CITY_RADIUS_KM,
        "noCountryRadiusKm": NO_COUNTRY_RADIUS_KM,
        "restaurantPrimary": RESTAURANT_PRIMARY,
        "cafePrimary": CAFE_PRIMARY,
        "excludedPrimary": EXCLUDED_PRIMARY,
        "extract": extract_stats,
        "kinds": kind_reports,
        "crossIdOverlap": 0,
        "ledgerIdsLoaded": len(used_ids),
    }

    if args.dry_run:
        summary["selectedIds"] = {
            kind: [item["id"] for item in selected_by_kind[kind]]
            for kind in ("restaurant", "cafe")
        }
        summary_path = cache_dir / f"dry-run-{args.batch}.json"
        summary_path.write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
        log(f"Dry run summary: {summary_path}")
        return

    if args.batch != "tier1":
        raise SystemExit("Only tier1 writes public JSON. Use --dry-run for later batches.")

    write_kind_file(OUT_RESTAURANT, "restaurant", selected_by_kind["restaurant"])
    write_kind_file(OUT_CAFE, "cafe", selected_by_kind["cafe"])
    LEDGER_PATH.parent.mkdir(parents=True, exist_ok=True)
    all_selected = selected_by_kind["restaurant"] + selected_by_kind["cafe"]
    ledger = {
        "batch": "tier1",
        "release": RELEASE,
        "ids": [item["id"] for item in all_selected],
        "dedupKeys": [dedup_key(item) for item in all_selected],
    }
    LEDGER_PATH.write_text(json.dumps(ledger, ensure_ascii=False), encoding="utf-8")
    summary["outputs"] = {
        "restaurants": {"path": str(OUT_RESTAURANT), **file_sizes(OUT_RESTAURANT)},
        "cafes": {"path": str(OUT_CAFE), **file_sizes(OUT_CAFE)},
    }
    SUMMARY_PATH.write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    log(f"Wrote {OUT_RESTAURANT}")
    log(f"Wrote {OUT_CAFE}")
    log(f"Wrote {LEDGER_PATH}")
    log(f"Wrote {SUMMARY_PATH}")


if __name__ == "__main__":
    main()
