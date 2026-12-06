import { Module } from '@nestjs/common';
import { GeneModifiersModule } from '../gene-modifiers/gene-modifiers.module';
import { PgxOntologyController } from './pgx-ontology.controller';
import { PgxOntologyService } from './pgx-ontology.service';

@Module({
  imports: [GeneModifiersModule],
  controllers: [PgxOntologyController],
  providers: [PgxOntologyService],
  exports: [PgxOntologyService],
})
export class PgxOntologyModule {}
