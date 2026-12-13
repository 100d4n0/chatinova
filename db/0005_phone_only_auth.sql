ALTER TABLE `users` MODIFY COLUMN `email` varchar(320) NULL;--> statement-breakpoint
ALTER TABLE `users` MODIFY COLUMN `passwordHash` varchar(255) NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `phoneVerifiedAt` timestamp NULL;
