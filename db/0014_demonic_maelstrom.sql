ALTER TABLE `conversations` ADD `disappearingTtlSeconds` int;--> statement-breakpoint
ALTER TABLE `messages` ADD `expiresAt` timestamp;