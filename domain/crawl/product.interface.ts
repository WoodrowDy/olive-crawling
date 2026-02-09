/**
 * 올리브영 베스트 제품 정보 인터페이스
 */
export interface OliveyoungProduct {
  /** 판매 순위 */
  rank: number;

  /** 브랜드명 */
  brand: string;

  /** 제품명 */
  name: string;

  /** 정가 (원) */
  originalPrice: number | null;

  /** 할인가 (원) */
  salePrice: number;

  /** 할인율 (%) */
  discountRate: number | null;

  /** 제품 이미지 URL */
  imageUrl: string;

  /** 제품 상세 페이지 URL */
  detailUrl: string;

  /** 리뷰 수 */
  reviewCount: number | null;

  /** 평점 (5점 만점) */
  rating: number | null;

  /** 카테고리 */
  category: string;
}

/**
 * 크롤링 결과 응답 DTO
 */
export interface CrawlResultDto {
  /** 크롤링 시각 */
  crawledAt: string;

  /** 카테고리명 */
  category: string;

  /** 총 제품 수 */
  totalCount: number;

  /** 제품 목록 */
  products: OliveyoungProduct[];
}

/**
 * 크롤링 요청 쿼리 파라미터
 */
export interface CrawlQueryDto {
  /** 카테고리 코드 (기본: 스킨케어) */
  categoryCode?: string;

  /** 페이지 번호 (기본: 1) */
  page?: number;

  /** 페이지당 제품 수 (기본: 24) */
  size?: number;
}

/**
 * 동적으로 크롤링한 카테고리 정보
 */
export interface CategoryInfo {
  /** 카테고리 코드 (fltDispCatNo) */
  code: string;

  /** 카테고리명 */
  name: string;
}

/**
 * 전체 카테고리 크롤링 결과
 */
export interface CrawlAllResultDto {
  /** 크롤링 시각 */
  crawledAt: string;

  /** 크롤링한 카테고리 수 */
  categoryCount: number;

  /** 전체 제품 수 */
  totalCount: number;

  /** 카테고리별 결과 */
  results: CrawlResultDto[];

  /** CSV 저장 경로 (format=csv일 때) */
  savedFiles?: string[];
}

/**
 * 카테고리 상품 목록 크롤링 요청 (getMCategoryList.do)
 */
export interface CategoryCrawlQueryDto {
  /** 카테고리 코드 (dispCatNo) */
  dispCatNo: string;

  /** 정렬 기준 (01=인기순, 02=판매순, 03=낮은가격, 04=높은가격, 05=신상품, 06=리뷰많은순, 07=좋아요순) */
  sort?: string;

  /** 페이지당 상품 수 (기본: 48) */
  rowsPerPage?: number;

  /** 최대 페이지 수 제한 (0=전부, 기본: 0) */
  maxPages?: number;
}

/**
 * 카테고리 전체 상품 크롤링 결과
 */
export interface CategoryCrawlResultDto {
  crawledAt: string;
  dispCatNo: string;
  totalCount: number;
  totalPages: number;
  products: OliveyoungProduct[];
}

/**
 * 카테고리 트리 (대분류 > 중분류)
 */
export interface CategoryTreeItem {
  /** 대분류명 (예: 스킨케어) */
  name: string;

  /** dispCatNo 코드 */
  code: string;

  /** 하위 카테고리 */
  children: { name: string; code: string }[];
}