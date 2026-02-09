

import { Module } from '@nestjs/common';
import { CrawlModule } from './domain/crawl/craw.module'

@Module({
  imports: [CrawlModule],
})
export class AppModule {}
