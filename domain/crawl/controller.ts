import { Controller, Get, Query, Res, Logger } from '@nestjs/common';
import { Response } from 'express';
import { OliveyoungService } from './service';
import { CrawlResultDto, CrawlQueryDto, CrawlAllResultDto, CategoryInfo, CategoryCrawlResultDto, CategoryTreeItem } from './product.interface';

@Controller('oliveyoung')
export class OliveyoungController {
  private readonly logger = new Logger(OliveyoungController.name);

  constructor(private readonly oliveyoungService: OliveyoungService) {}

  /**
   * GET /oliveyoung/best
   *
   * 올리브영 베스트 랭킹 크롤링
   *
   * @query categoryCode - 카테고리 코드 (skincare, makeup, bodycare, haircare, suncare, cleansing, maskpack)
   * @query page - 페이지 번호 (기본: 1)
   * @query size - 페이지당 제품 수 (기본: 24)
   *
   * @example GET /oliveyoung/best?categoryCode=skincare&page=1&size=24
   */
  @Get('best')
  async getBestProducts(
    @Query('categoryCode') categoryCode?: string,
    @Query('page') page?: string,
    @Query('size') size?: string,
    @Query('format') format?: string,
    @Res({ passthrough: true }) res?: Response,
  ): Promise<CrawlResultDto | void> {
    const query: CrawlQueryDto = {
      categoryCode: categoryCode ?? 'skincare',
      page: page ? parseInt(page, 10) : 1,
      size: size ? parseInt(size, 10) : 24,
    };

    this.logger.log(
      `베스트 제품 크롤링 요청: category=${query.categoryCode}, page=${query.page}, size=${query.size}, format=${format ?? 'json'}`,
    );

    const result = await this.oliveyoungService.crawlBestProducts(query);

    if (format === 'csv' && res) {
      // CSV 파일 로컬 저장
      const savedPath = await this.oliveyoungService.saveToCsv(result);
      this.logger.log(`CSV 파일 저장: ${savedPath}`);

      // CSV 다운로드 응답
      const csv = this.oliveyoungService.convertToCsv(result.products);
      const filename = `oliveyoung_${query.categoryCode}_best.csv`;

      res.set({
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
      });
      res.send(csv);
      return;
    }

    return result;
  }

  /**
   * GET /oliveyoung/best/all
   *
   * 모든 카테고리 순차 크롤링 + CSV 자동 저장
   *
   * @query size - 카테고리당 제품 수 (기본: 24)
   * @query delay - 카테고리 간 딜레이 ms (기본: 2000)
   * @query format - 응답 형식 (json / csv, 기본: json)
   *
   * @example GET /oliveyoung/best/all?size=24&format=csv
   */
  @Get('best/all')
  async getAllBestProducts(
    @Query('size') size?: string,
    @Query('delay') delay?: string,
    @Query('format') format?: string,
    @Res({ passthrough: true }) res?: Response,
  ): Promise<CrawlAllResultDto | void> {
    const sizeNum = size ? parseInt(size, 10) : 24;
    const delayMs = delay ? parseInt(delay, 10) : 2000;

    this.logger.log(`전체 카테고리 크롤링 요청: size=${sizeNum}, delay=${delayMs}ms`);

    const result = await this.oliveyoungService.crawlAllCategories(sizeNum, delayMs);

    if (format === 'csv' && res) {
      // 전체 제품을 하나의 CSV로 병합
      const allProducts = result.results.flatMap((r) => r.products);
      const csv = this.oliveyoungService.convertToCsv(allProducts);
      const filename = `oliveyoung_all_best.csv`;

      res.set({
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
      });
      res.send(csv);
      return;
    }

    return result;
  }

  /**
   * GET /oliveyoung/category
   *
   * 카테고리 전체 상품 크롤링 (페이지네이션 자동 처리)
   *
   * @query dispCatNo - 카테고리 코드 (필수, 예: 1000001000100130001)
   * @query sort - 정렬 (01=인기순, 02=판매순, 03=낮은가격, 04=높은가격, 05=신상품)
   * @query rowsPerPage - 페이지당 상품 수 (기본: 48)
   * @query maxPages - 최대 페이지 수 제한 (0=전부, 기본: 0)
   * @query format - 응답 형식 (json / csv)
   *
   * @example GET /oliveyoung/category?dispCatNo=1000001000100130001&format=csv
   */
  @Get('category')
  async getCategoryProducts(
    @Query('dispCatNo') dispCatNo: string,
    @Query('sort') sort?: string,
    @Query('rowsPerPage') rowsPerPage?: string,
    @Query('maxPages') maxPages?: string,
    @Query('format') format?: string,
    @Res({ passthrough: true }) res?: Response,
  ): Promise<CategoryCrawlResultDto | void> {
    if (!dispCatNo) {
      throw new Error('dispCatNo 파라미터는 필수입니다');
    }

    this.logger.log(`카테고리 전체 상품 크롤링 요청: dispCatNo=${dispCatNo}`);

    const result = await this.oliveyoungService.crawlCategoryProducts({
      dispCatNo,
      sort: sort ?? '01',
      rowsPerPage: rowsPerPage ? parseInt(rowsPerPage, 10) : 48,
      maxPages: maxPages ? parseInt(maxPages, 10) : 0,
    });

    if (format === 'csv' && res) {
      const savedPath = await this.oliveyoungService.saveToCsv({
        crawledAt: result.crawledAt,
        category: dispCatNo,
        totalCount: result.totalCount,
        products: result.products,
      });
      this.logger.log(`CSV 저장: ${savedPath}`);

      const csv = this.oliveyoungService.convertToCsv(result.products);
      const filename = `oliveyoung_category_${dispCatNo}.csv`;

      res.set({
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
      });
      res.send(csv);
      return;
    }

    return result;
  }

