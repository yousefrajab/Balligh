import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { PrismaClient } from './generated/prisma/client.ts';
import { config } from './config.ts';

// The MariaDB driver expects a mariadb:// URL; the same database is configured as mysql:// for Prisma CLI.
const url = config.DATABASE_URL.replace(/^mysql:/, 'mariadb:');

const READS = new Set(['findMany', 'findFirst', 'findFirstOrThrow', 'findUnique', 'findUniqueOrThrow', 'count', 'groupBy', 'aggregate']);

/**
 * Deleted reports (soft delete: `deletedAt` set) are left out of every read automatically — lists, the
 * map, statistics, exports, detail pages — so no query can forget it. A query that mentions `deletedAt`
 * itself (the admin trash) decides for itself.
 */
export const prisma = new PrismaClient({ adapter: new PrismaMariaDb(url) }).$extends({
  name: 'softDeletedReports',
  query: {
    report: {
      async $allOperations({ operation, args, query }) {
        if (READS.has(operation)) {
          const a = args as { where?: Record<string, unknown> };
          if (!a.where || !('deletedAt' in a.where)) a.where = { ...(a.where ?? {}), deletedAt: null };
        }
        return query(args);
      },
    },
  },
});
