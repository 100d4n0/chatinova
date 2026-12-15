CREATE TABLE `app_settings` (
	`id` int NOT NULL DEFAULT 1,
	`mobileApiUrl` varchar(2048),
	`smsGatewayUrl` varchar(2048),
	`smsGatewayApiKeyEncrypted` text,
	`updatedBy` int,
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `app_settings_id` PRIMARY KEY(`id`)
);
