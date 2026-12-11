-- Academy website CMS: everything the public website shows is edited from the dashboard (Website section).
-- File columns hold either an R2 key (uploaded from the dashboard, under site/) or a path starting with "/"
-- for files that ship with the website itself (seeded content below).

CREATE TABLE site_settings (
  key TEXT PRIMARY KEY,
  value TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Course pages on the website reuse the academy courses table
ALTER TABLE courses ADD COLUMN slug TEXT;
ALTER TABLE courses ADD COLUMN tagline TEXT;
ALTER TABLE courses ADD COLUMN summary TEXT;
ALTER TABLE courses ADD COLUMN description TEXT;
ALTER TABLE courses ADD COLUMN duration_label TEXT;
ALTER TABLE courses ADD COLUMN age_limit TEXT;
ALTER TABLE courses ADD COLUMN image_key TEXT;
ALTER TABLE courses ADD COLUMN highlights TEXT;   -- one per line: Title | text
ALTER TABLE courses ADD COLUMN curriculum TEXT;   -- one module per line: Module title | point; point; point
ALTER TABLE courses ADD COLUMN careers TEXT;      -- one per line
ALTER TABLE courses ADD COLUMN show_on_website INTEGER NOT NULL DEFAULT 0;
ALTER TABLE courses ADD COLUMN website_order INTEGER NOT NULL DEFAULT 0;
ALTER TABLE courses ADD COLUMN featured INTEGER NOT NULL DEFAULT 0;
ALTER TABLE courses ADD COLUMN show_fee INTEGER NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX idx_courses_slug ON courses(slug) WHERE slug IS NOT NULL;

CREATE TABLE site_videos (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL, description TEXT,
  youtube_url TEXT, file_key TEXT, thumb_key TEXT,
  course_id INTEGER REFERENCES courses(id),
  sort INTEGER NOT NULL DEFAULT 0, published INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE site_testimonials (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL, role TEXT, quote TEXT NOT NULL, photo_key TEXT,
  rating INTEGER NOT NULL DEFAULT 5,
  sort INTEGER NOT NULL DEFAULT 0, published INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE site_faqs (
  id INTEGER PRIMARY KEY,
  question TEXT NOT NULL, answer TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0, published INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE site_partners (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL, logo_key TEXT, url TEXT,
  sort INTEGER NOT NULL DEFAULT 0, published INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE site_gallery (
  id INTEGER PRIMARY KEY,
  title TEXT, image_key TEXT NOT NULL, category TEXT,
  sort INTEGER NOT NULL DEFAULT 0, published INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE site_posts (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL, slug TEXT NOT NULL UNIQUE,
  excerpt TEXT, body TEXT, cover_key TEXT,
  published INTEGER NOT NULL DEFAULT 0, published_on TEXT,
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE site_subscribers (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Form spam limit (hashed IP per form per hour)
CREATE TABLE site_form_hits (
  id INTEGER PRIMARY KEY,
  ip_hash TEXT NOT NULL, form TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_site_hits ON site_form_hits(ip_hash, form, created_at);

-- Website forms land in the dashboard
ALTER TABLE enquiries ADD COLUMN email TEXT;
ALTER TABLE enquiries ADD COLUMN course_id INTEGER REFERENCES courses(id);
ALTER TABLE students ADD COLUMN course_id INTEGER REFERENCES courses(id);
ALTER TABLE students ADD COLUMN source TEXT;
ALTER TABLE students ADD COLUMN profile_json TEXT;   -- full online registration form

/* ---------------- seed: content of the current dearcareacademy.com ---------------- */

INSERT INTO site_settings (key, value) VALUES
 ('site_name', 'DearCare Academy'),
 ('logo', '/assets/brand/academy-logo.webp'),
 ('hero_badge', 'Admissions open · Limited seats'),
 ('hero_title', 'Start your career in healthcare today'),
 ('hero_subtitle', 'Industry-recognised training in nursing and patient care, with hands-on practice in partner hospitals and placement support when you finish.'),
 ('hero_image', '/assets/img/hero-nurses.webp'),
 ('stats', '45+ | Days of intensive training
3 | Career-focused courses
10+ | Hospital & care partners
100% | Placement assistance'),
 ('about_title', 'Empowering healthcare excellence'),
 ('about_text', 'DearCare Academy is a healthcare training institute committed to nurturing skilled professionals in nursing and patient care. We combine traditional wisdom with modern healthcare practice, with specialised courses in Ayurveda nursing, healthcare assistance and baby care.

Our programmes pair theory with extensive practical experience, preparing students for careers in hospitals, clinics and specialised care centres. Experienced faculty, well-equipped facilities and strong industry connections mean our students get the best possible education and placement support.'),
 ('about_image', '/assets/img/care-home.webp'),
 ('why_points', 'Industry-focused | Curriculum aligned with what hospitals and care providers need
Hands-on training | Real practice in hospitals, clinics and home-care settings
Expert faculty | Learn from experienced nurses and medical trainers
Placement support | Recognised certificate and job assistance after the course'),
 ('cta_title', 'Ready to start your healthcare career?'),
 ('cta_text', 'Join the next batch. Seats are limited — talk to our admissions team today.'),
 ('phone', '+91 96454 00039'),
 ('whatsapp', '919645400039'),
 ('email', 'dearcareacademy@gmail.com'),
 ('hours', 'Mon – Sat: 9:00 AM – 6:00 PM'),
 ('address_head', 'Head Office
DEARCARE LLP, B Lounge, Door No: 2211, 2/1149/I 100
Hilite Business Park, Olavanna P.O
Kozhikode, Kerala 673019'),
 ('address_study', 'Study Centre
LA GRACE Building, Malaparamba P.O
Wayanad Road, Near IQRAA Hospital
Kozhikode, Kerala 673009'),
 ('map_embed', 'https://maps.google.com/maps?q=Hilite%20Business%20Park%20Kozhikode&output=embed'),
 ('facebook', ''), ('instagram', ''), ('youtube', ''), ('linkedin', ''),
 ('seo_title', 'DearCare Academy — Healthcare & Nursing Training Institute in Kozhikode, Kerala'),
 ('seo_description', 'Industry-recognised GDA, home care and Ayurvedic nursing courses with hands-on hospital training and placement assistance. Kozhikode, Kerala.'),
 ('footer_text', 'Transform your passion for healthcare into a rewarding career with DearCare Academy.'),
 ('announcement', '');

UPDATE courses SET show_on_website = 0 WHERE code = 'GDA15';

INSERT INTO courses (entity_id, code, name, duration_days, fee, eligibility, slug, tagline, summary, description, duration_label, age_limit, image_key, highlights, curriculum, careers, show_on_website, website_order, featured) VALUES
(3, 'AGDA', 'General Nursing Assistant (GDA)', 90, 0, 'Plus Two or equivalent. Candidates up to 30 years of age. Educational documents and age proof are required; selection is based on academic record and a personal interview.',
 'gda-general-nursing-assistant', 'Turn your passion for healthcare into a rewarding career',
 'A complete nursing-assistant programme with hospital internships, for hospitals, nursing homes and home care.',
 'Our GDA course prepares you to work as a general nursing assistant in hospitals, clinics, nursing homes and home-care services. You learn patient care from fundamentals to advanced techniques, with 3 to 6 months of hands-on internship in reputed hospitals and healthcare institutions.',
 '3 months + internship', 'Up to 30 years', '/assets/img/course-gda.webp',
 'Industry-focused | Curriculum aligned with healthcare industry demands
Hands-on training | Real-world experience in hospitals, clinics and home care
Expert faculty | Learn from experienced nursing professionals
High job demand | Opportunities in hospitals, nursing homes and home care
Certification & support | Recognised certificate with job assistance',
 'Fundamentals of Healthcare & Patient Care | Principles of healthcare delivery; Patient care management
Basic & Advanced Nursing Care Techniques | Fundamental and advanced nursing procedures
Medical & Clinical Training | Medical procedures and clinical practice
Elderly & Palliative Care | Care for elderly patients; Palliative support
Post-Surgical & Specialised Care | Post-operative care; Specialised conditions
Communication & Emotional Support | Communication strategies; Emotional care
Legal & Ethical Aspects | Healthcare law; Ethics and professional responsibility
Technology & Digital Health | Modern healthcare technology; Digital tools in nursing
Diet & Nutrition | Patient nutrition; Dietary management
Physiotherapy & Rehabilitation | Basic rehabilitation; Physiotherapy support
Psychology & Patient Behaviour | Patient psychology; Managing behaviour
Workouts & Mobility Training | Exercise programmes; Mobility techniques
Medical Equipment Handling | Use and care of medical equipment',
 'General Nursing Assistant in hospitals & clinics
Home nursing & patient care professional
Elderly & palliative caregiver
Post-surgical care assistant
Medical & rehabilitation centre staff', 1, 1, 1),
(3, 'AHCCT', 'Advanced Home Care & Care Giver Training (AHCCT)', 45, 0, '10th or Plus Two. For candidates aged 30 and above.',
 'ahcct-home-care-caregiver', 'Master essential healthcare skills for a rewarding career',
 'A 45-day vocational programme for entry-level home care and caregiving roles, for candidates 30 and above.',
 'Advanced Home Care & Care Giver Training prepares you to work in healthcare as an entry-level assistant. The programme covers patient care, medical assistance and healthcare support through theory and practical training in hospitals, old-age homes, rehabilitation and therapy centres.',
 '45 days', '30 years and above', '/assets/img/course-ahcct.webp',
 '45-day intensive | With flexible learning options
Recognised certificate | Awarded on completion
Real patient care | Training in hospitals and care centres
Career support | Placement assistance and interview preparation',
 'Basic Home Nursing Skills | Personal hygiene & grooming; Mobility support & fall prevention; Bedside care; Basic wound care & dressing
Medical & Clinical Training | Vital signs (BP, pulse, temperature); Medication management; Infection control; First aid & emergency response
Elderly & Palliative Care | Dementia & Alzheimer''s care; End-of-life care & emotional support; Pain management; Nutrition for seniors
Specialised Home Nursing Care | Post-surgical care; Physiotherapy & rehabilitation support; Diabetic & chronic disease care; Respiratory care (oxygen, nebulisation)
Communication & Emotional Support | Patient & family communication; Psychological support; Stress management for caregivers
Legal & Ethical Considerations | Patient rights & confidentiality; Ethical decisions in home care; Documentation & records
Technology & Digital Health | Healthcare apps & telemedicine; Electronic medical records; Assistive devices
Advanced Equipment Training | Operating & maintaining medical equipment; Safety & emergency procedures',
 'Home care assistant
Caregiver in old-age homes
Rehabilitation centre assistant
Therapy centre support staff
Hospital patient-care assistant', 1, 2, 1),
(3, 'ANBC', 'Ayurvedic Nursing & Baby Care', 45, 0, 'SSLC (10th standard). No age limit and no entrance examination.',
 'ayurvedic-nursing-baby-care', 'Master traditional healing and modern care',
 'Ayurvedic wisdom meets modern nursing — maternal, newborn and Panchakarma care in a 45-day practical programme.',
 'Ayurveda Nursing & Baby Care integrates Ayurvedic wisdom with modern nursing practice for holistic care of mothers and infants. You learn maternal and neonatal care, Panchakarma therapies, Marma Vijnan, Kerala special treatments and medicinal plants, through intensive practical training without examinations.',
 '45 days', 'No age limit', '/assets/img/course-ayurveda.webp',
 'Traditional wisdom | Authentic Ayurvedic practice with modern nursing
Practical training | Panchakarma therapies and Kerala special treatments
Specialised care | Maternal and newborn care on Ayurvedic principles
Personal mentorship | One-to-one guidance from experienced practitioners',
 'Introduction to Ayurveda | Fundamental principles; Tridosha & body constitution; Holistic healing
Basic Anatomy & Physiology | Body systems in Ayurveda; Structure and function; Vital organs
Preventive Medicine in Ayurveda | Preventive principles; Seasonal & daily routines; Lifestyle management
Curative Medicine in Ayurveda | Diagnosis methods; Treatment principles; Therapeutic interventions
Panchakarma Therapy in Nursing | Five cleansing procedures; Patient preparation & aftercare
Marma Vijnan (Vital Energy Points) | Vital point anatomy; Therapeutic manipulation; Safety
Kerala Special Treatments | Traditional Kerala therapies; Specialised methods
Knowledge of Medicinal Plants | Identifying herbs; Preparation; Therapeutic properties
Nursing Principles in Ayurveda | Nursing procedures; Care protocols; Documentation
Understanding Sutika Kala | Postpartum care; Recovery; Mother & baby care
Dietary Guidelines | Postpartum nutrition; Meal planning
Ayurvedic Therapies for Healing | Therapeutic massage; Healing & recovery techniques
Newborn Care in Ayurveda | Traditional baby care; Growth & development; Infant massage',
 'Ayurvedic nursing assistant in hospitals & clinics
Specialised baby care professional
Home healthcare provider
Ayurvedic treatment & wellness centre staff
Private practice caregiver', 1, 3, 1);

INSERT INTO site_videos (title, description, file_key, thumb_key, sort) VALUES
 ('Life at DearCare Academy', 'A look inside our training sessions.', '/assets/videos/video1.mp4', '/assets/img/video-thumb-1.webp', 1),
 ('Hands-on clinical practice', 'Students practising patient care.', '/assets/videos/video2.mp4', '/assets/img/video-thumb-2.webp', 2);

INSERT INTO site_testimonials (name, role, quote, sort) VALUES
 ('Lakshmi K.', 'GDA graduate', 'The GDA course at DearCare Academy transformed my career. The practical training and placement support helped me secure a position at a leading hospital. The faculty''s guidance throughout the course was exceptional.', 1),
 ('Priya M.', 'Ayurvedic Nursing & Baby Care graduate', 'The course gave me the perfect blend of traditional wisdom and modern healthcare practice. Hands-on training in different healthcare facilities gave me confidence in my skills.', 2),
 ('Meera S.', 'AHCCT graduate', 'I appreciate the comprehensive training and practical exposure. The course helped me understand patient care deeply, and now I work confidently in a reputed healthcare facility.', 3);

INSERT INTO site_faqs (question, answer, sort) VALUES
 ('What are the eligibility criteria for your courses?', 'Most courses need a minimum of SSLC (10th). The GDA course needs Plus Two and is for candidates up to 30; AHCCT is for candidates 30 and above; Ayurvedic Nursing has no age limit. See each course page for details.', 1),
 ('Do you provide placement assistance after the course?', 'Yes. Every graduate gets placement assistance through our partnerships with hospitals, healthcare centres and clinics across Kerala and beyond.', 2),
 ('How long are the courses?', 'AHCCT and Ayurvedic Nursing run for 45 days. The GDA course runs for 3 months followed by a 3 to 6 month internship. All combine theory with practical training.', 3),
 ('How is the practical training conducted?', 'Practical training takes place in well-equipped hospitals, clinics and specialised care centres, under expert supervision, so you build real-world skills.', 4),
 ('Are your certificates recognised?', 'Our courses are designed around industry standards and our certificates are valued by healthcare employers. Every certificate can be verified online on this website.', 5);

INSERT INTO site_partners (name, logo_key, sort) VALUES
 ('Partner 1', '/assets/partners/partner1.webp', 1), ('Partner 2', '/assets/partners/partner2.webp', 2),
 ('Partner 3', '/assets/partners/partner3.webp', 3), ('Partner 4', '/assets/partners/partner4.webp', 4),
 ('Partner 5', '/assets/partners/partner5.webp', 5), ('Partner 6', '/assets/partners/partner6.webp', 6),
 ('Partner 7', '/assets/partners/partner7.webp', 7), ('Partner 8', '/assets/partners/partner8.webp', 8),
 ('Partner 9', '/assets/partners/partner9.webp', 9), ('Partner 10', '/assets/partners/partner10.webp', 10),
 ('ISO certified', '/assets/partners/ISO.webp', 11);

INSERT INTO site_gallery (title, image_key, category, sort) VALUES
 ('Home care in practice', '/assets/img/care-home.webp', 'Training', 1),
 ('Elderly care', '/assets/img/care-senior.webp', 'Training', 2),
 ('GDA training', '/assets/img/course-gda.webp', 'Courses', 3),
 ('Ayurvedic care', '/assets/img/course-ayurveda.webp', 'Courses', 4),
 ('Caregiver training', '/assets/img/course-ahcct.webp', 'Courses', 5);
