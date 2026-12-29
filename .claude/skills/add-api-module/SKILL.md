---
name: add-api-module
description: Adds a feature module to the NestJS API in apps/api, with entity, DTOs, service, controller, error codes and tests. Use when a new resource, table or group of endpoints is needed.
---

# Add an API module

The example is `notes`, where each user has their own. Replace the name and the fields. Look up Nest,
TypeORM and class-validator in Context7 before you use a feature that isn't shown here.

Agree on the endpoints first: path, who may call it, answers, errors. Tests need Postgres, see
`AGENTS.md`.

## 1. Contracts

In `packages/contracts/src/index.ts`, add the error code to `ErrorTypeEnum`, and what the web app needs:

```ts
  /**
   * NOTE
   */
  NOTE_NOT_FOUND = 'NOTE_NOT_FOUND',
```

```ts
export enum NoteStatusEnum {
  OPEN = 'OPEN',
  DONE = 'DONE',
}

export interface NoteDto {
  id: string;
  text: string;
  status: NoteStatusEnum;
  createdAt: string;
}
```

Then `npm run build:contracts`.

## 2. The test

`apps/api/src/modules/notes/notes.routes.spec.ts`. It runs the real app over HTTP, so it covers validation,
the guard and the response shape too.

```ts
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';

import type { NestNodeApplication } from '@nestjs/platform-node';
import { Test } from '@nestjs/testing';
import { ErrorTypeEnum, NoteStatusEnum, UserRoleEnum } from '@repo/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from '../../app.module.js';
import { configureApp, createAdapter } from '../../app.setup.js';
import { ConfigService } from '../../config/index.js';
import { AuthService } from '../auth/index.js';

describe('/notes', () => {
  let app: NestNodeApplication;
  let origin: string;

  const signUp = async () => {
    const { token } = await app.get(AuthService).createUser({
      firstName: 'Ann',
      lastName: 'Lee',
      email: `${randomUUID()}@e.mail`,
      password: 'password1',
      role: UserRoleEnum.USER,
    });
    return token;
  };
  const send = async (token: string, method: string, path = '', body?: unknown) => {
    const response = await fetch(`${origin}/notes${path}`, {
      method,
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: body && JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = module.createNestApplication<NestNodeApplication>(createAdapter(new ConfigService()), {
      logger: false,
    });
    await configureApp(app).listen(0, '127.0.0.1');
    origin = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}/api/v1`;
  });

  afterAll(() => app?.close());

  it('should create, list, read and delete a note', async () => {
    const token = await signUp();

    const created = await send(token, 'POST', '', { text: 'milk', status: 'OPEN' });
    expect(created.status).toBe(201);
    const note = created.body.data;
    expect(note).toEqual({
      id: expect.any(String),
      text: 'milk',
      status: NoteStatusEnum.OPEN,
      createdAt: expect.any(String),
    });

    const list = await send(token, 'GET', '?page=1&take=10');
    expect(list.body.data).toEqual({ result: [note], total: 1 });
    expect((await send(token, 'GET', `/${note.id}`)).body.data).toEqual(note);
    expect((await send(token, 'DELETE', `/${note.id}`)).status).toBe(200);
    expect((await send(token, 'GET', `/${note.id}`)).status).toBe(404);
  });

  it("should hide other users' notes", async () => {
    const { body } = await send(await signUp(), 'POST', '', { text: 'milk', status: 'OPEN' });
    const other = await signUp();

    for (const method of ['GET', 'DELETE']) {
      expect(await send(other, method, `/${body.data.id}`)).toEqual({
        status: 404,
        body: { error: 'Not Found', statusCode: 404, message: [ErrorTypeEnum.NOTE_NOT_FOUND] },
      });
    }
    expect((await send(other, 'GET')).body.data).toEqual({ result: [], total: 0 });
  });

  it('should refuse bad input', async () => {
    const token = await signUp();
    for (const status of ['nope', {}, ['OPEN', 'DONE'], null]) {
      expect((await send(token, 'POST', '', { text: 'milk', status })).status).toBe(400);
    }
    const extra = { text: 'milk', status: 'OPEN', owner: 'me' };
    expect((await send(token, 'POST', '', extra)).status).toBe(400);
    expect((await send(token, 'GET', '?take=101')).status).toBe(400);
  });

  it('should answer 401 without a valid token', async () => {
    expect((await send('nonsense', 'GET')).status).toBe(401);
  });
});
```

`npm test -w @repo/api -- src/modules/notes` must fail now, with 404 instead of 201.

## 3. The module

All in `apps/api/src/modules/notes`.

`entities/note.entity.ts`:

```ts
import { ApiHideProperty, ApiProperty } from '@nestjs/swagger';
import { NoteStatusEnum } from '@repo/contracts';
import {
  Column,
  CreateDateColumn,
  Entity,
  ManyToOne,
  PrimaryGeneratedColumn,
  type Relation,
} from 'typeorm';