  /**
   * GET /oliveyoung/category/tree
   *
   * 올리브영 카테고리 드로어 메뉴에서 전체 카테고리 트리 크롤링
   * (대분류 > 중분류 구조)
   *
   * @example GET /oliveyoung/category/tree
   */
  @Get('category/tree')
  async getCategoryTree(): Promise<CategoryTreeItem[]> {
    this.logger.log('카테고리 트리 크롤링 요청');
    return this.oliveyoungService.crawlCategoryTree();
  }

  /**
   * GET /oliveyoung/category/all
   *
   * 전체 카테고리의 모든 상품을 순차 크롤링
   * (카테고리 드로어에서 대분류/중분류를 먼저 추출 → 각 중분류별 전체 상품 크롤링)
   *
   * @query sort - 정렬 (01=인기순, 02=판매순, 03=낮은가격, 04=높은가격, 05=신상품)
   * @query rowsPerPage - 페이지당 상품 수 (기본: 48)
   * @query maxPages - 카테고리당 최대 페이지 수 제한 (0=전부, 기본: 0)
   * @query delay - 카테고리 간 딜레이 ms (기본: 3000)
   * @query format - 응답 형식 (json / csv, 기본: json)
   *
   * @example GET /oliveyoung/category/all?format=csv
   * @example GET /oliveyoung/category/all?sort=02&maxPages=5
   */
  @Get('category/all')
  async getAllCategoryProducts(
    @Query('sort') sort?: string,
    @Query('rowsPerPage') rowsPerPage?: string,
    @Query('maxPages') maxPages?: string,
    @Query('delay') delay?: string,
    @Query('format') format?: string,
    @Res({ passthrough: true }) res?: Response,
  ): Promise<CrawlAllResultDto | void> {
    const sortVal = sort ?? '01';
    const rowsPerPageNum = rowsPerPage ? parseInt(rowsPerPage, 10) : 48;
    const maxPagesNum = maxPages ? parseInt(maxPages, 10) : 0;
    const delayMs = delay ? parseInt(delay, 10) : 3000;

    this.logger.log(
      `전체 카테고리 상품 크롤링 요청: sort=${sortVal}, rowsPerPage=${rowsPerPageNum}, maxPages=${maxPagesNum}, delay=${delayMs}ms`,
    );

    const result = await this.oliveyoungService.crawlAllCategoryProducts(
      sortVal,
      rowsPerPageNum,
      maxPagesNum,
      delayMs,
    );

    if (format === 'csv' && res) {
      const allProducts = result.results.flatMap((r) => r.products);
      const csv = this.oliveyoungService.convertToCsv(allProducts);
      const filename = `oliveyoung_all_categories.csv`;

      res.set({
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
      });
      res.send(csv);
      return;
    }

    return result;
  }

  /**
   * GET /oliveyoung/categories
   *
   * 하드코딩된 카테고리 목록 반환
   */
  @Get('categories')
  getCategories() {
    return this.oliveyoungService.getCategories();
  }

  /**
   * GET /oliveyoung/categories/crawl
   *
   * 올리브영 사이트에서 카테고리를 동적으로 크롤링
   */
  @Get('categories/crawl')
  async crawlCategories(): Promise<CategoryInfo[]> {
    return this.oliveyoungService.crawlCategories();
  }

  /**
   * GET /oliveyoung/debug
   *
   * 베스트 페이지 HTML 구조 디버그 (스크린샷 + 카테고리 링크 탐색)
   */
  @Get('debug')
  async debugPage() {
    return this.oliveyoungService.debugBestPage();
  }

  /**
   * GET /oliveyoung/debug/category
   *
   * 스토어 메인에서 카테고리 링크 + dispCatNo 전체 덤프
   */
  @Get('debug/category')
  async debugCategoryLinks() {
    return this.oliveyoungService.debugCategoryLinks();
  }
}