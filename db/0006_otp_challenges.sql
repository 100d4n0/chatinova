CREATE TABLE `otp_challenges` (
  `phone` varchar(16) NOT NULL,
  `codeHash` varchar(64) NOT NULL,
  `expiresAt` timestamp NOT NULL,
  `attempts` int NOT NULL DEFAULT 0,
  `consumedAt` timestamp NULL,
  `createdAt` timestamp NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`phone`),
  KEY `otp_challenges_expiry_idx` (`expiresAt`)
);
