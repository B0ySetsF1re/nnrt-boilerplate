import { UserRoleEnum } from '@repo/contracts';
import type { MigrationInterface, QueryRunner } from 'typeorm';

import { UserEntity } from '../../modules/users/entities/index.js';

const data: Partial<UserEntity>[] = [
  {
    id: '067f2f3e-b936-4029-93d6-b2f58ae4f489',
    ppid: '9QAOQ595b3UKpRcscrYJMcCZp9AFNiGJjDtTHaHV47Q=',
    role: UserRoleEnum.ADMIN,
    firstName: 'John',
    lastName: 'Doe',
    email: 'example@e.mail',
    password: '$2b$08$S7ozpKBRFWdaC0WJRZi3wunHwbZZdK4Chx3Ea.2aZTSL0VebkhPO.',
    cover: {
      id: 'f904dcfd-7b1b-4abf-a900-e6ef0d2e44b9',
      title: 'photo_2021-02-09_19-08-45.jpg',
      filename: '40f6b7756228bd740dd93bac63709c50',
      fileSize: '36161',
      mimetype: 'image/jpeg',
      encoding: '7bit',
      extname: '.jpg',
    },
  },
];

export class user1615673396368 implements MigrationInterface {
  public async up({ connection }: QueryRunner): Promise<void> {
    const userEntityRepository = connection.getRepository(UserEntity);
    await userEntityRepository.save(data);
  }

  public async down({ connection }: QueryRunner): Promise<void> {
    await connection.getRepository(UserEntity).delete(data.map(({ id }) => id));
  }
}
