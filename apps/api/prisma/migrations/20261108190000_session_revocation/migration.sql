-- AlterTable
ALTER TABLE `users` ADD COLUMN `sessionsRevokedAt` DATETIME(3) NULL;

-- CreateTable
CREATE TABLE `revoked_sessions` (
    `jti` VARCHAR(64) NOT NULL,
    `expiresAt` DATETIME(3) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `revoked_sessions_expiresAt_idx`(`expiresAt`),
    PRIMARY KEY (`jti`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

