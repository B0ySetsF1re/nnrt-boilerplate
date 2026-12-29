import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
  HealthCheck,
  type HealthCheckResult,
  type HealthIndicatorResult,
  HealthCheckService,
  DiskHealthIndicator,
  MemoryHealthIndicator,
  TypeOrmHealthIndicator,
} from '@nestjs/terminus';
import { SkipThrottle } from '@nestjs/throttler';

import { ConfigService } from './config/index.js';

/**
 * Terminus adds how long each check took and why it failed. The reason is logged, but this answer is
 * for everyone, so it keeps what the old app sent.
 */
function onlyStatuses({ status, info, error, details }: HealthCheckResult): HealthCheckResult {
  const strip = (checks: HealthIndicatorResult): HealthIndicatorResult =>
    Object.fromEntries(Object.entries(checks).map(([name, { status }]) => [name, { status }]));
  return { status, info: strip(info), error: strip(error), details: strip(details) };
}

/**
 * [description]
 */
@ApiTags('status')
@Controller('status')
export class AppController {
  /**
   * [description]
   * @param configService
   * @param typeorm
   * @param memory
   * @param health
   * @param disk
   */
  constructor(
    private readonly configService: ConfigService,
    private readonly typeorm: TypeOrmHealthIndicator,
    private readonly memory: MemoryHealthIndicator,
    private readonly health: HealthCheckService,
    private readonly disk: DiskHealthIndicator,
  ) {}

  /**
   * [description]
   */
  @Get()
  @HealthCheck()
  public async status(): Promise<HealthCheckResult> {
    try {
      return onlyStatuses(
        await this.health.check([
          // As before, a full disk is no error, only one that can't be read.
          () => this.disk.checkStorage('disk', { path: this.diskPath(), thresholdPercent: 1 }),
          () => this.memory.checkHeap('memory_heap', 2 ** 30),
          () => this.memory.checkRSS('memory_rss', 2 ** 31),
          () => this.typeorm.pingCheck('database'),
        ]),
      );
    } catch (error) {
      if (!(error instanceof ServiceUnavailableException)) throw error;
      throw new ServiceUnavailableException(onlyStatuses(error.getResponse() as HealthCheckResult));
    }
  }

  /**
   * Tells the load balancer that the process answers. It doesn't look at the database, or a short
   * outage of that would get healthy containers restarted
   */
  @Get('live')
  @SkipThrottle()
  public live(): { status: 'ok' } {
    return { status: 'ok' };
  }

  /** The disk that holds the uploads. With s3 there is none, so the one the app runs on. */
  private diskPath(): string {
    return this.configService.getString('STORE_DRIVER') === 's3'
      ? process.cwd()
      : this.configService.getDest('STORE_DEST');
  }
}
