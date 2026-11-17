-- scrypt hashes (scrypt$N$r$p$salt$hash) are 126 characters; 100 only fitted bcrypt.
ALTER TABLE `users` MODIFY `passwordHash` VARCHAR(255) NOT NULL;
