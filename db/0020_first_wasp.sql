CREATE TABLE `conversation_topics` (
	`id` int AUTO_INCREMENT NOT NULL,
	`conversationId` int NOT NULL,
	`name` varchar(40) NOT NULL,
	`createdBy` int,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `conversation_topics_id` PRIMARY KEY(`id`),
	CONSTRAINT `topics_conversation_name_idx` UNIQUE(`conversationId`,`name`)
);
--> statement-breakpoint
ALTER TABLE `messages` ADD `topicId` int;--> statement-breakpoint
CREATE INDEX `topics_conversation_idx` ON `conversation_topics` (`conversationId`);