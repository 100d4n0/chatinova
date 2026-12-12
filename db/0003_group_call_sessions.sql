CREATE TABLE `group_call_sessions` (
	`conversationId` int NOT NULL,
	`callId` varchar(32),
	`roomName` varchar(64),
	`mode` enum('audio','video') NOT NULL DEFAULT 'audio',
	`status` enum('active','ended') NOT NULL DEFAULT 'ended',
	`startedBy` int,
	`startedAt` timestamp,
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `group_call_sessions_conversationId` PRIMARY KEY(`conversationId`),
	CONSTRAINT `group_call_call_id_idx` UNIQUE(`callId`)
);
