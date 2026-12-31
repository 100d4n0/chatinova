CREATE TABLE IF NOT EXISTS `admin_update_jobs` (
  `id` varchar(32) NOT NULL,
  `type` enum('database','web','full') NOT NULL,
  `requestedVersion` varchar(128) NOT NULL,
  `status` enum('queued','running','succeeded','failed','rolled_back') NOT NULL DEFAULT 'queued',
  `summary` varchar(1000) NULL,
  `logs` text NULL,
  `requestedBy` int NOT NULL,
  `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `startedAt` timestamp NULL,
  `finishedAt` timestamp NULL,
  `updatedAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `admin_update_jobs_status_idx` (`status`,`createdAt`),
  KEY `admin_update_jobs_requested_by_idx` (`requestedBy`)
);--> statement-breakpoint
CREATE INDEX `admin_update_jobs_running_idx` ON `admin_update_jobs` (`status`);
