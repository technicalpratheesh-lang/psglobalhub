-- Videos uploaded together took their file name as the caption ("WhatsApp Video 2026-..."): clear those.
UPDATE site_videos SET title = '', updated_at = CURRENT_TIMESTAMP
 WHERE title LIKE 'WhatsApp %' OR title LIKE 'VID-%-WA%' OR title LIKE 'VID\_2%' ESCAPE '\' OR title LIKE 'IMG\_%' ESCAPE '\';
