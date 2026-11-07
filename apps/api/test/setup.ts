import { afterAll, beforeEach } from 'vitest';
import { prisma } from '../src/db.ts';
import { seed } from '../prisma/seed.ts';

/** Every test file starts from an empty, freshly seeded database. */
export async function resetDatabase() {
  const tables = await prisma.$queryRaw<{ name: string }[]>`
    SELECT table_name AS name FROM information_schema.tables
    WHERE table_schema = DATABASE() AND table_name <> '_prisma_migrations'`;
  // FOREIGN_KEY_CHECKS is per connection: run everything on one connection (an interactive transaction).
  await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 0');
    for (const { name } of tables) await tx.$executeRawUnsafe(`DELETE FROM \`${name}\``);
    for (const { name } of tables) await tx.$executeRawUnsafe(`ALTER TABLE \`${name}\` AUTO_INCREMENT = 1`);
    await tx.$executeRawUnsafe('SET FOREIGN_KEY_CHECKS = 1');
  }, { timeout: 60_000 });
  await seed();
}

let seeded = false;
beforeEach(async () => {
  if (!seeded) {
    await resetDatabase();
    seeded = true;
  }
});

afterAll(async () => {
  await prisma.$disconnect();
});
