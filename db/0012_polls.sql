CREATE TABLE `poll_options` (
	`id` int AUTO_INCREMENT NOT NULL,
	`messageId` int NOT NULL,
	`label` varchar(100) NOT NULL,
	`position` int NOT NULL,
	CONSTRAINT `poll_options_id` PRIMARY KEY(`id`),
	CONSTRAINT `poll_options_message_position_idx` UNIQUE(`messageId`,`position`)
);
--> statement-breakpoint
CREATE TABLE `poll_votes` (
	`id` int AUTO_INCREMENT NOT NULL,
	`messageId` int NOT NULL,
	`optionId` int NOT NULL,
	`userId` int NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `poll_votes_id` PRIMARY KEY(`id`),
	CONSTRAINT `poll_votes_message_user_idx` UNIQUE(`messageId`,`userId`)
);
--> statement-breakpoint
CREATE TABLE `polls` (
	`id` int AUTO_INCREMENT NOT NULL,
	`messageId` int NOT NULL,
	`closedAt` timestamp,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `polls_id` PRIMARY KEY(`id`),
	CONSTRAINT `polls_message_idx` UNIQUE(`messageId`)
);
--> statement-breakpoint
ALTER TABLE `messages` MODIFY COLUMN `kind` enum('text','image','video','file','audio','system','poll') NOT NULL DEFAULT 'text';--> statement-breakpoint
CREATE INDEX `poll_options_message_idx` ON `poll_options` (`messageId`);--> statement-breakpoint
CREATE INDEX `poll_votes_option_idx` ON `poll_votes` (`optionId`);