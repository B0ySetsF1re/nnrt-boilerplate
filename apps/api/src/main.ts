import { NestFactory } from '@nestjs/core';
import type { NestNodeApplication } from '@nestjs/platform-node';
import { SwaggerModule } from '@nestjs/swagger';

import { AppModule } from './app.module.js';
import { configureApp, createAdapter } from './app.setup.js';
import { ConfigService, readAppSecrets, readFlag } from './config/index.js';

const config = new ConfigService();
// Now, not at the first request that needs one.
readAppSecrets(process.env);

const app = await NestFactory.create<NestNodeApplication>(AppModule, createAdapter(config));

if (readFlag(config, 'SWAGGER_MODULE')) {
  // What the Swagger plugin found in the types. `nest build` writes it, and git ignores it, so the
  // name is kept from the type check, which has to pass without that file.
  const generated: string = './metadata.js';
  await SwaggerModule.loadPluginMetadata((await import(generated)).default);
}

await configureApp(app).listen(config.get<number>('PORT'), config.get<string>('HOST'));
