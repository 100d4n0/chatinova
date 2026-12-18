ALTER TABLE `messages`
  MODIFY COLUMN `kind` enum('text','image','video','file','audio','voice','sticker','animation','location','contact','system','poll') NOT NULL DEFAULT 'text';
