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

  /**
   * Any endpoint that needs the database, while it can't be reached
   */
  SERVICE_UNAVAILABLE = 'SERVICE_UNAVAILABLE',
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
  /** An object with the failed checks when `/status` answers 503. */
  error?: string | Record<string, { status: string }>;
  statusCode: number;
  /** A text for an unexpected error and for an upload that isn't multipart, and else a list. */
  message: string | string[];
}

export interface Paginated<T> {
  result: T[];
  total: number;
}

/** Whole, as in lists and reads. `select` leaves out the rest, and a DELETE answers without `id`. */
export interface FileDto {
  id: string;
  title: string;
  filename: string;
  fileSize: string;
  mimetype: string;
  encoding: string;
  extname: string;
  /** Only in the answer to the upload. */
  owner?: Pick<UserDto, 'id' | 'role'>;
  createdAt: string;
  updatedAt: string;
}

/** Whole, as in lists and reads. `select` leaves out the rest, and a DELETE answers without `id`. */
export interface UserDto {
  id: string;
  role: UserRoleEnum;
  firstName: string;
  lastName: string;
  email: string;
  /** The address of an image. Missing with `select` or `eager=false`, and in the answer to a DELETE. */
  cover?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AuthTokenDto {
  expiresIn: number;
  token: string;
  role: UserRoleEnum;
}
