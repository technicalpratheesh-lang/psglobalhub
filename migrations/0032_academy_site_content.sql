-- DearCare Academy website: management's corrected content (December 2026). Editable afterwards under Academy website.
INSERT INTO site_settings (key, value) VALUES ('hero_title', 'Building Skills. Creating Healthcare Careers.') ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP;
INSERT INTO site_settings (key, value) VALUES ('hero_badge', 'Bringing Out Your Best') ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP;
INSERT INTO site_settings (key, value) VALUES ('hero_subtitle', 'DearCare Academy, Kozhikode, provides career-focused healthcare and caregiver education through structured classroom learning, practical training, internship opportunities and career guidance.') ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP;
INSERT INTO site_settings (key, value) VALUES ('about_title', 'About Us') ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP;
INSERT INTO site_settings (key, value) VALUES ('about_text', 'DearCare Academy is committed to developing skilled, compassionate and responsible healthcare professionals through structured education, practical training and professional development.

Our objective is to equip students with the knowledge, practical skills and confidence required to pursue suitable career opportunities in the healthcare and caregiving sectors.

Our Mission: To empower individuals through quality healthcare education, practical skill development and professional guidance, promoting compassionate and responsible patient care.

Our Training Infrastructure: DearCare Academy’s training centre in Kozhikode features dedicated classrooms and a practical skills laboratory designed to support healthcare and caregiver education.

Practical Internship & Placement Assistance: DearCare Academy provides practical training, internship opportunities, career guidance, interview preparation and placement assistance. Employment opportunities are subject to individual qualifications, skills, performance, interview outcomes and employer requirements. Placement assistance does not constitute a job guarantee.

Academic & Institutional Partnerships: DearCare Academy welcomes collaboration with educational institutions, healthcare organisations, training providers and industry partners to develop skilled healthcare professionals and expand career opportunities.') ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP;
INSERT INTO site_settings (key, value) VALUES ('why_points', 'Career-focused | Healthcare and caregiver education with structured classroom learning
Practical training | Skills practice and internship opportunities
Career guidance | Interview preparation and professional development
Placement assistance | Practical internship and placement assistance. It is not a job guarantee.') ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP;
INSERT INTO site_settings (key, value) VALUES ('address_head', 'DearCare Academy
65/265 Amar Building (Third Floor), Above Canara Bank
Chakkorathu Kulam, Kannur Road, West Nadakkavu
Kozhikode, Kerala 673011
Phone: 96454 00039, 96454 00037') ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP;
INSERT INTO site_settings (key, value) VALUES ('address_study', '') ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP;
INSERT INTO site_settings (key, value) VALUES ('map_embed', 'https://maps.google.com/maps?q=DearCare%20Academy%2C%20Amar%20Building%2C%20West%20Nadakkavu%2C%20Kozhikode%20673011&output=embed') ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP;
INSERT INTO site_settings (key, value) VALUES ('email', 'dearcareacademy@gmail.com') ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP;
INSERT INTO site_settings (key, value) VALUES ('seo_description', 'Healthcare and caregiver education in Kozhikode: classroom learning, practical training, internship opportunities, career guidance and placement assistance.') ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP;
-- no "100% placement" figure
UPDATE site_settings SET value = TRIM(REPLACE(REPLACE(value, char(10) || '100% | Placement assistance', ''), '100% | Placement assistance', ''), char(10)) WHERE key = 'stats';
-- sample testimonials, placeholder partner logos and unverified recognition claims are hidden, not deleted
UPDATE site_testimonials SET published = 0 WHERE name IN ('Lakshmi K.', 'Priya M.', 'Meera S.');
UPDATE site_partners SET published = 0 WHERE logo_key LIKE '/assets/partners/%';
UPDATE site_faqs SET published = 0 WHERE question = 'Are your certificates recognised?';
UPDATE site_faqs SET question = 'Do you provide placement assistance after course completion?', answer = 'Yes. DearCare Academy provides career guidance, interview preparation and placement assistance. Employment depends on individual competence, interview performance and employer requirements.' WHERE question = 'Do you provide placement assistance after the course?';
UPDATE courses SET highlights = REPLACE(REPLACE(REPLACE(highlights, 'Recognised certificate with job assistance', 'Course certificate with placement assistance'), 'Recognised certificate |', 'Course certificate |'), 'Certification & support |', 'Certificate & support |') WHERE show_on_website = 1;
