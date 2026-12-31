import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import {
  ehrConfirmSchema,
  ehrSourceSchema,
  ehrImportSchema,
  ehrLookupResultSchema,
  ehrLinkSchema,
  ehrImportResultSchema,
  type EhrSource,
  type EhrImport,
  type EhrConfirm,
} from '@telesphoros/shared-types';
import { CurrentPrincipal, Roles } from '../auth/decorators';
import type { Principal } from '../auth/principal';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { EhrIntakeService } from './ehr-intake.service';

@Controller('ehr-intake')
@Roles('clinician')
export class EhrIntakeController {
  constructor(private readonly service: EhrIntakeService) {}
  @Post('lookup')
  @HttpCode(200)
  async lookup(@CurrentPrincipal() p: Principal, @Body(new ZodValidationPipe(ehrSourceSchema)) source: EhrSource) {
    return ehrLookupResultSchema.parse(await this.service.lookup(p, source));
  }
  @Post('confirm')
  @HttpCode(200)
  async confirm(@CurrentPrincipal() p: Principal, @Body(new ZodValidationPipe(ehrConfirmSchema)) input: EhrConfirm) {
    return ehrLinkSchema.parse(await this.service.confirm(p, input));
  }
  @Post('import')
  @HttpCode(200)
  async importOrders(@CurrentPrincipal() p: Principal, @Body(new ZodValidationPipe(ehrImportSchema)) input: EhrImport) {
    return ehrImportResultSchema.parse(await this.service.importOrders(p, input));
  }
}
