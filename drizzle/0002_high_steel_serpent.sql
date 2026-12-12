CREATE TABLE `call_signals` (
	`id` int AUTO_INCREMENT NOT NULL,
	`callId` varchar(32) NOT NULL,
	`senderId` int NOT NULL,
	`kind` enum('offer','answer','ice') NOT NULL,
	`payload` text NOT NULL,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `call_signals_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `calls` (
	`id` varchar(32) NOT NULL,
	`conversationId` int NOT NULL,
	`callerId` int NOT NULL,
	`calleeId` int NOT NULL,
	`mode` enum('audio','video') NOT NULL,
	`status` enum('ringing','accepted','declined','ended','missed') NOT NULL DEFAULT 'ringing',
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `calls_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE INDEX `call_signals_call_idx` ON `call_signals` (`callId`,`id`);--> statement-breakpoint
CREATE INDEX `calls_caller_idx` ON `calls` (`callerId`,`status`);--> statement-breakpoint
CREATE INDEX `calls_callee_idx` ON `calls` (`calleeId`,`status`);