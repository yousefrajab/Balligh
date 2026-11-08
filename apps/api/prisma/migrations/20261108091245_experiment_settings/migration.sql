/*
  Warnings:

  - Added the required column `methods` to the `experiments` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE `experiment_samples` ADD COLUMN `condition` VARCHAR(20) NOT NULL DEFAULT 'NORMAL';

-- AlterTable
ALTER TABLE `experiments` ADD COLUMN `error` TEXT NULL,
    ADD COLUMN `finishedAt` DATETIME(3) NULL,
    ADD COLUMN `methods` JSON NOT NULL,
    ADD COLUMN `startedAt` DATETIME(3) NULL,
    ADD COLUMN `thinking` VARCHAR(10) NOT NULL DEFAULT 'default';
