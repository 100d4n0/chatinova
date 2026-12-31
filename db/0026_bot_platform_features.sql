CREATE TABLE IF NOT EXISTS `bot_commands` (
  `id` int NOT NULL AUTO_INCREMENT,
  `botId` int NOT NULL,
  `command` varchar(32) NOT NULL,
  `description` varchar(160) NOT NULL,
  `responseText` varchar(4000) NULL,
  `enabled` boolean NOT NULL DEFAULT true,
  `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `bot_commands_bot_command_idx` (`botId`, `command`),
  KEY `bot_commands_bot_idx` (`botId`, `enabled`)
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `bot_menus` (
  `id` int NOT NULL AUTO_INCREMENT,
  `botId` int NOT NULL,
  `title` varchar(120) NOT NULL,
  `body` varchar(4000) NULL,
  `enabled` boolean NOT NULL DEFAULT true,
  `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `bot_menus_bot_idx` (`botId`, `enabled`)
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `bot_menu_buttons` (
  `id` int NOT NULL AUTO_INCREMENT,
  `menuId` int NOT NULL,
  `label` varchar(80) NOT NULL,
  `actionType` enum('callback','url','reply','phone','location') NOT NULL,
  `actionValue` varchar(2048) NOT NULL,
  `position` int NOT NULL DEFAULT 0,
  `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `bot_menu_buttons_menu_idx` (`menuId`, `position`)
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `bot_flows` (
  `id` int NOT NULL AUTO_INCREMENT,
  `botId` int NOT NULL,
  `name` varchar(120) NOT NULL,
  `triggerType` enum('command','keyword','contains','any','callback') NOT NULL,
  `triggerText` varchar(160) NULL,
  `enabled` boolean NOT NULL DEFAULT true,
  `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `bot_flows_bot_idx` (`botId`, `enabled`, `triggerType`)
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `bot_flow_steps` (
  `id` int NOT NULL AUTO_INCREMENT,
  `flowId` int NOT NULL,
  `position` int NOT NULL,
  `kind` enum('message','condition','delay','handoff','end') NOT NULL,
  `payloadJson` text NOT NULL,
  `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `bot_flow_steps_position_idx` (`flowId`, `position`)
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `bot_templates` (
  `id` int NOT NULL AUTO_INCREMENT,
  `botId` int NOT NULL,
  `name` varchar(120) NOT NULL,
  `category` enum('authentication','utility','marketing','custom') NOT NULL DEFAULT 'custom',
  `language` varchar(16) NOT NULL DEFAULT 'pt_BR',
  `body` varchar(4000) NOT NULL,
  `variablesJson` text NULL,
  `status` enum('draft','pending','approved','rejected') NOT NULL DEFAULT 'draft',
  `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updatedAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `bot_templates_bot_name_language_idx` (`botId`, `name`, `language`),
  KEY `bot_templates_bot_status_idx` (`botId`, `status`)
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `bot_callbacks` (
  `id` int NOT NULL AUTO_INCREMENT,
  `botId` int NOT NULL,
  `messageId` int NOT NULL,
  `userId` int NOT NULL,
  `data` varchar(2048) NOT NULL,
  `expiresAt` timestamp NOT NULL,
  `usedAt` timestamp NULL,
  `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `bot_callbacks_lookup_idx` (`botId`, `messageId`, `userId`),
  KEY `bot_callbacks_expiry_idx` (`expiresAt`)
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `bot_webhook_deliveries` (
  `id` int NOT NULL AUTO_INCREMENT,
  `botId` int NOT NULL,
  `event` varchar(64) NOT NULL,
  `payloadJson` text NOT NULL,
  `status` enum('pending','delivered','failed') NOT NULL DEFAULT 'pending',
  `attempts` int NOT NULL DEFAULT 0,
  `lastError` varchar(500) NULL,
  `nextAttemptAt` timestamp NULL,
  `deliveredAt` timestamp NULL,
  `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `bot_webhook_delivery_queue_idx` (`status`, `nextAttemptAt`, `id`),
  KEY `bot_webhook_delivery_bot_idx` (`botId`, `createdAt`)
);
