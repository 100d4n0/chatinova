INSERT INTO `users` (`openId`, `username`, `phone`, `name`, `loginMethod`, `role`)
VALUES ('system:botnexo', 'botnexo', NULL, 'Bot Nexo', 'bot', 'user')
ON DUPLICATE KEY UPDATE `name` = 'Bot Nexo', `loginMethod` = 'bot';
