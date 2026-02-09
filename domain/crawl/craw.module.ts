import { Module } from "@nestjs/common";
import { OliveyoungController } from "./controller";
import { OliveyoungService } from "./service";


@Module({
    controllers:[OliveyoungController],
    providers:[OliveyoungService],
    exports:[]
})
export class CrawlModule {}