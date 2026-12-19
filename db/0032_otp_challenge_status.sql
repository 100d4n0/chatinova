ALTER TABLE `otp_challenges` ADD COLUMN `status` enum('pending','used','expired') NOT NULL DEFAULT 'pending';
--> statement-breakpoint
UPDATE `otp_challenges` SET `status` = 'used' WHERE `consumedAt` IS NOT NULL;
--> statement-breakpoint
UPDATE `otp_challenges` SET `status` = 'expired' WHERE `consumedAt` IS NULL AND `expiresAt` <= UTC_TIMESTAMP();
