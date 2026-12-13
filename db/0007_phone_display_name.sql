UPDATE `users`
SET `name` = `phone`
WHERE `phone` IS NOT NULL
  AND `phoneVerifiedAt` IS NOT NULL
  AND (
    `name` IS NULL
    OR `name` = ''
    OR `name` = CONCAT('Usuário ', SUBSTRING(`username`, 2, 6))
  );
