-- Where links in a user's notifications should point (the address they use the site from).
ALTER TABLE `users` ADD COLUMN `linkOrigin` VARCHAR(200) NULL;
