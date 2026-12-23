// Business configuration. Edit labels, roles and permissions here.

export const ROLES: Record<string, string> = {
  owner: 'Owner / MD',
  entity_admin: 'Entity Admin',
  branch_manager: 'Branch / Zonal Manager',
  finance: 'Finance & Accounts',
  reception: 'Reception / Front Office',
  care_coordinator: 'Care & Client Coordinator',
  field_coordinator: 'Field Coordinator',
  faculty: 'Faculty / Trainer',
  nurse: 'Nurse / Field Staff',
  staff: 'Internal staff (daily work entry)',
  student: 'Student',
  client: 'Customer / family',
};

/**
 * Modules each role may open. The owner always has everything.
 * entity_admin sees every branch of their entity; others see their home branch + extra branches.
 */
export const MODULES: Record<string, string[]> = {
  entity_admin: ['*'],
  branch_manager: ['dashboard', 'live', 'care', 'reception', 'field', 'finance', 'finance.approve', 'finance.check', 'payroll', 'reports', 'academy', 'website', 'users', 'staff.approve'],
  finance: ['dashboard', 'finance', 'finance.approve', 'finance.check', 'payroll', 'reports'],
  reception: ['dashboard', 'care', 'reception', 'finance.entry'],
  care_coordinator: ['dashboard', 'live', 'care', 'reception', 'field', 'finance.entry'],
  field_coordinator: ['field.self'],
  faculty: ['academy.teach'],
  nurse: ['field.self'],
  staff: ['field.self'],
  student: ['portal'],
  client: ['customer'],
};

/** Never granted below owner */
export const OWNER_ONLY = ['entities', 'audit', 'settings'];

export const SERVICE_TYPES: Record<string, string> = {
  home_nursing: 'Home Nursing',
  elderly_care: 'Elderly Care',
  home_maid: 'Home Maid / Housekeeping',
  housemaid_nursing: 'Housemaid cum Home Nursing',
  baby_care: 'Baby Care',
  delivery_care: 'Delivery Care',
  hospital_bystander: 'Hospital Bystander',
  nursing_assistance: 'Nursing Assistance (institution)',
  physiotherapy: 'Physiotherapy',
  accident_support: 'Accident Support',
};

export const INCOME_CATEGORIES: Record<string, string> = {
  client_receipt: 'Client receipt',
  course_fee: 'Course fee',
  institution_billing: 'Institution billing',
  advance_recovery: 'Advance / loan recovery',
  inter_entity_in: 'Inter-entity transfer in',
  contra_in: 'Contra (deposit / transfer in)',
  loan_received: 'Loan received',
  other_income: 'Other income',
};

export const EXPENSE_CATEGORIES: Record<string, string> = {
  staff_salary: 'Staff salary',
  faculty_salary: 'Faculty salary',
  office_salary: 'Office salary',
  staff_advance: 'Staff advance / loan',
  staff_incentive: 'Staff incentive / bonus',
  field_allowance: 'Field allowance',
  travel: 'Travel & transport',
  rent: 'Rent',
  utilities: 'Electricity / internet / phone',
  marketing: 'Marketing & ads',
  training_material: 'Training material',
  refund: 'Client / student refund',
  office_expense: 'Office expense',
  stationery: 'Stationery & printing',
  staff_food: 'Staff food / room food',
  donation: 'Donation / charity',
  external_payment: 'Paid for another business / person',
  bank_charges: 'Bank charges',
  tax: 'Tax / statutory',
  inter_entity_out: 'Inter-entity transfer out',
  contra_out: 'Contra (withdrawal / transfer out)',
  loan_repayment: 'Loan repayment',
  other_expense: 'Other expense',
};

export const ALL_CATEGORIES = { ...INCOME_CATEGORIES, ...EXPENSE_CATEGORIES };

/** One-tap groups of day book categories */
export const PAY_GROUPS: Record<string, [string, string[]]> = {
  salary: ['Salary', ['staff_salary', 'faculty_salary', 'office_salary']],
  advance: ['Advances & incentives', ['staff_advance', 'staff_incentive', 'advance_recovery']],
  office: ['Office payments', ['office_expense', 'rent', 'utilities', 'stationery', 'marketing', 'bank_charges', 'tax', 'training_material']],
  travel: ['Travel & food', ['travel', 'field_allowance', 'staff_food']],
  client: ['Client receipts', ['client_receipt', 'institution_billing']],
  fees: ['Course fees', ['course_fee']],
  transfer: ['Transfers & loans', ['contra_in', 'contra_out', 'inter_entity_in', 'inter_entity_out', 'loan_received', 'loan_repayment']],
  other: ['Other', ['other_income', 'other_expense', 'donation', 'refund', 'external_payment']],
};

/** Balance movements only — excluded from profit & loss */
export const NON_PL_CATEGORIES = ['inter_entity_in', 'inter_entity_out', 'contra_in', 'contra_out', 'loan_received', 'loan_repayment', 'staff_advance', 'advance_recovery', 'external_payment'];

