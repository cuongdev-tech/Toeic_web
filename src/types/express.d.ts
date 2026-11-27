import { Request } from 'express';

declare global {
  namespace Express {
    interface Request {
      user?: {
        id: string;
        role: string;
        tokenType?: string;
        jti?: string;
        iat?: number;
        exp?: number;
      };
    }
  }
}
