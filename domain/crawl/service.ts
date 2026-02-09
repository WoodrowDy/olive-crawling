import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import * as puppeteer from 'puppeteer';
import * as fs from 'fs';
import * as path from 'path';
import {
  OliveyoungProduct,
  CrawlResultDto,
  CrawlQueryDto,
  CategoryInfo,
  CrawlAllResultDto,
  CategoryCrawlQueryDto,
  CategoryCrawlResultDto,
  CategoryTreeItem,
} from './product.interface';

@Injectable()
export class OliveyoungService implements OnModuleDestroy {
  private readonly logger = new Logger(OliveyoungService.name);
  private browser: puppeteer.Browser | null = null;

  private readonly BASE_URL = 'https://www.oliveyoung.co.kr';
  private readonly BEST_LIST_URL = `${this.BASE_URL}/store/main/getBestList.do`;

  /**
   * 올리브영 베스트 랭킹 카테고리 코드 매핑
   * fltDispCatNo 파라미터에 해당
   *
   * key: 카테고리 영문 키 / value: [fltDispCatNo, 한글명]
   */
  private readonly CATEGORY_MAP: Record<string, [string, string]> = {
    skincare:      ['10000010001', '스킨케어'],
    makeup:        ['10000010002', '메이크업'],
    cleansing:     ['10000010003', '클렌징'],
    haircare:      ['10000010004', '헤어케어'],
    bodycare:      ['10000010010', '바디케어'],
    fragrance:     ['10000010005', '향수/디퓨저'],
    nailart:       ['10000010008', '네일'],
    suncare:       ['10000010011', '선케어'],
    maskpack:      ['10000010009', '마스크/팩'],
    beauty_tool:   ['10000010007', '미용소품'],
    mens:          ['10000010006', '남성'],
    health_food:   ['10000010012', '건강식품'],
    inner_beauty:  ['10000010013', '이너뷰티'],
    food:          ['10000010014', '푸드'],
  };

  /**
   * Puppeteer 브라우저 인스턴스 초기화 (lazy)
   */
  private async getBrowser(): Promise<puppeteer.Browser> {
    if (!this.browser || !this.browser.isConnected()) {
      this.logger.log('Puppeteer 브라우저 인스턴스 생성 중...');
      this.browser = await puppeteer.launch({
        headless: true,
        args: [
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-dev-shm-usage',
          '--disable-gpu',
          '--window-size=1920,1080',
        ],
      });
    }
    return this.browser;
  }

  async onModuleDestroy() {
    if (this.browser) {
      await this.browser.close();
      this.logger.log('Puppeteer 브라우저 종료');
    }
  }

