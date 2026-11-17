-- Two-step sign-in (authenticator app).
ALTER TABLE `users`
  ADD COLUMN `totpSecret` VARCHAR(255) NULL,
  ADD COLUMN `totpEnabledAt` DATETIME(3) NULL,
  ADD COLUMN `totpLastStep` INTEGER NULL,
  ADD COLUMN `totpRecoveryCodes` JSON NULL;
