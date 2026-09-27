import { prisma } from './config/prisma'; // Đã sửa đường dẫn import
import { app } from './app';
const PORT = Number(process.env.PORT || 5000);
if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
  throw new Error(`PORT không hợp lệ: ${process.env.PORT}`);
}

const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`🚀 Server đang chạy tại cổng ${PORT}`);
  console.log(`🌍 Health check: http://localhost:${PORT}/api/health`);
});

// Tắt server an toàn (Graceful Shutdown)
const handleShutdown = async () => {
  server.close(async () => {
    try {
      await prisma.$disconnect();
    } finally {
      process.exit(0);
    }
  });
  // Ép thoát sau 10s nếu còn kết nối treo
  setTimeout(() => process.exit(1), 10000).unref();
};
process.on('SIGTERM', handleShutdown);
process.on('SIGINT', handleShutdown);
process.on('unhandledRejection', (reason) => {
  console.error('[unhandledRejection]', reason);
});
process.on('uncaughtException', (err) => {
  // State sau uncaughtException có thể đã hỏng (Prisma gãy giữa chừng):
  // thoát để orchestrator restart sạch thay vì chạy tiếp trong trạng thái què.
  console.error('[uncaughtException]', err);
  process.exit(1);
});