import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import express, { Application, Request, Response } from 'express';
import cors from 'cors';
import masterRouter from './routes/index';
import { errorHandler } from './middlewares/error.middleware';
import { prisma } from './config/prisma';
import path from 'node:path';


const app: Application = express();
const proxyHops = Number(process.env.TRUST_PROXY_HOPS ?? 0);
if (!Number.isInteger(proxyHops) || proxyHops < 0 || proxyHops > 8) {
  throw new Error('TRUST_PROXY_HOPS phải là số nguyên từ 0 đến 8.');
}
app.set('trust proxy', proxyHops || false);

// Fail-closed CORS: production bắt buộc có FRONTEND_URL, không mở LAN bừa.
// Dev chỉ nới cho localhost/LAN, không mở mọi Origin (tránh deploy quên NODE_ENV là hở).
const isProd = process.env.NODE_ENV === 'production';
const configuredOrigins = process.env.FRONTEND_URL
  ? process.env.FRONTEND_URL.split(',').map((origin) => origin.trim()).filter(Boolean)
  : [];
if (isProd && configuredOrigins.length === 0) {
  throw new Error('Thiếu FRONTEND_URL ở production. Từ chối boot để tránh gửi link localhost / mở CORS sai.');
}
const allowedOrigins = configuredOrigins.length > 0
  ? configuredOrigins
  : ['http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:4173', 'http://127.0.0.1:4173'];

// Ở dev: chỉ cho localhost + IP LAN + FRONTEND_URL đã cấu hình.
// Ở production: CHỈ cho FRONTEND_URL đã cấu hình (không nới LAN).
const isLocalOrigin = (origin: string) =>
  /^https?:\/\/(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[0-1])\.\d+\.\d+)(:\d+)?$/.test(origin);

app.use((req, res, next) => {
  const requestId = randomUUID();
  const started = Date.now();
  res.setHeader('X-Request-Id', requestId);
  if (isProd) {
    res.on('finish', () => {
      console.info(JSON.stringify({
        requestId, method: req.method, route: typeof req.route?.path === 'string' ? req.route.path : null,
        status: res.statusCode, durationMs: Date.now() - started,
      }));
    });
  }
  next();
});

app.use(
  cors({
    exposedHeaders: ['Retry-After', 'X-Request-Id'],
    origin: (origin, callback) => {
      // Cho qua request không có Origin (curl, mobile app, health check)
      if (!origin) return callback(null, true);
      if (allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      if (!isProd && isLocalOrigin(origin)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
  }),
);
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
app.use('/uploads', express.static(path.join(process.cwd(), 'public', 'uploads'), {
  dotfiles: 'deny',
  index: false,
  maxAge: '7d',
  // Chặn MIME-sniffing: file .png chứa HTML cũng chỉ serve đúng image/png, không render.
  setHeaders: (res) => res.setHeader('X-Content-Type-Options', 'nosniff'),
}));
app.use('/exam-media', express.static(path.join(process.cwd(), 'public', 'exam-media'), {
  dotfiles: 'deny',
  index: false,
  maxAge: '7d',
  setHeaders: (res) => res.setHeader('X-Content-Type-Options', 'nosniff'),
}));

app.get('/api/health', async (_req: Request, res: Response) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.status(200).json({ status: 'success', message: 'API TOEIC Đang Chạy!', database: 'Connected' });
  } catch {
    res.status(503).json({ status: 'error', message: 'Database ngắt kết nối!' });
  }
});

app.use('/api/v1', masterRouter);
app.use((req: Request, res: Response) => {
  // Không echo originalUrl thô (reflected content/log injection): chỉ báo method + prefix chuẩn.
  const safePath = req.path.startsWith('/api/') ? 'API' : 'trang';
  res.status(404).json({ success: false, status: 'error', message: `Không tìm thấy ${safePath} yêu cầu.` });
});
app.use(errorHandler);

export { app };
