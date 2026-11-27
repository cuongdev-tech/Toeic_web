import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error('Thiếu biến môi trường DATABASE_URL. App dừng để fail-fast thay vì crash muộn ở query đầu tiên.');
}

const globalForPrisma = global as unknown as { prisma: PrismaClient };

function createClient(url: string): PrismaClient {
  const config = new URL(url);
  const schema = config.searchParams.get('schema') ?? 'public';
  config.searchParams.delete('schema');
  const quotedSchema = '"' + schema.replace(/"/g, '""') + '"';
  const adapter = new PrismaPg({
    connectionString: config.href,
    options: `-c search_path=${quotedSchema.replace(/ /g, '\\ ')}`,
  }, { schema });
  return new PrismaClient({ adapter });
}

export const prisma = globalForPrisma.prisma ?? createClient(connectionString);

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma;