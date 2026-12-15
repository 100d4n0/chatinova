CREATE TABLE `story_views` (
	`id` int AUTO_INCREMENT NOT NULL,
	`storyId` int NOT NULL,
	`viewerId` int NOT NULL,
	`viewedAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `story_views_id` PRIMARY KEY(`id`),
	CONSTRAINT `story_views_story_viewer_idx` UNIQUE(`storyId`,`viewerId`)
);
--> statement-breakpoint
CREATE INDEX `story_views_story_idx` ON `story_views` (`storyId`);--> statement-breakpoint
CREATE INDEX `story_views_viewer_idx` ON `story_views` (`viewerId`);