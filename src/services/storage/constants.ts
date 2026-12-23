import { EnvConfig, ExamAttempt, ExamNotification, ExamScheduleItem } from '../../types';

export const DEFAULT_ADMIN_META = {
  email: 'nguyenthetai0309@gmail.com',
  name: 'Nguyễn Thế Tài (Quản Trị Viên)',
  school: 'Ban Khảo Thí Quốc Gia THPTQG & V-ACT 2027',
};

export const STORAGE_KEYS = {
  CURRENT_USER: 'vact_current_user',
  GUEST_USER: 'vact_guest_user_profile',
  USERS: 'vact_users_db',
  EXAMS: 'vact_exams_db',
  DELETED_EXAMS: 'vact_deleted_exam_ids',
  DELETED_DOCS: 'vact_deleted_doc_ids',
  ATTEMPTS: 'vact_attempts_db',
  NOTIFICATIONS: 'vact_notifications_db',
  ERROR_NOTEBOOK: 'vact_error_notebook',
  STUDY_DOCUMENTS: 'vact_documents_db',
  ATTENDANCE: 'vact_attendance_db',
  EXAM_SCHEDULES: 'vact_exam_schedules_config',
  ENV_CONFIG: 'vact_env_config',
};

export const DEFAULT_EXAM_SCHEDULES: ExamScheduleItem[] = [
  {
    id: 'sched-thptqg-2027',
    name: 'Kỳ Thi Tốt Nghiệp THPT Quốc Gia',
    shortName: 'THPTQG',
    targetDateTime: '2027-06-26T07:30',
    description: 'Kỳ thi Tốt Nghiệp THPT Quốc Gia theo quy định chính thức của Bộ GD&ĐT',
    colorScheme: 'amber',
    isActive: true,
  },
  {
    id: 'sched-vact-2027',
    name: 'Kỳ Thi ĐGNL V-ACT ĐHQG (Đợt 1)',
    shortName: 'ĐGNL V-ACT',
    targetDateTime: '2027-03-28T07:30',
    description: 'Kỳ thi Đánh Giá Năng Lực Đại Học Quốc Gia 1200 điểm',
    colorScheme: 'sky',
    isActive: true,
  },
  {
    id: 'sched-hsg-2027',
    name: 'Kỳ Thi Học Sinh Giỏi (HSG) Tỉnh / Thành Phố',
    shortName: 'HSG Tỉnh / TP',
    targetDateTime: '2027-01-15T07:30',
    description: 'Kỳ thi Học Sinh Giỏi cấp Tỉnh / Thành Phố thang điểm 20.0',
    colorScheme: 'purple',
    isActive: true,
  },
];

export const DEFAULT_ENV_CONFIG: EnvConfig = {
  SUPABASE_URL: '',
  SUPABASE_ANON_KEY: '',
  SUPABASE_SERVICE_ROLE_KEY: '',
  DATABASE_URL: '',
  JWT_SECRET: '',
  JWT_EXPIRES_IN: '7d',
  RESEND_API_KEY: '',
  EMAIL_FROM: 'khaothi@thptqg2027.edu.vn',
  AI_DEFAULT_PROVIDER: 'gemini',
  AI_DEFAULT_TIER: 'neon',
  GEMINI_USE_PAID_TIERS: 'false',
  GEMINI_MODEL_FAST: 'gemini-4-hydrogen',
  GEMINI_MODEL_REASONING: 'gemini-4-hydrogen',
  GEMINI_MODEL_VISION: 'gemini-4-hydrogen',
  GEMINI_MODEL_EMBEDDING: 'gemini-embedding-2',
  OPENAI_MODEL: 'gpt-4o',
  CLAUDE_MODEL: 'claude-3-7-sonnet-latest',
  OFFICIAL_EXAM_PUBLIC_DELAY: '5',
};

export const VIRTUAL_DEMO_EMAILS = new Set([
  'maianh.tran@thptchuyen.edu.vn',
  'hoangnam.le@ams.edu.vn',
  'minhkhoi.pham@ptnk.edu.vn',
  'thaolinh.vu@quochoc.edu.vn',
]);
export const VIRTUAL_DEMO_USER_IDS = new Set([
  'user-sample-1',
  'user-sample-2',
  'user-sample-3',
  'user-sample-4',
]);
export const VIRTUAL_DEMO_ATTEMPT_IDS = new Set(['att-1', 'att-2', 'att-3', 'att-4']);

// No virtual/fake attempts — only real registered candidate attempts are recorded
export const SAMPLE_ATTEMPTS: ExamAttempt[] = [];

// No virtual/fake notifications — only real admin broadcasts are recorded
export const INITIAL_NOTIFICATIONS: ExamNotification[] = [];
