CREATE TABLE IF NOT EXISTS `bot_automation_states` (
  `id` int NOT NULL AUTO_INCREMENT,
  `botId` int NOT NULL,
  `conversationId` int NOT NULL,
  `userId` int NOT NULL,
  `flowId` int NULL,
  `stepPosition` int NOT NULL DEFAULT 0,
  `variablesJson` text NOT NULL,
  `attemptCount` int NOT NULL DEFAULT 0,
  `status` enum('active','waiting','handoff','closed') NOT NULL DEFAULT 'active',
  `nextAttemptAt` timestamp NULL,
  `lastInteractionAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `bot_automation_state_key_idx` (`botId`,`conversationId`,`userId`),
  KEY `bot_automation_state_due_idx` (`status`,`nextAttemptAt`)
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `bot_schedules` (
  `id` int NOT NULL AUTO_INCREMENT,
  `botId` int NOT NULL,
  `timezone` varchar(64) NOT NULL DEFAULT 'America/Sao_Paulo',
  `daysJson` varchar(64) NOT NULL DEFAULT '[1,2,3,4,5]',
  `startTime` varchar(5) NOT NULL DEFAULT '08:00',
  `endTime` varchar(5) NOT NULL DEFAULT '18:00',
  `awayText` varchar(4000) NULL,
  `enabled` boolean NOT NULL DEFAULT true,
  `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `bot_schedule_bot_idx` (`botId`)
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `bot_moderation_policies` (
  `id` int NOT NULL AUTO_INCREMENT,
  `botId` int NOT NULL,
  `conversationId` int NULL,
  `antiLink` boolean NOT NULL DEFAULT false,
  `maxMessages` int NOT NULL DEFAULT 8,
  `windowSeconds` int NOT NULL DEFAULT 10,
  `bannedWordsJson` text NOT NULL,
  `autoBan` boolean NOT NULL DEFAULT false,
  `enabled` boolean NOT NULL DEFAULT true,
  `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `bot_moderation_policy_scope_idx` (`botId`,`conversationId`),
  KEY `bot_moderation_policy_bot_idx` (`botId`,`enabled`)
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `bot_moderation_events` (
  `id` int NOT NULL AUTO_INCREMENT,
  `botId` int NOT NULL,
  `conversationId` int NOT NULL,
  `userId` int NOT NULL,
  `messageId` int NOT NULL,
  `reason` varchar(32) NOT NULL,
  `action` varchar(32) NOT NULL,
  `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `bot_moderation_events_scope_idx` (`botId`,`conversationId`,`createdAt`)
);
