import { Test, type TestingModule } from '@nestjs/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ConfigService } from './config.service.js';
import { ConfigMode } from './interfaces/config.interface.js';

const NODE_ENV = process.env.NODE_ENV;
const MOCK_ENV = {
  MOCK_BOOLEAN: 'false',
  MOCK_NUMBER: '123456',
  MOCK_STRING: 'string',
  MOCK_DEST: '/test/dest/',
};

describe('ConfigService - init', () => {
  let service: ConfigService;

  beforeAll(async () => {
    process.env = {
      ...process.env,
      ...MOCK_ENV,
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [ConfigService],
    }).compile();

    service = module.get<ConfigService>(ConfigService);
  });

  afterAll(() => {
    process.env.NODE_ENV = NODE_ENV;
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should start without an env file for the mode', () => {
    process.env.NODE_ENV = 'BROKEN';
    expect(() => new ConfigService()).not.toThrow();
  });
});

describe('ConfigService - Methods', () => {
  let service: ConfigService;

  beforeAll(async () => {
    process.env = {
      ...process.env,
      ...MOCK_ENV,
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [ConfigService],
    }).compile();

    service = module.get<ConfigService>(ConfigService);
  });

  describe('getDest', () => {
    it('should be return destination', () => {
      const dest = `${process.cwd()}${process.env['MOCK_DEST']}`;
      expect(service.getDest('MOCK_DEST')).toBe(dest);
    });

    it('should not depend on PWD', () => {
      const { PWD } = process.env;
      process.env.PWD = '/elsewhere';
      expect(service.getDest('MOCK_DEST')).toBe(`${process.cwd()}${process.env['MOCK_DEST']}`);
      process.env.PWD = PWD;
    });

    it('should be return type error', () => {
      expect(() => service.getDest('MOCK_TYPEERROR')).toThrow(TypeError);
    });
  });

  describe('getMode', () => {
    it('should be return boolean value', () => {
      expect(service.getMode(ConfigMode.test)).toBe(true);
    });
  });

  describe('get', () => {
    it('should be return boolean value', () => {
      expect(service.get('MOCK_BOOLEAN')).toBe(false);
    });

    it('should be return number value', () => {
      expect(service.get('MOCK_NUMBER')).toBe(123456);
    });

    it('should be return string value', () => {
      expect(service.get('MOCK_STRING')).toBe('string');
    });

    it('should be return type error', () => {
      expect(() => service.get('MOCK_TYPE_ERROR')).toThrow(TypeError);
    });

    it('should be return the fallback for a missing or empty variable', () => {
      process.env.MOCK_EMPTY = '';
      expect(service.get('MOCK_TYPE_ERROR', 0)).toBe(0);
      expect(service.get('MOCK_EMPTY', false)).toBe(false);
      expect(service.get('MOCK_NUMBER', 0)).toBe(123456);
    });
  });
});
