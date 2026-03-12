# 올리브영 크롤러

NestJS + Puppeteer 기반 올리브영 상품 데이터 크롤러

## 설치 및 실행

```bash
npm install
npm run start:dev
```

서버: `http://localhost:3000`

---

## API 엔드포인트

### 1. 베스트 랭킹 (getBestList.do)

카테고리별 베스트 TOP 100 상품을 크롤링합니다.

| 엔드포인트 | 설명 |
|-----------|------|
| `GET /oliveyoung/best` | 단일 카테고리 베스트 |
| `GET /oliveyoung/best/all` | 전체 카테고리 베스트 순차 크롤링 |

#### `/oliveyoung/best`

| 파라미터 | 타입 | 기본값 | 설명 |
|---------|------|-------|------|
| `categoryCode` | string | `skincare` | 카테고리 키 |
| `page` | number | `1` | 페이지 번호 |
| `size` | number | `24` | 페이지당 제품 수 |
| `format` | string | `json` | `json` / `csv` |

#### `/oliveyoung/best/all`

| 파라미터 | 타입 | 기본값 | 설명 |
|---------|------|-------|------|
| `size` | number | `24` | 카테고리당 상품 수 |
| `delay` | number | `2000` | 카테고리 간 딜레이 (ms) |
| `format` | string | `json` | `json` / `csv` |

```bash
curl "http://localhost:3000/oliveyoung/best?categoryCode=skincare&size=50"
curl -o best.csv "http://localhost:3000/oliveyoung/best?categoryCode=makeup&format=csv"
curl -o all_best.csv "http://localhost:3000/oliveyoung/best/all?format=csv"
```

---

### 2. 카테고리 전체 상품 (getMCategoryList.do)

페이지네이션을 자동 처리하며 카테고리 내 전체 상품을 크롤링합니다.

| 엔드포인트 | 설명 |
|-----------|------|
| `GET /oliveyoung/category` | 특정 카테고리 전체 상품 |
| `GET /oliveyoung/category/tree` | 카테고리 트리 조회 (14개 대분류) |
| `GET /oliveyoung/category/all` | 전체 카테고리 × 전체 상품 크롤링 |

#### `/oliveyoung/category`

| 파라미터 | 타입 | 기본값 | 설명 |
|---------|------|-------|------|
| `dispCatNo` | string | **필수** | 카테고리 코드 (예: `10000010001`) |
| `sort` | string | `01` | `01` 인기순 / `02` 판매순 / `03` 낮은가격 / `04` 높은가격 / `05` 신상품 |
| `rowsPerPage` | number | `48` | 페이지당 상품 수 |
| `maxPages` | number | `0` | 최대 페이지 (`0` = 전부) |
| `format` | string | `json` | `json` / `csv` |

#### `/oliveyoung/category/all`

| 파라미터 | 타입 | 기본값 | 설명 |
|---------|------|-------|------|
| `sort` | string | `01` | 정렬 기준 |
| `rowsPerPage` | number | `48` | 페이지당 상품 수 |
| `maxPages` | number | `0` | 카테고리당 최대 페이지 |
| `delay` | number | `3000` | 카테고리 간 딜레이 (ms) |
| `format` | string | `json` | `json` / `csv` |

```bash
# 카테고리 트리 확인
curl http://localhost:3000/oliveyoung/category/tree

# 특정 카테고리 전체 상품
curl "http://localhost:3000/oliveyoung/category?dispCatNo=10000010001"
curl -o skincare.csv "http://localhost:3000/oliveyoung/category?dispCatNo=10000010001&format=csv"

# 전체 카테고리 전체 상품
curl -o all.csv "http://localhost:3000/oliveyoung/category/all?format=csv"
curl -o all.csv "http://localhost:3000/oliveyoung/category/all?maxPages=5&format=csv"
```

> ⚠️ `category/all`은 14개 카테고리를 순차 크롤링하므로 시간이 오래 걸립니다. `maxPages`로 제한 권장.

---

### 3. 유틸리티

| 엔드포인트 | 설명 |
|-----------|------|
| `GET /oliveyoung/categories` | 하드코딩 카테고리 목록 |
| `GET /oliveyoung/categories/crawl` | 동적 카테고리 크롤링 |
| `GET /oliveyoung/debug` | 베스트 페이지 디버그 (스크린샷 + HTML) |
| `GET /oliveyoung/debug/category` | 카테고리 코드 탐색 (네트워크 인터셉트) |

---

## 카테고리 코드

베스트 랭킹(`categoryCode`)과 카테고리 전체 상품(`dispCatNo`) 모두 동일한 11자리 코드를 사용합니다.

| categoryCode | dispCatNo | 카테고리 |
|-------------|-----------|---------|
| `skincare` | `10000010001` | 스킨케어 |
| `makeup` | `10000010002` | 메이크업 |
| `cleansing` | `10000010003` | 클렌징 |
| `haircare` | `10000010004` | 헤어케어 |
| `fragrance` | `10000010005` | 향수/디퓨저 |
| `mens` | `10000010006` | 남성 |
| `beauty_tool` | `10000010007` | 미용소품 |
| `nailart` | `10000010008` | 네일 |
| `maskpack` | `10000010009` | 마스크/팩 |
| `bodycare` | `10000010010` | 바디케어 |
| `suncare` | `10000010011` | 선케어 |
| `health_food` | `10000010012` | 건강식품 |
| `inner_beauty` | `10000010013` | 이너뷰티 |
| `food` | `10000010014` | 푸드 |

---

## 응답 형식

### JSON (기본)

```json
{
  "crawledAt": "2026-02-09T12:00:00.000Z",
  "category": "skincare",
  "totalCount": 48,
  "products": [
    {
      "rank": 1,
      "brand": "라운드랩",
      "name": "독도 토너 500ml",
      "originalPrice": 23000,
      "salePrice": 18400,
      "discountRate": 20,
      "imageUrl": "https://...",
      "detailUrl": "https://...",
      "reviewCount": 52341,
      "rating": 4.8,
      "category": "skincare"
    }
  ]
}
```

### CSV

모든 엔드포인트에 `format=csv` 파라미터를 추가하면 CSV로 다운로드됩니다.

- 서버 `output/` 폴더에도 타임스탬프 파일명으로 자동 저장
- UTF-8 BOM 포함 (한글 엑셀 호환)

---

## 주의사항

- **셀렉터 변경**: 올리브영 사이트 구조가 변경되면 `extractProducts()`의 CSS 셀렉터 업데이트 필요
- **IP 차단**: 과도한 요청 시 차단될 수 있으므로 `delay` 파라미터로 적절한 간격 설정
- **Chromium**: `puppeteer`는 Chromium 번들 설치. CI/CD에서는 `puppeteer-core` + 별도 Chrome 권장..
