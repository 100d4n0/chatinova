ALTER TABLE `users`
  ADD COLUMN `suspensionPermanent` boolean NOT NULL DEFAULT false AFTER `suspendedUntil`;--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `suspension_history` (
  `id` int NOT NULL AUTO_INCREMENT,
  `userId` int NOT NULL,
  `actorId` int NOT NULL,
  `action` enum('suspended','reactivated') NOT NULL,
  `permanent` boolean NOT NULL DEFAULT false,
  `suspendedUntil` timestamp NULL,
  `reason` varchar(500) NOT NULL,
  `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `suspension_history_user_idx` (`userId`,`createdAt`),
  KEY `suspension_history_actor_idx` (`actorId`,`createdAt`)
);
