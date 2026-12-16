CREATE TABLE `admin_operation_metrics` (
	`id` int AUTO_INCREMENT NOT NULL,
	`bucketDay` varchar(10) NOT NULL,
	`operation` varchar(40) NOT NULL,
	`platform` enum('web','mobile','unknown') NOT NULL,
	`outcome` enum('success','failure','rate_limited') NOT NULL,
	`reason` varchar(32) NOT NULL,
	`count` int NOT NULL DEFAULT 0,
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `admin_operation_metrics_id` PRIMARY KEY(`id`),
	CONSTRAINT `admin_operation_metric_key_idx` UNIQUE(`bucketDay`,`operation`,`platform`,`outcome`,`reason`)
);
--> statement-breakpoint
ALTER TABLE `abuse_reports` ADD `storyId` int;--> statement-breakpoint
ALTER TABLE `users` ADD `suspendedUntil` timestamp;--> statement-breakpoint
ALTER TABLE `users` ADD `suspensionReason` varchar(500);--> statement-breakpoint
CREATE INDEX `admin_operation_metric_day_idx` ON `admin_operation_metrics` (`bucketDay`);