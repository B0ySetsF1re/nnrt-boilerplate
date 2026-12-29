/**
 * [description]
 */
export enum ErrorTypeEnum {
  /**
   * AUTH
   */
  AUTH_INCORRECT_CREDENTIALS = 'AUTH_INCORRECT_CREDENTIALS',
  AUTH_INVALID_TOKEN = 'AUTH_INVALID_TOKEN',
  AUTH_UNAUTHORIZED = 'AUTH_UNAUTHORIZED',
  AUTH_FORBIDDEN = 'AUTH_FORBIDDEN',
  AUTH_PASSWORDS_DO_NOT_MATCH = 'AUTH_PASSWORDS_DO_NOT_MATCH',

  /**
   * FILE
   */
  FILE_ALREADY_EXIST = 'FILE_ALREADY_EXIST',
  FILES_NOT_FOUND = 'FILES_NOT_FOUND',
  FILE_NOT_FOUND = 'FILE_NOT_FOUND',

  /**
   * USER
   */
  USER_ALREADY_EXIST = 'USER_ALREADY_EXISTS',
  USERS_NOT_FOUND = 'USERS_NOT_FOUND',
  USER_NOT_FOUND = 'USER_NOT_FOUND',
}

export enum UserRoleEnum {
  ADMIN = 'ADMIN',
  USER = 'USER',
}

export interface ApiSuccess<T> {
  error: string;
  data: T;
}

export interface ApiError {
  error?: string;
  statusCode: number;
  message: string[];
}

export interface Paginated<T> {
  result: T[];
  total: number;
}

export interface FileDto {
  id: string;
  src: string;
  title: string;
  filename: string;
  fileSize: string;
  mimetype: string;
  encoding: string;
  extname: string;
  createdAt: string;
  updatedAt: string;
}

export interface UserDto {
  id: string;
  role: UserRoleEnum;
  firstName: string;
  lastName: string;
  email: string;
  cover?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuthTokenDto {
  expiresIn: number;
  token: string;
  role: UserRoleEnum;
}
