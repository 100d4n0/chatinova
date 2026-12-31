ALTER TABLE `conversation_members`
  MODIFY COLUMN `role` enum('owner','admin','moderator','member','guest') NOT NULL DEFAULT 'member';--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `group_settings` (
  `conversationId` int NOT NULL PRIMARY KEY,
  `approvalRequired` boolean NOT NULL DEFAULT false,
  `allowLinks` boolean NOT NULL DEFAULT true,
  `antiSpamEnabled` boolean NOT NULL DEFAULT false,
  `maxMessages` int NOT NULL DEFAULT 20,
  `windowSeconds` int NOT NULL DEFAULT 60,
  `mediaApprovalRequired` boolean NOT NULL DEFAULT false,
  `updatedBy` int NULL,
  `updatedAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `group_member_permissions` (
  `id` int NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `conversationId` int NOT NULL,
  `userId` int NOT NULL,
  `canSendMessages` boolean NOT NULL DEFAULT true,
  `canSendMedia` boolean NOT NULL DEFAULT true,
  `canSendLinks` boolean NOT NULL DEFAULT true,
  `canModerate` boolean NOT NULL DEFAULT false,
  `updatedBy` int NULL,
  `updatedAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY `group_member_permissions_unique` (`conversationId`, `userId`)
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `group_invites` (
  `id` int NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `conversationId` int NOT NULL,
  `code` varchar(64) NOT NULL UNIQUE,
  `createdBy` int NOT NULL,
  `expiresAt` timestamp NULL,
  `maxUses` int NULL,
  `uses` int NOT NULL DEFAULT 0,
  `revokedAt` timestamp NULL,
  `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY `group_invites_conversation_idx` (`conversationId`, `createdAt`)
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `group_join_requests` (
  `id` int NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `conversationId` int NOT NULL,
  `userId` int NOT NULL,
  `inviteId` int NULL,
  `status` enum('pending','approved','rejected','cancelled') NOT NULL DEFAULT 'pending',
  `reviewedBy` int NULL,
  `reviewedAt` timestamp NULL,
  `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY `group_join_requests_queue_idx` (`conversationId`, `status`, `createdAt`)
);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `group_permission_audit` (
  `id` int NOT NULL AUTO_INCREMENT PRIMARY KEY,
  `conversationId` int NOT NULL,
  `actorId` int NOT NULL,
  `targetUserId` int NULL,
  `action` varchar(80) NOT NULL,
  `detailsJson` text NULL,
  `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY `group_permission_audit_scope_idx` (`conversationId`, `createdAt`)
);
