CREATE TABLE `scheduled_messages` (
	`id` int AUTO_INCREMENT NOT NULL,
	`conversationId` int NOT NULL,
	`senderId` int NOT NULL,
	`body` text NOT NULL,
	`scheduledAt` timestamp NOT NULL,
	`status` enum('scheduled','sent','canceled','failed') NOT NULL DEFAULT 'scheduled',
	`messageId` int,
	`lastError` varchar(240),
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`sentAt` timestamp,
	`canceledAt` timestamp,
	CONSTRAINT `scheduled_messages_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE INDEX `scheduled_due_idx` ON `scheduled_messages` (`status`,`scheduledAt`,`id`);--> statement-breakpoint
CREATE INDEX `scheduled_sender_idx` ON `scheduled_messages` (`senderId`,`conversationId`,`status`,`scheduledAt`);