import { UserEntity } from '../../users/entities/index.js';

@Entity('notes')
export class NoteEntity {
  @PrimaryGeneratedColumn('uuid')
  public readonly id: string;

  @ApiHideProperty()
  @ManyToOne(() => UserEntity, { onDelete: 'CASCADE', nullable: false })
  public readonly owner: Relation<Partial<UserEntity>>;

  @Column({ type: 'varchar', length: 256 })
  public readonly text: string;

  @ApiProperty({ enum: NoteStatusEnum })
  @Column({ type: 'enum', enum: NoteStatusEnum })
  public readonly status: NoteStatusEnum;

  @CreateDateColumn({ type: 'timestamptz' })
  public readonly createdAt: Date;
}
```

`entities/index.ts`:

```ts
export * from './note.entity.js';
```

`dto/create-note.dto.ts`:

```ts
import { ApiProperty } from '@nestjs/swagger';
import { NoteStatusEnum } from '@repo/contracts';
import { IsEnum, MaxLength, MinLength } from 'class-validator';

export class CreateNoteDto {
  @MinLength(1)
  @MaxLength(256)
  public readonly text: string;

  // SWC records the enum object as the type, and an object as the value would then answer 500.
  // Never together with @Type.
  @Reflect.metadata('design:type', String)
  @IsEnum(NoteStatusEnum)
  @ApiProperty({ enum: NoteStatusEnum })
  public readonly status: NoteStatusEnum;
}
```

`dto/select-notes.dto.ts`:

```ts
import { IsInt, IsOptional, Max, Min } from 'class-validator';

export class SelectNotesDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  public readonly page?: number = 1;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  public readonly take?: number = 50;
}
```

`dto/pagination-notes.dto.ts`:

```ts
import { PaginationMixin } from '../../../common/dto/index.js';

import { NoteEntity } from '../entities/index.js';

export class PaginationNotesDto extends PaginationMixin(NoteEntity) {
  constructor([result, total]: [NoteEntity[], number]) {
    super();
    Object.assign(this, { result, total });
  }
}
```

`dto/index.ts`:

```ts
export * from './create-note.dto.js';
export * from './pagination-notes.dto.js';
export * from './select-notes.dto.js';
```

`notes.service.ts`. Every query is limited to the owner, and somebody else's note is a 404, not a 403:

```ts
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ErrorTypeEnum } from '@repo/contracts';
import { Repository } from 'typeorm';

import type { UserEntity } from '../users/entities/index.js';

import { PaginationNotesDto, type CreateNoteDto, type SelectNotesDto } from './dto/index.js';
import { NoteEntity } from './entities/index.js';

type Owner = Pick<UserEntity, 'id'>;

@Injectable()
export class NotesService {
  constructor(@InjectRepository(NoteEntity) private readonly notes: Repository<NoteEntity>) {}

  public async createOne(owner: Owner, { text, status }: CreateNoteDto): Promise<NoteEntity> {
    const { id } = await this.notes.save({ text, status, owner: { id: owner.id } });
    return this.selectOne(owner, id);
  }

