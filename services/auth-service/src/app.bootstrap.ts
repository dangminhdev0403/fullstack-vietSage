import { INestApplication } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { GlobalExceptionFilter } from "./common/filters/global-exception.filter";
import { TransformationInterceptor } from "./common/interceptors/transformation.interceptor";
import { AppLogger } from "./common/logging/app-logger.service";
import { setupSwagger } from "./common/openapi/swagger.config";
import { loadAppConfig } from "./common/config/env.config";
import { OpsTelemetryService } from "./modules/observability/observability-public";

export function configureApp(app: INestApplication): void {
  const config = loadAppConfig();

  app.getHttpAdapter().getInstance().disable("x-powered-by");

  app.enableCors({
    origin: config.corsOrigins,
    credentials: config.corsOrigins.length > 0,
  });

  app.useGlobalInterceptors(new TransformationInterceptor(app.get(Reflector)));

  if (config.swaggerEnabled) {
    setupSwagger(app);
  }

  let opsTelemetry: OpsTelemetryService | undefined;
  try {
    opsTelemetry = app.get(OpsTelemetryService, { strict: false });
  } catch {
    opsTelemetry = undefined;
  }

  app.useGlobalFilters(new GlobalExceptionFilter(app.get(AppLogger), opsTelemetry));
}
