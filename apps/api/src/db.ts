import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { PrismaClient } from './generated/prisma/client.ts';
import { config } from './config.ts';

// The MariaDB driver expects a mariadb:// URL; the same database is configured as mysql:// for Prisma CLI.
const url = config.DATABASE_URL.replace(/^mysql:/, 'mariadb:');

export const prisma = new PrismaClient({ adapter: new PrismaMariaDb(url) });
