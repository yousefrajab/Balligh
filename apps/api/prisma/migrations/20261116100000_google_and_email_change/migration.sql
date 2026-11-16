-- AlterTable
ALTER TABLE `users` ADD COLUMN `googleSub` VARCHAR(64) NULL,
    ADD COLUMN `passwordSet` BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN `pendingEmail` VARCHAR(191) NULL;

-- CreateIndex
CREATE UNIQUE INDEX `users_googleSub_key` ON `users`(`googleSub`);

