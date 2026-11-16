-- AlterTable
ALTER TABLE `users` ADD COLUMN `phoneVerifiedAt` DATETIME(3) NULL,
    ADD COLUMN `telegramChatId` VARCHAR(32) NULL,
    ADD COLUMN `telegramLinkedAt` DATETIME(3) NULL;

-- CreateTable
CREATE TABLE `notification_deliveries` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `userId` INTEGER NOT NULL,
    `type` VARCHAR(40) NOT NULL,
    `channel` VARCHAR(10) NOT NULL,
    `status` VARCHAR(10) NOT NULL,
    `error` VARCHAR(255) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `notification_deliveries_userId_createdAt_idx`(`userId`, `createdAt`),
    INDEX `notification_deliveries_channel_createdAt_idx`(`channel`, `createdAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE UNIQUE INDEX `users_telegramChatId_key` ON `users`(`telegramChatId`);

-- AddForeignKey
ALTER TABLE `notification_deliveries` ADD CONSTRAINT `notification_deliveries_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

