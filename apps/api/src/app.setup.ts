import { ValidationPipe } from '@nestjs/common';
import { NodeAdapter, type NestNodeApplication } from '@nestjs/platform-node';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import compression from 'compression';
import helmet from 'helmet';

import { HttpExceptionFilter } from './common/filters/index.js';
import { trustProxyHops } from './common/http/trust-proxy.js';
import { TransformInterceptor } from './common/interceptors/index.js';
import { ConfigMode, ConfigService, readFlag } from './config/index.js';

/** The HTTP adapter has to exist before the app, so its settings can't be in `configureApp`. */
export function createAdapter(config: ConfigService): NodeAdapter {
  return new NodeAdapter({ trustProxy: trustProxyHops(config.get('TRUST_PROXY_HOPS', 0)) });
}

/** Everything main.ts applies to the app, shared with tests so they run the same app. */
export function configureApp(app: NestNodeApplication): NestNodeApplication {
  const config = app.get(ConfigService);

  // How long a connection stays open without requests. It has to be longer than the load balancer
  // keeps it, 120 seconds (idle_timeout in infra/alb.tf). With Node's 5 seconds, the load balancer
  // sometimes picks a connection that is just being closed, and the client gets a 502.
  app.getHttpServer().keepAliveTimeout = 125_000;

  app.use(compression());
  app.use(
    helmet({
      contentSecurityPolicy: false,
      // Would stop pages on other origins from showing downloaded files in <img>.
      crossOriginResourcePolicy: false,
    }),
  );
  app.setGlobalPrefix(config.get<string>('PREFIX'));
  app.enableCors({
    credentials: readFlag(config, 'CORS_CREDENTIALS'),
    origin: config.get<string[]>('CORS_ORIGIN'),
  });
  // 1 MiB, as in the old app; the adapter's default is 100 kB. After CORS, so that a browser can
  // read the error for a refused body.
  app.useBodyParser('json', { limit: 1048576 });
  app.useGlobalPipes(
    new ValidationPipe({
      forbidNonWhitelisted: true,
      forbidUnknownValues: true,
      whitelist: true,
      transform: true,
      transformOptions: {
        enableImplicitConversion: true,
      },
    }),
  );
  app.useGlobalFilters(new HttpExceptionFilter());
  app.useGlobalInterceptors(new TransformInterceptor());

  if (config.getMode(ConfigMode.production)) app.enableShutdownHooks();
  if (readFlag(config, 'SWAGGER_MODULE')) {
    const document = new DocumentBuilder()
      .setTitle('nnrt-boilerplate API')
      .setVersion(config.getString('APP_VERSION', 'dev'))
      .addBearerAuth()
      .build();
    SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, document));
  }

  return app;
}
