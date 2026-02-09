import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { Logger } from '@nestjs/common';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const port = process.env.PORT ?? 3000;

  await app.listen(port);
  Logger.log(
    `올리브영 크롤러 서버 실행 중: http://localhost:${port}`,
    'Bootstrap',
  );
  Logger.log(
    `API: GET http://localhost:${port}/oliveyoung/best?categoryCode=skincare`,
    'Bootstrap',
  );
}
bootstrap();