/** Expenses tab groups (Finance → Expenses). `counted: false` = shown separately, not part of the day's expense. */
export const EXPENSE_GROUPS: { key: string; label: string; icon: string; color: string; cats: string[]; counted: boolean; staff?: boolean }[] = [
  { key: 'office', label: 'Office expenses', icon: 'building-2', color: '#0284c7', cats: ['office_expense', 'rent', 'utilities', 'stationery'], counted: true },
  { key: 'food', label: 'Staff food', icon: 'utensils', color: '#ea580c', cats: ['staff_food'], counted: true },
  { key: 'travel', label: 'Travel', icon: 'bus', color: '#7c3aed', cats: ['travel', 'field_allowance'], counted: true },
  { key: 'donation', label: 'Donations', icon: 'heart-handshake', color: '#db2777', cats: ['donation'], counted: true },
  { key: 'other', label: 'Other expenses', icon: 'receipt', color: '#64748b', cats: ['other_expense', 'refund', 'marketing', 'tax', 'training_material', 'bank_charges', 'loan_repayment'], counted: true },
  { key: 'staff', label: 'Staff payments', icon: 'users', color: '#059669', cats: ['staff_salary', 'faculty_salary', 'office_salary', 'staff_advance', 'staff_incentive'], counted: true, staff: true },
  { key: 'external', label: 'Other entity / external payments', icon: 'hand-coins', color: '#b45309', cats: ['external_payment', 'inter_entity_out'], counted: false },
  { key: 'transfer', label: 'Bank transfers', icon: 'arrow-left-right', color: '#475569', cats: ['contra_out'], counted: false },
];

export const FIELD_ALLOWANCE = { perDay: 300, perVisit: 250 };

export const TRACKING = { liveMinutes: 5, idleMinutes: 30, keepDays: 90 };

export const SALARY_REMINDER_DAYS = [7, 3];

export const ENQUIRY_SOURCES: Record<string, string> = {
  call: 'Phone call', walk_in: 'Walk-in', whatsapp: 'WhatsApp', website: 'Website', facebook: 'Facebook',
  instagram: 'Instagram', google: 'Google', referral: 'Referral', institution: 'Hospital / institution', other: 'Other',
};

export const CALL_PURPOSES: Record<string, string> = {
  new_enquiry: 'New enquiry', follow_up: 'Follow-up', staff_job: 'Staff / job', complaint: 'Complaint',
  payment: 'Payment', duty: 'Duty / replacement', academy: 'Academy', other: 'Other',
};

export const VISIT_TYPES: Record<string, string> = {
  client_visit: 'Client visit', staff_dispatch: 'Staff dispatch / drop', assessment: 'Patient assessment',
  institution_meeting: 'Hospital / institution meeting', collection: 'Payment collection',
  recruitment: 'Recruitment drive', other: 'Other',
};

export const DOC_TYPES: Record<string, string> = {
  aadhaar: 'Aadhaar', sslc: 'SSLC', plus_two: 'Plus Two', degree: 'Degree', nursing_cert: 'Nursing certificate',
  photo: 'Photo', medical: 'Medical fitness', police_clearance: 'Police clearance', other: 'Other',
};

/** Nurse / staff documents: [label, required for working staff, default validity in months (null = no expiry)] */
export const STAFF_DOC_TYPES: Record<string, [string, boolean, number | null]> = {
  police_clearance: ['Police clearance certificate', true, 12],
  aadhaar: ['ID proof (Aadhaar / voter ID)', true, null],
  nursing_cert: ['Nursing / caregiver certificate', true, null],
  medical: ['Medical fitness certificate', false, 12],
  vaccination: ['Vaccination record', false, null],
  council_reg: ['Nursing council registration', false, 60],
  agreement: ['Service agreement', false, 12],
  other: ['Other', false, null],
};
export const DOC_WARN_DAYS = [30, 7];

/** Proof of identity accepted for staff and clients (only the last 4 digits of the number are kept) */
export const ID_PROOF_TYPES: Record<string, string> = {
  aadhaar: 'Aadhaar card', voter_id: 'Voter ID', passport: 'Passport', driving_licence: 'Driving licence', pan: 'PAN card', other: 'Other government ID',
};

/** Roles that use the phone staff app (/field) as their home */
export const FIELD_ROLES = ['nurse', 'staff', 'field_coordinator'];

/** Starting list of duties internal staff pick from in their daily work entry (the owner/manager can edit it per business) */
export const DEFAULT_WORK_DUTIES = [
  'Office duty', 'Client / patient visit', 'Patient assessment', 'Staff dispatch / drop', 'Hospital / institution visit',
  'Payment collection', 'Recruitment / interviews', 'Training / class', 'Documentation / data entry', 'Phone follow-up',
  'Marketing / field promotion', 'Other',
];

/** How far back staff may add a missed daily entry */
export const WORK_LOG_BACK_DAYS = 7;
