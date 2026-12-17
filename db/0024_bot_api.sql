CREATE TABLE `bot_accounts` (
  `id` int AUTO_INCREMENT NOT NULL,
  `ownerId` int NOT NULL,
  `userId` int NOT NULL,
  `name` varchar(80) NOT NULL,
  `tokenHash` varchar(64) NOT NULL,
  `tokenPrefix` varchar(24) NOT NULL,
  `webhookUrl` varchar(2048),
  `enabled` boolean NOT NULL DEFAULT true,
  `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT `bot_accounts_pk` PRIMARY KEY(`id`),
  CONSTRAINT `bot_accounts_user_unique` UNIQUE(`userId`),
  CONSTRAINT `bot_accounts_token_unique` UNIQUE(`tokenHash`),
  INDEX `bot_accounts_owner_idx` (`ownerId`)
);
--> statement-breakpoint
CREATE TABLE `bot_rules` (
  `id` int AUTO_INCREMENT NOT NULL,
  `botId` int NOT NULL,
  `triggerType` enum('keyword','contains','any') NOT NULL,
  `triggerText` varchar(160),
  `responseText` varchar(4000) NOT NULL,
  `priority` int NOT NULL DEFAULT 100,
  `enabled` boolean NOT NULL DEFAULT true,
  `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT `bot_rules_pk` PRIMARY KEY(`id`),
  INDEX `bot_rules_bot_idx` (`botId`,`enabled`,`priority`)
);
