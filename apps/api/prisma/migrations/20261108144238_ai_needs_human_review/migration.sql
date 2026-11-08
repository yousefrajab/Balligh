-- AlterTable
ALTER TABLE `ai_analyses` ADD COLUMN `needsHumanReview` BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN `reviewReasons` JSON NULL;
