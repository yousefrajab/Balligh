-- Early warning: public-health alerts per area.
CREATE TABLE `health_alerts` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `areaId` INTEGER NOT NULL,
    `level` ENUM('WATCH', 'WARNING', 'ALERT') NOT NULL,
    `peakLevel` ENUM('WATCH', 'WARNING', 'ALERT') NOT NULL,
    `score` DOUBLE NOT NULL,
    `hazards` JSON NOT NULL,
    `signals` JSON NOT NULL,
    `openedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    `acknowledgedAt` DATETIME(3) NULL,
    `acknowledgedById` INTEGER NULL,
    `note` VARCHAR(500) NULL,
    `resolvedAt` DATETIME(3) NULL,

    INDEX `health_alerts_areaId_resolvedAt_idx`(`areaId`, `resolvedAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `health_alerts` ADD CONSTRAINT `health_alerts_areaId_fkey` FOREIGN KEY (`areaId`) REFERENCES `areas`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `health_alerts` ADD CONSTRAINT `health_alerts_acknowledgedById_fkey` FOREIGN KEY (`acknowledgedById`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
