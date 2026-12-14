CREATE TABLE `chat_folders` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`name` varchar(40) NOT NULL,
	`position` int NOT NULL DEFAULT 0,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `chat_folders_id` PRIMARY KEY(`id`),
	CONSTRAINT `folders_user_name_idx` UNIQUE(`userId`,`name`)
);
--> statement-breakpoint
CREATE TABLE `folder_conversations` (
	`id` int AUTO_INCREMENT NOT NULL,
	`folderId` int NOT NULL,
	`userId` int NOT NULL,
	`conversationId` int NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `folder_conversations_id` PRIMARY KEY(`id`),
	CONSTRAINT `folder_conversations_user_conversation_idx` UNIQUE(`userId`,`conversationId`)
);
--> statement-breakpoint
CREATE INDEX `folders_user_idx` ON `chat_folders` (`userId`,`position`);--> statement-breakpoint
CREATE INDEX `folder_conversations_folder_idx` ON `folder_conversations` (`folderId`);