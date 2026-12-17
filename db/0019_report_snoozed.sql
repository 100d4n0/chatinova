ALTER TABLE `abuse_reports` MODIFY COLUMN `status` enum('open','reviewing','snoozed','resolved','dismissed') NOT NULL DEFAULT 'open';
