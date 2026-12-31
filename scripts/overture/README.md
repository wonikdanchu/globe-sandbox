# Overture Places 독립 식당·카페 추출

이 폴더는 globe-sandbox에 나중에 연결할 정적 JSON을 만들기 위한 오프라인 파이프라인입니다. 지구본 렌더링, UI, API, DB는 건드리지 않습니다.

## 데이터 출처

- 릴리스: `2026-12-16.0`
- 테마: Places only (`theme=places/type=place`)
- 경로: `s3://overturemaps-us-west-2/release/2026-12-16.0/theme=places/type=place/*.parquet`
- 라이선스: CDLA Permissive 2.0 및 Apache 2.0
- Places에는 OpenStreetMap 데이터가 없습니다.
- 2026년 9월 이후 `categories` 컬럼은 제거되었고, 이 스크립트는 `taxonomy.primary`와 `basic_category`를 사용합니다.

## 준비

시스템 Python에 DuckDB가 없으면 저장소 밖 가상환경에만 설치합니다. `package.json`은 수정하지 않습니다.

```powershell
py -3 -m venv $env:TEMP\globe-overture-venv
& $env:TEMP\globe-overture-venv\Scripts\python.exe -m pip install duckdb
```

대용량 캐시는 기본적으로 `%TEMP%\globe-overture-cache`에 저장됩니다. 저장소에 parquet를 넣지 마세요.

## 실행

```powershell
& $env:TEMP\globe-overture-venv\Scripts\python.exe scripts\overture\extract_places.py --batch tier1
```

같은 캐시를 다시 쓰려면 `--refresh-cache` 없이 재실행합니다.

tier2 중복 방지 확인:

```powershell
& $env:TEMP\globe-overture-venv\Scripts\python.exe scripts\overture\extract_places.py --batch tier2 --limit 100 --dry-run
```

## 선별 규칙

- 도시 노드: `public/data/global-internet-nodes.json` 4,264개
- 식당과 카페는 `taxonomy.primary` 기준으로 서로 겹치지 않게 분리합니다.
- 프랜차이즈 필터는 3겹이며, 목표 개수를 채우기 위해 해제하지 않습니다.
  1. `brand.wikidata`가 있거나, 정규화 brand 이름이 국가 또는 전역에서 3곳 이상
  2. 지점 접미사를 제거한 coreName이 국가 내 4곳 이상 또는 전역 5곳 이상
  3. `franchise-blocklist.json`의 다국어 별칭
- 독립 매장이 부족한 도시에만 confidence를 0.7에서 0.5로 완화합니다.
- 그래도 부족하면 weight가 높은 도시의 다른 독립 매장으로 보충합니다.

## 산출물

- `public/data/overture-restaurants-tier1.json`
- `public/data/overture-cafes-tier1.json`
- `data-private/overture/used-overture-ids.json`
- `scripts/overture/extraction-summary.json`

blocklist는 `scripts/overture/franchise-blocklist.json`에서 별칭을 추가하거나 삭제하면 됩니다. `paul`, `bbq`, `costa`처럼 짧은 키는 `shortAliasRules`의 문맥 조건이 함께 적용됩니다.
