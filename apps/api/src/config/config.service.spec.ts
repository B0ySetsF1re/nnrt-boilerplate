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

  describe('getString', () => {
    it.each(['12345678901234567890', '1e5', 'true', 'string'])('should not change %s', (value) => {
      process.env.MOCK_TEXT = value;
      expect(service.getString('MOCK_TEXT')).toBe(value);
    });

    it('should be return type error', () => {
      process.env.MOCK_EMPTY = '';
      for (const key of ['MOCK_TYPE_ERROR', 'MOCK_EMPTY']) {
        expect(() => service.getString(key)).toThrow(
          new TypeError(`The ${key} cannot be undefined`),
        );
      }
    });
  });

  describe('getString with a fallback', () => {
    it('should be return it for a missing or empty variable only', () => {
      process.env.MOCK_EMPTY = '';
      expect(service.getString('MOCK_TYPE_ERROR', 'none')).toBe('none');
      expect(service.getString('MOCK_EMPTY', '')).toBe('');
      expect(service.getString('MOCK_NUMBER', 'none')).toBe('123456');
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
