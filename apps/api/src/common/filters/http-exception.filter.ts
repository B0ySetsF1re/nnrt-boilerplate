import { Catch, HttpException, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import type { NodeResponse } from '@nestjs/platform-node';

/**
 * [description]
 */
@Catch(HttpException)
export class HttpExceptionFilter implements ExceptionFilter {
  /**
   * [description]
   */
  catch(exception: HttpException, host: ArgumentsHost): NodeResponse {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<NodeResponse>();
    const statusCode = exception.getStatus();
    const { message, error } = exception.getResponse() as Record<string, any>;
    return response.status(statusCode).send({ error, statusCode, message: [].concat(message) });
  }
}
