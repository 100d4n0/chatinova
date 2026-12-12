ALTER TABLE `users` ADD `phone` varchar(16);--> statement-breakpoint
ALTER TABLE `users` ADD CONSTRAINT `users_phone_unique` UNIQUE(`phone`);