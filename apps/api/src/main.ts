import { NestFactory } from '@nestjs/core';
import type { NestNodeApplication } from '@nestjs/platform-node';

import { AppModule } from './app.module.js';
import { configureApp, createAdapter } from './app.setup.js';
import { ConfigService } from './config/index.js';

const config = new ConfigService();
const app = await NestFactory.create<NestNodeApplication>(AppModule, createAdapter(config));

await configureApp(app).listen(config.get<number>('PORT'), config.get<string>('HOST'));
