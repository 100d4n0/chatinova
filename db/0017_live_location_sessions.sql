CREATE TABLE `live_location_sessions` (
	`id` int AUTO_INCREMENT NOT NULL,
	`conversationId` int NOT NULL,
	`userId` int NOT NULL,
	`sessionKey` varchar(64) NOT NULL,
	`latitude` double NOT NULL,
	`longitude` double NOT NULL,
	`accuracyMeters` double,
	`startedAt` timestamp NOT NULL,
	`updatedAt` timestamp NOT NULL,
	`expiresAt` timestamp NOT NULL,
	CONSTRAINT `live_location_sessions_id` PRIMARY KEY(`id`),
	CONSTRAINT `live_location_sessions_sessionKey_unique` UNIQUE(`sessionKey`),
	CONSTRAINT `live_location_owner_conversation_idx` UNIQUE(`conversationId`,`userId`)
);
--> statement-breakpoint
CREATE INDEX `live_location_expiry_idx` ON `live_location_sessions` (`expiresAt`);--> statement-breakpoint
CREATE INDEX `live_location_freshness_idx` ON `live_location_sessions` (`conversationId`,`expiresAt`,`updatedAt`);