  public async selectAll(
    owner: Owner,
    { page, take }: SelectNotesDto,
  ): Promise<PaginationNotesDto> {
    const found = await this.notes.findAndCount({
      where: { owner: { id: owner.id } },
      // The id decides between equal times, or notes could change places between pages.
      order: { createdAt: 'ASC', id: 'ASC' },
      skip: take * (page - 1),
      take,
    });
    return new PaginationNotesDto(found);
  }

  public async selectOne(owner: Owner, id: string): Promise<NoteEntity> {
    const note = await this.notes.findOneBy({ id, owner: { id: owner.id } });
    if (!note) throw new NotFoundException(ErrorTypeEnum.NOTE_NOT_FOUND);
    return note;
  }

  public async deleteOne(owner: Owner, id: string): Promise<NoteEntity> {
    const note = await this.selectOne(owner, id);
    await this.notes.delete(id);
    return note;
  }
}
```

While the database is down, the token guard answers 503 before any of this runs. In a method for an endpoint without the
guard, add `.catch((error) => { throw databaseFailure(this.logger, error, error); })` to the query, as
`users.service.ts` does, or it answers 500.

`notes.controller.ts`. For admins only, add `@UseRole(UserRoleEnum.ADMIN)` from `common/decorators` to a method;
it works only together with the guard:

```ts
import {
  Body,
  ClassSerializerInterceptor,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';

import { User } from '../../common/decorators/index.js';
import { ID } from '../../common/dto/index.js';

import { JwtAuthGuard } from '../auth/guards/index.js';
import { UserEntity } from '../users/entities/index.js';

import { CreateNoteDto, PaginationNotesDto, SelectNotesDto } from './dto/index.js';
import { NoteEntity } from './entities/index.js';
import { NotesService } from './notes.service.js';

@ApiBearerAuth()
@ApiTags('notes')
@Controller('notes')
@UseGuards(JwtAuthGuard)
@UseInterceptors(ClassSerializerInterceptor)
export class NotesController {
  constructor(private readonly notesService: NotesService) {}

  @Post()
  public async createOne(
    @User() owner: UserEntity,
    @Body() data: CreateNoteDto,
  ): Promise<NoteEntity> {
    return this.notesService.createOne(owner, data);
  }

  @Get()
  public async selectAll(
    @User() owner: UserEntity,
    @Query() options: SelectNotesDto,
  ): Promise<PaginationNotesDto> {
    return this.notesService.selectAll(owner, options);
  }

  @Get(':id')
  public async selectOne(@User() owner: UserEntity, @Param() { id }: ID): Promise<NoteEntity> {
    return this.notesService.selectOne(owner, id);
  }

  @Delete(':id')
  public async deleteOne(@User() owner: UserEntity, @Param() { id }: ID): Promise<NoteEntity> {
    return this.notesService.deleteOne(owner, id);
  }
}
```

`notes.module.ts`:

```ts
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { NoteEntity } from './entities/index.js';
import { NotesController } from './notes.controller.js';
import { NotesService } from './notes.service.js';

@Module({
  imports: [TypeOrmModule.forFeature([NoteEntity])],
  controllers: [NotesController],
  providers: [NotesService],
  exports: [NotesService],
})
export class NotesModule {}
```

`index.ts`:

```ts
export * from './notes.module.js';
export * from './notes.service.js';
```

## 4. Register it, in two places

- `apps/api/src/database/options.ts`: import `NoteEntity` and add it to `entities`.
- `apps/api/src/app.module.ts`: import `NotesModule` and add it to `imports`.

If the project already has files in `apps/api/src/database/migrations`, it needs a migration now: see
`.claude/skills/create-migration/SKILL.md`.

## 5. Check

```sh
npm test -w @repo/api -- src/modules/notes
npm run typecheck && npm run lint && npm run format:check
npm test
npm run test:e2e
```

404 instead of 201 means the module isn't in `app.module.ts`. 500 means the entity isn't in `options.ts`: the
log of `npm run dev` then says `No metadata for "NoteEntity" was found`.

Then describe the endpoints and the table in `SPEC.md`, in the same commit.
