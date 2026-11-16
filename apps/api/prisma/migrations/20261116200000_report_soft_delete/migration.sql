-- AlterTable
ALTER TABLE `reports` ADD COLUMN `deletedAt` DATETIME(3) NULL,
    ADD COLUMN `deletedBy` VARCHAR(10) NULL;

-- CreateIndex
CREATE INDEX `reports_deletedAt_idx` ON `reports`(`deletedAt`);

