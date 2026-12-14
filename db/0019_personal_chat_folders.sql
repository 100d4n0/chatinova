CREATE TABLE `personal_conversation_folders` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`conversationId` int NOT NULL,
	`folderId` int NOT NULL,
	CONSTRAINT `personal_conversation_folders_id` PRIMARY KEY(`id`),
	CONSTRAINT `personal_conv_folder_owner_conversation_idx` UNIQUE(`userId`,`conversationId`)
);
--> statement-breakpoint
CREATE TABLE `personal_folders` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`name` varchar(48) NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `personal_folders_id` PRIMARY KEY(`id`),
	CONSTRAINT `personal_folders_owner_name_idx` UNIQUE(`userId`,`name`),
	CONSTRAINT `personal_folders_id_owner_idx` UNIQUE(`id`,`userId`)
);
--> statement-breakpoint
CREATE INDEX `personal_conv_folder_owner_folder_idx` ON `personal_conversation_folders` (`userId`,`folderId`);--> statement-breakpoint
CREATE INDEX `personal_folders_owner_idx` ON `personal_folders` (`userId`);