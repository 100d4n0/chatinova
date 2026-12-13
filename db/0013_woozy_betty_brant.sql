CREATE TABLE `stories` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`kind` enum('text','image','video') NOT NULL,
	`body` varchar(500),
	`attachmentKey` varchar(512),
	`attachmentMime` varchar(128),
	`expiresAt` timestamp NOT NULL,
	`deletedAt` timestamp,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `stories_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE INDEX `stories_user_expiry_idx` ON `stories` (`userId`,`expiresAt`);--> statement-breakpoint
CREATE INDEX `stories_expiry_idx` ON `stories` (`expiresAt`);