  /**
   * 올리브영 베스트 랭킹 크롤링
   */
  async crawlBestProducts(query: CrawlQueryDto): Promise<CrawlResultDto> {
    const {
      categoryCode = 'skincare',
      page = 1,
      size = 24,
    } = query;

    const catEntry = this.CATEGORY_MAP[categoryCode];
    const fltDispCatNo = catEntry ? catEntry[0] : categoryCode;

    const url = this.buildUrl(fltDispCatNo, page, size);
    this.logger.log(`크롤링 시작: ${url}`);

    const browser = await this.getBrowser();
    const pageInstance = await browser.newPage();

    try {
      // User-Agent 설정 (봇 차단 우회)
      await pageInstance.setUserAgent(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      );

      // 뷰포트 설정
      await pageInstance.setViewport({ width: 1920, height: 1080 });

      // 불필요한 리소스 차단 (성능 최적화)
      await pageInstance.setRequestInterception(true);
      pageInstance.on('request', (req) => {
        const resourceType = req.resourceType();
        if (['font', 'media'].includes(resourceType)) {
          req.abort();
        } else {
          req.continue();
        }
      });

      // 페이지 이동 및 대기
      await pageInstance.goto(url, {
        waitUntil: 'networkidle2',
        timeout: 30_000,
      });

      // 제품 목록 로딩 대기
      await pageInstance.waitForSelector('.prd_info', { timeout: 10_000 });

      // 데이터 추출
      const products = await this.extractProducts(pageInstance, categoryCode);

      this.logger.log(`크롤링 완료: ${products.length}개 제품 추출`);

      return {
        crawledAt: new Date().toISOString(),
        category: categoryCode,
        totalCount: products.length,
        products,
      };
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error));
      this.logger.error(`크롤링 실패: ${err.message}`, err.stack);
      throw err;
    } finally {
      await pageInstance.close();
    }
  }

  /**
   * 페이지에서 제품 데이터 추출
   */
  private async extractProducts(
    page: puppeteer.Page,
    category: string,
  ): Promise<OliveyoungProduct[]> {
    return page.evaluate((cat: string) => {
      const items = document.querySelectorAll('.prd_info');
      const products: OliveyoungProduct[] = [];

      items.forEach((item, index) => {
        try {
          // 순위
          const rankEl = item.closest('li')?.querySelector('.num');
          const rank = rankEl
            ? parseInt(rankEl.textContent?.trim() ?? `${index + 1}`, 10)
            : index + 1;

          // 브랜드명
          const brandEl = item.querySelector('.tx_brand');
          const brand = brandEl?.textContent?.trim() ?? '';

          // 제품명
          const nameEl = item.querySelector('.tx_name');
          const name = nameEl?.textContent?.trim() ?? '';

          // 가격 정보
          const originalPriceEl = item.querySelector('.tx_org .tx_num');
          const salePriceEl = item.querySelector('.tx_cur .tx_num');

          const parsePrice = (text: string | null | undefined): number | null => {
            if (!text) return null;
            const num = parseInt(text.replace(/[^0-9]/g, ''), 10);
            return isNaN(num) ? null : num;
          };

          const originalPrice = parsePrice(originalPriceEl?.textContent);
          const salePrice = parsePrice(salePriceEl?.textContent) ?? 0;

          // 할인율 계산
          let discountRate: number | null = null;
          if (originalPrice && originalPrice > salePrice) {
            discountRate = Math.round(
              ((originalPrice - salePrice) / originalPrice) * 100,
            );
          }

          // 이미지 URL
          const imgEl = item.closest('li')?.querySelector('.thumb img');
          const imageUrl =
            (imgEl as HTMLImageElement)?.src ??
            imgEl?.getAttribute('data-src') ??
            '';

          // 상세 페이지 URL
          const linkEl = item.closest('li')?.querySelector('a');
          const detailUrl = linkEl?.href ?? '';

          // 리뷰 수
          const reviewEl = item.querySelector('.prd_point_area .cnt');
          let reviewCount: number | null = null;
          if (reviewEl) {
            const reviewText = reviewEl.textContent?.replace(/[^0-9]/g, '');
            reviewCount = reviewText ? parseInt(reviewText, 10) : null;
          }

          // 평점
          const ratingEl = item.querySelector('.prd_point_area .point');
          let rating: number | null = null;
          if (ratingEl) {
            const ratingText = ratingEl.textContent?.trim();
            rating = ratingText ? parseFloat(ratingText) : null;
          }

          products.push({
            rank,
            brand,
            name,
            originalPrice,
            salePrice,
            discountRate,
            imageUrl,
            detailUrl,
            reviewCount,
            rating,
            category: cat,
          });
        } catch {
          // 개별 제품 파싱 실패 시 skip
        }
      });

      return products;
    }, category);
  }

  /**
   * 크롤링 URL 생성
   */
  private buildUrl(fltDispCatNo: string, page: number, size: number): string {
    const params = new URLSearchParams({
      dispCatNo: '900000100100001',
      fltDispCatNo: fltDispCatNo,
      pageIdx: String(page),
      rowsPerPage: String(size),
    });
    return `${this.BEST_LIST_URL}?${params.toString()}`;
  }

  /**
   * 사용 가능한 카테고리 목록 반환
   */
  getCategories(): Record<string, { code: string; name: string }> {
    const result: Record<string, { code: string; name: string }> = {};
    for (const [key, [code, name]] of Object.entries(this.CATEGORY_MAP)) {
      result[key] = { code, name };
    }
    return result;
  }

  /**
   * 디버그: 베스트 페이지의 HTML 구조 덤프 + 스크린샷
   */
  async debugBestPage(): Promise<{ screenshot: string; html: string; links: string[]; scriptData: string[] }> {
    const browser = await this.getBrowser();
    const page = await browser.newPage();

    try {
      await page.setUserAgent(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      );
      await page.setViewport({ width: 1920, height: 1080 });

      await page.goto(`${this.BEST_LIST_URL}?dispCatNo=900000100100001`, {
        waitUntil: 'networkidle2',
        timeout: 30_000,
      });

      // 스크린샷 저장
      const screenshotPath = path.resolve(process.cwd(), 'output', 'debug_best_page.png');
      const dir = path.dirname(screenshotPath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      await page.screenshot({ path: screenshotPath, fullPage: true });

      // 카테고리 관련 HTML 영역 추출 (광범위 탐색)
      const debugInfo = await page.evaluate(() => {
        const allLinks: string[] = [];

        // 1) 모든 클릭 가능한 요소 탐색 (a, button, li, span, div)
        const clickables = document.querySelectorAll('a, button, li, span, div');
        clickables.forEach((el) => {
          const text = (el.textContent?.trim() ?? '').substring(0, 30);
          const onclick = el.getAttribute('onclick') ?? '';
          const href = el.getAttribute('href') ?? '';
          const className = el.className ?? '';
          const tagName = el.tagName;

          // 카테고리 관련 키워드 탐색
          const isCategory =
            onclick.includes('CatNo') || onclick.includes('cate') || onclick.includes('flt') ||
            href.includes('fltDispCatNo') || href.includes('CatNo') ||
            className.includes('cate') || className.includes('tab') || className.includes('filter') ||
            className.includes('best');

          if (isCategory && text.length > 0 && text.length < 30) {
            allLinks.push(`<${tagName} class="${className.substring(0, 80)}"> [${text}] onclick="${onclick.substring(0, 100)}" href="${href.substring(0, 100)}"`);
          }
        });

        // 2) script 태그에서 카테고리 데이터 탐색
        const scriptData: string[] = [];
        document.querySelectorAll('script').forEach((s) => {
          const content = s.textContent ?? '';
          if (content.includes('fltDispCatNo') || content.includes('catNo') || content.includes('category')) {
            // 관련 줄만 추출
            content.split('\n').forEach((line) => {
              if (line.includes('fltDispCatNo') || line.includes('catNo') || line.includes('categoryList')) {
                scriptData.push(line.trim().substring(0, 200));
              }
            });
          }
        });

        // 3) 상단 영역 HTML (카테고리 탭이 있을 영역)
        const headerArea = document.querySelector('.best-ranking, .bestRanking, .rankTab, #rankTab, .cate_area, .filter_area, .tab_area');
        const headerHtml = headerArea?.outerHTML?.substring(0, 3000) ?? '';

        // 4) body 앞부분
        const bodyHtml = document.body.innerHTML.substring(0, 3000);

        return { html: headerHtml || bodyHtml, links: allLinks, scriptData };
      });

      this.logger.log(`디버그: 스크린샷 저장됨 → ${screenshotPath}`);
      this.logger.log(`디버그: 카테고리 관련 요소 ${debugInfo.links.length}개, 스크립트 데이터 ${debugInfo.scriptData.length}개 발견`);

      return {
        screenshot: screenshotPath,
        html: debugInfo.html,
        links: debugInfo.links,
        scriptData: debugInfo.scriptData,
      };
    } finally {
      await page.close();
    }
  }

  /**
   * 디버그: 올리브영 카테고리 코드 탐색
   * 1) 네트워크 요청 인터셉트 (카테고리 API)
   * 2) 모바일 사이트 카테고리 링크
   * 3) 햄버거 메뉴 클릭 후 드로어 카테고리 추출
   */
  async debugCategoryLinks(): Promise<{
    networkApis: { url: string; snippet: string }[];
    mobileLinks: { text: string; href: string; dispCatNo: string }[];
    drawerLinks: { text: string; href: string; dispCatNo: string }[];
  }> {
    const browser = await this.getBrowser();
    const page = await browser.newPage();
    const networkApis: { url: string; snippet: string }[] = [];

    try {
      await page.setUserAgent(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.0 Mobile/15E148 Safari/604.1',
      );
      await page.setViewport({ width: 390, height: 844, isMobile: true });

      // 네트워크 요청 인터셉트: 카테고리 관련 API 캡처
      await page.setRequestInterception(true);
      const capturedResponses: string[] = [];

      page.on('request', (req) => {
        req.continue();
      });

      page.on('response', async (res) => {
        const resUrl = res.url();
        if (
          resUrl.includes('cate') || resUrl.includes('Cate') ||
          resUrl.includes('category') || resUrl.includes('gnb') ||
          resUrl.includes('menu') || resUrl.includes('Menu') ||
          resUrl.includes('dispCatNo')
        ) {
          try {
            const text = await res.text();
            networkApis.push({
              url: resUrl.substring(0, 200),
              snippet: text.substring(0, 500),
            });
          } catch { /* ignore */ }
        }
      });

      // 1) 모바일 메인 접속
      const mobileUrl = 'https://m.oliveyoung.co.kr/m/main/main.do';
      this.logger.log(`디버그: 모바일 사이트 접속 ${mobileUrl}`);

      await page.goto(mobileUrl, {
        waitUntil: 'networkidle2',
        timeout: 30_000,
      });
      await new Promise((resolve) => setTimeout(resolve, 3000));

      // 2) 모바일 페이지에서 카테고리 링크 추출
      const mobileLinks = await page.evaluate(() => {
        const result: { text: string; href: string; dispCatNo: string }[] = [];
        document.querySelectorAll('a').forEach((a) => {
          const href = a.getAttribute('href') ?? '';
          const text = a.textContent?.trim() ?? '';
          if (!text || text.length > 30) return;
          const match = href.match(/dispCatNo=(\d+)/);
          if (match) {
            result.push({ text, href: href.substring(0, 200), dispCatNo: match[1] });
          }
        });
        return result;
      });

      // 3) 햄버거 메뉴 버튼 클릭 시도 → 드로어 카테고리
      let drawerLinks: { text: string; href: string; dispCatNo: string }[] = [];
      try {
        const menuBtn = await page.$('.btn_menu, .ham_btn, [class*="hamberger"], [class*="hamburger"], .gnb_menu, #gnb_menu, button[class*="menu"]');
        if (menuBtn) {
          this.logger.log('디버그: 햄버거 메뉴 버튼 발견, 클릭');
          await menuBtn.click();
          await new Promise((resolve) => setTimeout(resolve, 3000));

          drawerLinks = await page.evaluate(() => {
            const result: { text: string; href: string; dispCatNo: string }[] = [];
            document.querySelectorAll('a').forEach((a) => {
              const href = a.getAttribute('href') ?? '';
              const text = a.textContent?.trim() ?? '';
              if (!text || text.length > 30) return;
              const match = href.match(/dispCatNo=(\d+)/);
              if (match) {
                result.push({ text, href: href.substring(0, 200), dispCatNo: match[1] });
              }
            });
            return result;
          });
        } else {
          this.logger.log('디버그: 햄버거 메뉴 버튼 없음');
        }
      } catch (e) {
        this.logger.warn(`디버그: 드로어 클릭 실패: ${e}`);
      }

      this.logger.log(`디버그 결과: API ${networkApis.length}개, 모바일링크 ${mobileLinks.length}개, 드로어링크 ${drawerLinks.length}개`);

      return { networkApis, mobileLinks, drawerLinks };
    } finally {
      await page.setRequestInterception(false).catch(() => {});
      await page.close();
    }
  }

  /**
   * 올리브영 베스트 페이지에서 카테고리 탭을 동적으로 크롤링
   */
  async crawlCategories(): Promise<CategoryInfo[]> {
    this.logger.log('카테고리 목록 크롤링 시작...');

    const browser = await this.getBrowser();
    const page = await browser.newPage();

    try {
      await page.setUserAgent(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      );
      await page.setViewport({ width: 1920, height: 1080 });

      await page.goto(`${this.BEST_LIST_URL}?dispCatNo=900000100100001`, {
        waitUntil: 'networkidle2',
        timeout: 30_000,
      });

      // 페이지 로딩 대기 (범용)
      await new Promise((resolve) => setTimeout(resolve, 3000));

      const categories = await page.evaluate(() => {
        const result: { code: string; name: string }[] = [];

        // 전략 1: 카테고리 관련 링크에서 fltDispCatNo 추출
        document.querySelectorAll('a').forEach((a) => {
          const href = a.getAttribute('href') ?? '';
          const onclick = a.getAttribute('onclick') ?? '';
          const text = a.textContent?.trim() ?? '';

          if (!text || text.length > 20) return; // 카테고리명은 짧음

          let code = '';

          // href에서 fltDispCatNo 추출
          const hrefMatch = href.match(/fltDispCatNo=(\d+)/);
          if (hrefMatch) {
            code = hrefMatch[1];
          }

          // onclick에서 숫자 코드 추출
          if (!code) {
            const onclickMatch = onclick.match(/['"](\d{10,})['"]/);
            if (onclickMatch) {
              code = onclickMatch[1];
            }
          }

          if (code && !result.find((r) => r.code === code)) {
            result.push({ code, name: text });
          }
        });

        // 전략 2: button, li, span 등에서도 탐색
        if (result.length === 0) {
          document.querySelectorAll('[data-cat-no], [data-disp-cat-no], [data-flt-disp-cat-no]').forEach((el) => {
            const code = (el as HTMLElement).dataset.catNo
              ?? (el as HTMLElement).dataset.dispCatNo
              ?? (el as HTMLElement).dataset.fltDispCatNo
              ?? '';
            const name = el.textContent?.trim() ?? '';
            if (code && name && !result.find((r) => r.code === code)) {
              result.push({ code, name });
            }
          });
        }

        return result;
      });

      if (categories.length > 0) {
        this.logger.log(`카테고리 ${categories.length}개 발견: ${categories.map((c) => c.name).join(', ')}`);
        return categories;
      }

      throw new Error('카테고리를 찾을 수 없음');
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error));
      this.logger.warn(`카테고리 동적 크롤링 실패, 하드코딩 목록 사용: ${err.message}`);

      return Object.entries(this.CATEGORY_MAP).map(([, [code, name]]) => ({
        code,
        name,
      }));
    } finally {
      await page.close();
    }
  }

  /**
   * 모든 카테고리를 순차적으로 크롤링
   */
  async crawlAllCategories(size = 24, delayMs = 2000): Promise<CrawlAllResultDto> {
    const categories = await this.crawlCategories();
    const results: CrawlResultDto[] = [];
    const savedFiles: string[] = [];

    this.logger.log(`=== 전체 카테고리 크롤링 시작 (${categories.length}개) ===`);

    for (let i = 0; i < categories.length; i++) {
      const cat = categories[i];
      this.logger.log(`[${i + 1}/${categories.length}] ${cat.name} (${cat.code}) 크롤링 중...`);

      try {
        const result = await this.crawlBestProducts({
          categoryCode: cat.code,
          page: 1,
          size,
        });

        // 카테고리명을 실제 이름으로 덮어쓰기
        result.category = cat.name;
        result.products.forEach((p) => (p.category = cat.name));

        results.push(result);

        // CSV 자동 저장
        const filePath = await this.saveToCsv(result);
        savedFiles.push(filePath);

        this.logger.log(`[${i + 1}/${categories.length}] ${cat.name}: ${result.totalCount}개 완료`);
      } catch (error) {
        const err = error instanceof Error ? error : new Error(String(error));
        this.logger.error(`[${i + 1}/${categories.length}] ${cat.name} 실패: ${err.message}`);
      }

      // 다음 카테고리 전 딜레이 (IP 차단 방지)
      if (i < categories.length - 1) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }

    const totalCount = results.reduce((sum, r) => sum + r.totalCount, 0);
    this.logger.log(`=== 전체 크롤링 완료: ${categories.length}개 카테고리, ${totalCount}개 제품 ===`);

    return {
      crawledAt: new Date().toISOString(),
      categoryCount: results.length,
      totalCount,
      results,
      savedFiles,
    };
  }

  // ===================================================================
  // 카테고리 상품 목록 크롤링 (getMCategoryList.do) - 전체 페이지네이션
  // ===================================================================

  private readonly CATEGORY_LIST_URL = `${this.BASE_URL}/store/display/getMCategoryList.do`;

  /**
   * 카테고리 전체 상품 크롤링 (페이지네이션 자동 처리)
   */
  async crawlCategoryProducts(query: CategoryCrawlQueryDto): Promise<CategoryCrawlResultDto> {
    const {
      dispCatNo,
      sort = '01',
      rowsPerPage = 48,
      maxPages = 0,
    } = query;

    const allProducts: OliveyoungProduct[] = [];
    let pageIdx = 1;
    let hasMore = true;

    this.logger.log(`=== 카테고리 상품 크롤링 시작: dispCatNo=${dispCatNo}, sort=${sort} ===`);

    const browser = await this.getBrowser();

    while (hasMore) {
      if (maxPages > 0 && pageIdx > maxPages) {
        this.logger.log(`최대 페이지(${maxPages}) 도달, 중단`);
        break;
      }

      const pageInstance = await browser.newPage();

      try {
        await pageInstance.setUserAgent(
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        );
        await pageInstance.setViewport({ width: 1920, height: 1080 });

        await pageInstance.setRequestInterception(true);
        pageInstance.on('request', (req) => {
          if (['font', 'media'].includes(req.resourceType())) {
            req.abort();
          } else {
            req.continue();
          }
        });

        const url = this.buildCategoryUrl(dispCatNo, sort, pageIdx, rowsPerPage);
        this.logger.log(`[페이지 ${pageIdx}] ${url}`);

        await pageInstance.goto(url, {
          waitUntil: 'networkidle2',
          timeout: 30_000,
        });

        // 상품 로딩 대기
        try {
          await pageInstance.waitForSelector('.prd_info', { timeout: 8_000 });
        } catch {
          this.logger.log(`[페이지 ${pageIdx}] 상품 없음 → 크롤링 종료`);
          hasMore = false;
          break;
        }

        const products = await this.extractProducts(pageInstance, dispCatNo);

        if (products.length === 0) {
          this.logger.log(`[페이지 ${pageIdx}] 빈 페이지 → 크롤링 종료`);
          hasMore = false;
        } else {
          // rank를 전체 기준으로 재설정
          const offset = allProducts.length;
          products.forEach((p, i) => (p.rank = offset + i + 1));

          allProducts.push(...products);
          this.logger.log(`[페이지 ${pageIdx}] ${products.length}개 추출 (누적: ${allProducts.length})`);

          // 마지막 페이지 판별: 가져온 수 < rowsPerPage
          if (products.length < rowsPerPage) {
            hasMore = false;
          } else {
            pageIdx++;
            // 페이지 간 딜레이 (IP 차단 방지)
            await new Promise((resolve) => setTimeout(resolve, 1500));
          }
        }
      } catch (error) {
        const err = error instanceof Error ? error : new Error(String(error));
        this.logger.error(`[페이지 ${pageIdx}] 크롤링 실패: ${err.message}`);
        hasMore = false;
      } finally {
        await pageInstance.close();
      }
    }

    this.logger.log(`=== 카테고리 크롤링 완료: 총 ${allProducts.length}개 상품, ${pageIdx}페이지 ===`);

    return {
      crawledAt: new Date().toISOString(),
      dispCatNo,
      totalCount: allProducts.length,
      totalPages: pageIdx,
      products: allProducts,
    };
  }

  /**
   * 카테고리 상품 목록 URL 생성
   */
  private buildCategoryUrl(dispCatNo: string, sort: string, pageIdx: number, rowsPerPage: number): string {
    const params = new URLSearchParams({
      dispCatNo,
      prdSort: sort,
      pageIdx: String(pageIdx),
      rowsPerPage: String(rowsPerPage),
      searchTypeSort: 'btn_thumb',
      plusButtonFlag: 'N',
    });
    return `${this.CATEGORY_LIST_URL}?${params.toString()}`;
  }

  // ===================================================================
  // 카테고리 드로어 메뉴 크롤링 → 대분류/중분류 코드 추출
  // ===================================================================

  /**
   * 올리브영 카테고리 드로어 메뉴에서 전체 카테고리 트리 크롤링
   */
  async crawlCategoryTree(): Promise<CategoryTreeItem[]> {
    this.logger.log('카테고리 트리 크롤링 시작...');

    const browser = await this.getBrowser();
    const page = await browser.newPage();

    try {
      await page.setUserAgent(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      );
      await page.setViewport({ width: 1920, height: 1080 });

      // 카테고리 전체보기 페이지 직접 접속 (메인페이지 리다이렉트 회피)
      const categoryPageUrl = `${this.BASE_URL}/store/display/getMCategoryList.do?dispCatNo=1000001000100010001`;
      this.logger.log(`카테고리 페이지 접속: ${categoryPageUrl}`);

      await page.goto(categoryPageUrl, {
        waitUntil: 'networkidle2',
        timeout: 30_000,
      });

      // 페이지 로딩 대기
      await new Promise((resolve) => setTimeout(resolve, 3000));

      // 카테고리 메뉴 링크 추출
      const tree = await page.evaluate(() => {
        const result: { name: string; code: string; children: { name: string; code: string }[] }[] = [];

        // 모든 a 태그에서 dispCatNo가 포함된 링크 추출
        const links = document.querySelectorAll('a[href*="dispCatNo"], a[href*="getMCategoryList"]');

        links.forEach((a) => {
          const href = a.getAttribute('href') ?? '';
          const text = a.textContent?.trim() ?? '';
          if (!text || text.length > 30) return;

          const match = href.match(/dispCatNo=(\d+)/);
          if (!match) return;

          const code = match[1];

          // dispCatNo 길이로 대분류/중분류 판별
          // 대분류: ~13자리, 중분류: ~16자리, 소분류: ~19자리
          if (code.length <= 13) {
            if (!result.find((r) => r.code === code)) {
              result.push({ name: text, code, children: [] });
            }
          } else {
            const parentCode = code.substring(0, 13);
            let parent = result.find((r) => r.code === parentCode);
            if (!parent) {
              parent = { name: '', code: parentCode, children: [] };
              result.push(parent);
            }
            if (!parent.children.find((c) => c.code === code)) {
              parent.children.push({ name: text, code });
            }
          }
        });

        return result;
      });

      // 동적 크롤링 검증: 5개 이상 대분류 + 이름이 있어야 유효
      const validTree = tree.filter((t) => t.name && t.children.length > 0);
      if (validTree.length < 5) {
        this.logger.warn(`동적 카테고리 부족 (${validTree.length}개), 하드코딩 카테고리 트리 사용`);
        return this.getHardcodedCategoryTree();
      }

      this.logger.log(`카테고리 트리: ${tree.length}개 대분류, 총 ${tree.reduce((s, t) => s + t.children.length, 0)}개 중분류`);
      return tree;
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error));
      this.logger.warn(`카테고리 트리 크롤링 실패, 하드코딩 폴백: ${err.message}`);
      return this.getHardcodedCategoryTree();
    } finally {
      await page.close();
    }
  }

  /**
   * 하드코딩 카테고리 트리 (동적 크롤링 실패 시 폴백)
   * 올리브영 카테고리 드로어 메뉴 기준
   */
  private getHardcodedCategoryTree(): CategoryTreeItem[] {
    // CATEGORY_MAP의 11자리 코드를 사용 (fltDispCatNo == dispCatNo 동일 체계)
    // 대분류 코드로 getMCategoryList.do 호출 시 해당 카테고리 전체 상품 반환
    return Object.entries(this.CATEGORY_MAP).map(([, [code, name]]) => ({
      name,
      code,
      children: [],  // 대분류 코드로 전체 상품을 가져오므로 하위 분류 불필요
    }));
  }

  /**
   * 전체 카테고리의 모든 상품 순차 크롤링
   */
  async crawlAllCategoryProducts(
    sort = '01',
    rowsPerPage = 48,
    maxPages = 0,
    delayMs = 3000,
  ): Promise<CrawlAllResultDto> {
    const tree = await this.crawlCategoryTree();

    // 중분류 목록 평탄화
    const subCategories: { name: string; code: string; parentName: string }[] = [];
    for (const parent of tree) {
      if (parent.children.length > 0) {
        for (const child of parent.children) {
          subCategories.push({
            name: child.name,
            code: child.code,
            parentName: parent.name,
          });
        }
      } else {
        // 하위 카테고리 없으면 대분류 자체를 크롤링
        subCategories.push({
          name: parent.name,
          code: parent.code,
          parentName: parent.name,
        });
      }
    }

    this.logger.log(`=== 전체 카테고리 상품 크롤링 시작 (${subCategories.length}개 카테고리) ===`);

    const results: CrawlResultDto[] = [];
    const savedFiles: string[] = [];

    for (let i = 0; i < subCategories.length; i++) {
      const cat = subCategories[i];
      const label = `${cat.parentName} > ${cat.name}`;
      this.logger.log(`[${i + 1}/${subCategories.length}] ${label} (${cat.code}) 크롤링 중...`);

      try {
        const result = await this.crawlCategoryProducts({
          dispCatNo: cat.code,
          sort,
          rowsPerPage,
          maxPages,
        });

        const crawlResult: CrawlResultDto = {
          crawledAt: result.crawledAt,
          category: label,
          totalCount: result.totalCount,
          products: result.products.map((p) => ({ ...p, category: label })),
        };

        results.push(crawlResult);

        const filePath = await this.saveToCsv(crawlResult);
        savedFiles.push(filePath);

        this.logger.log(`[${i + 1}/${subCategories.length}] ${label}: ${result.totalCount}개 완료`);
      } catch (error) {
        const err = error instanceof Error ? error : new Error(String(error));
        this.logger.error(`[${i + 1}/${subCategories.length}] ${label} 실패: ${err.message}`);
      }

      // 카테고리 간 딜레이
      if (i < subCategories.length - 1) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }

    const totalCount = results.reduce((sum, r) => sum + r.totalCount, 0);
    this.logger.log(`=== 전체 완료: ${subCategories.length}개 카테고리, ${totalCount}개 상품 ===`);

    return {
      crawledAt: new Date().toISOString(),
      categoryCount: results.length,
      totalCount,
      results,
      savedFiles,
    };
  }

  /**
   * 크롤링 결과를 CSV 문자열로 변환
   */
  convertToCsv(products: OliveyoungProduct[]): string {
    const headers = [
      '순위', '브랜드', '제품명', '정가', '할인가',
      '할인율(%)', '이미지URL', '상세페이지URL', '리뷰수', '평점', '카테고리',
    ];

    const rows = products.map((p) =>
      [
        p.rank,
        this.escapeCsvField(p.brand),
        this.escapeCsvField(p.name),
        p.originalPrice ?? '',
        p.salePrice,
        p.discountRate ?? '',
        p.imageUrl,
        p.detailUrl,
        p.reviewCount ?? '',
        p.rating ?? '',
        p.category,
      ].join(','),
    );

    // UTF-8 BOM + 헤더 + 데이터
    return '\uFEFF' + [headers.join(','), ...rows].join('\n');
  }

  /**
   * CSV 필드 이스케이프 (쉼표, 따옴표, 줄바꿈 처리)
   */
  private escapeCsvField(value: string): string {
    if (value.includes(',') || value.includes('"') || value.includes('\n')) {
      return `"${value.replace(/"/g, '""')}"`;
    }
    return value;
  }

  /**
   * CSV 파일로 저장
   */
  async saveToCsv(result: CrawlResultDto, outputDir?: string): Promise<string> {
    const dir = outputDir ?? path.resolve(process.cwd(), 'output');

    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const safeCategory = result.category.replace(/[\/\\>< :*?"| ]/g, '_');
    const filename = `oliveyoung_${safeCategory}_${timestamp}.csv`;
    const filePath = path.join(dir, filename);

    const csv = this.convertToCsv(result.products);
    fs.writeFileSync(filePath, csv, 'utf-8');

    this.logger.log(`CSV 저장 완료: ${filePath}`);
    return filePath;
  }
}