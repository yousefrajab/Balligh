-- AlterTable
ALTER TABLE `reports` MODIFY `descriptionOrigin` ENUM('VOICE', 'USER', 'AI_DRAFT', 'AI_EDITED') NOT NULL DEFAULT 'USER';

