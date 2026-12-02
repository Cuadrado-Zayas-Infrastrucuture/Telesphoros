import { Module } from '@nestjs/common';
import { GeneModifiersModule } from '../gene-modifiers/gene-modifiers.module';
import { GenomicProfileModule } from '../genomic-profile/genomic-profile.module';
import { PgxAiContextController } from './pgx-ai-context.controller';
import { PgxAiContextService } from './pgx-ai-context.service';

@Module({
  imports: [GenomicProfileModule, GeneModifiersModule],
  controllers: [PgxAiContextController],
  providers: [PgxAiContextService],
  exports: [PgxAiContextService],
})
export class PgxAiContextModule {}
