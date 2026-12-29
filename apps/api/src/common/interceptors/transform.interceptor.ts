import { map } from 'rxjs/operators';
import type { Observable } from 'rxjs';
import {
  Injectable,
  HttpStatus,
  type CallHandler,
  type NestInterceptor,
  type ExecutionContext,
} from '@nestjs/common';

/**
 * [description]
 * @param first
 * @param rest
 */
const toCapitalize = ([first, ...rest]: string) => {
  return first.toUpperCase() + rest.join('').toLowerCase();
};

/**
 * [description]
 */
export interface Response<T> {
  error: string;
  data: string[] | T;
}

/**
 * [description]
 */
@Injectable()
export class TransformInterceptor<T> implements NestInterceptor<T, Response<T>> {
  /**
   * [description]
   * @param context
   * @param next
   */
  intercept(context: ExecutionContext, next: CallHandler): Observable<Response<T>> {
    const { statusCode } = context.switchToHttp().getResponse();
    const errorDescription = Object.keys(HttpStatus).find((key) => HttpStatus[key] === statusCode);
    const error = toCapitalize(errorDescription);
    return next.handle().pipe(map((data) => ({ error, data })));
  }
}
