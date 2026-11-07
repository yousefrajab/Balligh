-- AlterTable
ALTER TABLE `reports` ADD COLUMN `descriptionOrigin` ENUM('USER', 'AI_DRAFT', 'AI_EDITED') NOT NULL DEFAULT 'USER';
