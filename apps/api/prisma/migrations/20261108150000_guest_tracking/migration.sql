-- Visitors report without an account and follow it through a private link (token stored hashed).
ALTER TABLE `reports` ADD COLUMN `trackingTokenHash` VARCHAR(100) NULL;
CREATE UNIQUE INDEX `reports_trackingTokenHash_key` ON `reports`(`trackingTokenHash`);
