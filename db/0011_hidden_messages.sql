CREATE TABLE `hidden_messages` (
	`id` int AUTO_INCREMENT NOT NULL,
	`messageId` int NOT NULL,
	`userId` int NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `hidden_messages_id` PRIMARY KEY(`id`),
	CONSTRAINT `hidden_messages_message_user_idx` UNIQUE(`messageId`,`userId`)
);
--> statement-breakpoint
CREATE INDEX `hidden_messages_user_idx` ON `hidden_messages` (`userId`,`messageId`);