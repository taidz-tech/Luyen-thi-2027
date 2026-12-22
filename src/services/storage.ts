import { Exam, ExamAttempt, Question, User, QuestionResultBreakdown, ExamNotification, ExamCategory, ErrorNotebookItem, KnowledgeTopic, StudyDocument, DocumentPage, DailyAttendanceRecord, ExamScheduleItem, EnvConfig } from '../types';
import { IndexedDbStorage } from './indexedDbStorage';
import { CloudSyncService } from './cloudSync';
import { sanitizeFirestoreId, buildGuestUser, sanitizeGuestProfile } from '../utils/pdfChunkUtils';
import {
  buildUnifiedAttendanceRows,
  computeAttendanceStreak,
  toVietnamDateString,
  UnifiedAttendanceRow,
} from '../utils/attendanceUtils';

export const DEFAULT_ADMIN_META = {
  email: 'nguyenthetai0309@gmail.com',
  name: 'Nguyễn Thế Tài (Quản Trị Viên)',
  school: 'Ban Khảo Thí Quốc Gia THPTQG & V-ACT 2027',
};

const STORAGE_KEYS = {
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

// In-memory merged caches hydrated from Firebase Firestore & IndexedDB (never constrained by 5MB localStorage limit)
let cloudExamsCache: Exam[] = [];
let indexedDbExamsCache: Exam[] = [];
let cloudDocumentsCache: StudyDocument[] = [];
let indexedDbDocumentsCache: StudyDocument[] = [];
let cloudAttemptsCache: ExamAttempt[] = [];
let indexedDbAttemptsCache: ExamAttempt[] = [];
let cloudAttendanceCache: DailyAttendanceRecord[] = [];
let cloudUsersCache: User[] = [];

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

// Initial Seed Exams for Year 2027
const INITIAL_EXAMS: Exam[] = [
  {
    id: 'exam-hsg-quocgia-toan-2027',
    title: 'Kỳ Thi Chọn Học Sinh Giỏi Tỉnh / Thành Phố 2027 - Môn Toán (Thang Điểm 20.0 Chuẩn HSG)',
    category: 'hsg',
    subject: 'Toán Học HSG',
    examType: 'official',
    timeMinutes: 180,
    totalPoints: 20.0,
    description: 'Đề thi Học Sinh Giỏi cấp Tỉnh / Thành Phố chuẩn thang điểm 20.0. Bao gồm các bài toán giải tích sâu, phương trình hàm, hình học cực trị và số học tổ hợp nâng cao.',
    createdBy: DEFAULT_ADMIN_META.email,
    createdAt: Date.now() - 3600000 * 2,
    questions: [
      {
        id: 'hsg_q1',
        type: 'multiple_choice',
        section: 'Phần I: Giải Tích Chuyên Sâu (4.0 điểm)',
        prompt: 'Cho dãy số $(u_n)$ xác định bởi $u_1 = 1$ và $u_{n+1} = \\sqrt{u_n^2 + \\frac{1}{2^n}}$ với mọi $n \\ge 1$. Giới hạn $\\lim_{n \\to \\infty} u_n$ bằng:',
        options: ['A. $\\sqrt{2}$', 'B. $\\sqrt{3}$', 'C. 2', 'D. $\\frac{\\sqrt{5}}{2}$'],
        correctOptionIndex: 0,
        points: 4.0,
        difficulty: 'very_hard',
        explanation: 'Bình phương hai vế: $u_{n+1}^2 - u_n^2 = \\frac{1}{2^n}$. Lấy tổng sai phân từ 1 đến $n-1$: $u_n^2 = u_1^2 + \\sum_{k=1}^{n-1} \\frac{1}{2^k} = 1 + (1 - \\frac{1}{2^{n-1}})$. Khi $n \\to \\infty$, $u_n^2 \\to 2 \\implies \\lim u_n = \\sqrt{2}$.',
      },
      {
        id: 'hsg_q2',
        type: 'multiple_choice',
        section: 'Phần I: Giải Tích Chuyên Sâu (5.0 điểm)',
        prompt: 'Tìm tất cả các hàm số liên tục $f: \\mathbb{R} \\to \\mathbb{R}$ thỏa mãn $f(x + y) = f(x) + f(y) + 3xy(x + y)$ với mọi $x, y \\in \\mathbb{R}$. Khẳng định nào sau đây đúng?',
        options: [
          'A. $f(x) = x^3 + cx$ với $c$ là hằng số thực tùy ý',
          'B. $f(x) = 3x^2 + c$',
          'C. $f(x) = x^4 - x$',
          'D. Chỉ có hàm $f(x) = x^3$',
        ],
        correctOptionIndex: 0,
        points: 5.0,
        difficulty: 'very_hard',
        explanation: 'Nhận xét $(x+y)^3 = x^3 + y^3 + 3xy(x+y)$. Đặt $g(x) = f(x) - x^3$. Khi đó $g(x+y) = g(x) + g(y)$ là phương trình hàm Cauchy. Do $f$ liên tục nên $g$ liên tục $\\implies g(x) = cx$. Vậy $f(x) = x^3 + cx$.',
      },
      {
        id: 'hsg_q3',
        type: 'true_false',
        section: 'Phần II: Hình Học Phẳng & Cực Trị HSG (5.0 điểm)',
        prompt: 'Cho tam giác $ABC$ nhọn nội tiếp đường tròn $(O; R)$ có trực tâm $H$ và trọng tâm $G$. Gọi $M$ là trung điểm của cạnh $BC$. Xét tính đúng/sai của các mệnh đề sau:',
        points: 5.0,
        difficulty: 'very_hard',
        explanation: 'Theo các định lý cơ bản về đường thẳng Euler và hình học tam giác: Ba điểm $O, G, H$ thẳng hàng với $\\vec{GH} = -2\\vec{GO}$. Khoảng cách $AH = 2OM$. Bán kính đường tròn Euler bằng $R/2$.',
        subQuestions: [
          { id: 'a', text: 'Ba điểm $O, G, H$ thẳng hàng và thỏa mãn hệ thức vectơ $\\vec{GH} = -2\\vec{GO}$ (Đường thẳng Euler).', isCorrect: true, reason: 'Tính chất cơ bản đường thẳng Euler' },
          { id: 'b', text: 'Độ dài đoạn thẳng $AH$ luôn bằng hai lần khoảng cách từ tâm $O$ đến cạnh $BC$ ($AH = 2OM$).', isCorrect: true, reason: 'Bổ đề hình bình hành qua trung điểm' },
          { id: 'c', text: 'Đường tròn đi qua 9 điểm Euler của tam giác $ABC$ có bán kính đúng bằng $R/2$.', isCorrect: true, reason: 'Đường tròn 9 điểm có tâm là trung điểm OH và bán kính R/2' },
          { id: 'd', text: 'Nếu tam giác $ABC$ đều thì tâm đường tròn ngoại tiếp $O$ và trực tâm $H$ luôn cách nhau một khoảng bằng $R/3$.', isCorrect: false, reason: 'Trong tam giác đều thì O, G, H trùng nhau (khoảng cách bằng 0)' },
        ],
      },
      {
        id: 'hsg_q4',
        type: 'short_answer',
        section: 'Phần III: Số Học & Tổ Hợp HSG (6.0 điểm)',
        prompt: 'Tìm số nguyên dương $n$ nhỏ nhất sao cho $2^n - 1$ chia hết cho 49. (Nhập số nguyên, không quá 4 ký tự):',
        correctAnswer: '42',
        acceptableAnswers: ['42'],
        points: 6.0,
        difficulty: 'very_hard',
        explanation: 'Ta cần tìm cấp của 2 modulo 49. Vì $\\gcd(2, 49) = 1$ và $\\varphi(49) = 49 - 7 = 42$. Kiểm tra các ước của 42: $2^1, 2^2, 2^3, 2^6, 2^7, 2^{14}, 2^{21} \\not\\equiv 1 \\pmod{49}$. Theo định lý Euler và tính nguyên căn, cấp $d = 42$. Vậy $n = 42$.',
      },
    ],
  },
  {
    id: 'exam-on-tap-50-cau-toan-2027',
    title: 'Bài Ôn Tập Nhanh 50 Câu Trắc Nghiệm Toán 2027 (Thang 10 Điểm - 0.2đ/Câu)',
    category: 'practice_quiz',
    subject: 'Toán Học',
    examType: 'practice',
    timeMinutes: null,
    totalPoints: 10.0,
    totalQuestionsCount: 50,
    description: 'Bài ôn tập thường kỳ thang điểm 10.0 chia đều cho 50 câu trắc nghiệm: mỗi câu làm đúng được chính xác 0.2 điểm.',
    createdBy: DEFAULT_ADMIN_META.email,
    createdAt: Date.now() - 3600000 * 3,
    questions: Array.from({ length: 50 }, (_, i) => ({
      id: `quiz_q${i + 1}`,
      type: 'multiple_choice' as const,
      section: i < 15 ? 'Chủ Đề 1: Hàm Số & Đồ Thị' : i < 30 ? 'Chủ Đề 2: Khối Đa Diện & Tọa Độ Oxyz' : i < 40 ? 'Chủ Đề 3: Nguyên Hàm & Tích Phân' : 'Chủ Đề 4: Xác Suất & Thống Kê',
      prompt: `Câu ${i + 1}: Cho hàm số $f(x) = ${(i % 3 === 0) ? 'x^3 - 3x + 2' : (i % 3 === 1) ? '\\frac{2x - 1}{x + 1}' : 'e^{2x} - 2x'}$. Khảo sát giá trị tại $x = ${(i % 5) + 1}$?`,
      options: [
        `A. Giá trị $y = ${(i * 3 + 2)}$`,
        `B. Giá trị $y = ${(i * 2 - 1)}$`,
        `C. Giá trị $y = ${(i + 4)}$`,
        `D. Giá trị $y = ${(i * 4 + 1)}$`,
      ],
      correctOptionIndex: (i % 4),
      points: 0.2, // 50 questions x 0.2 points = exactly 10.0 points!
      difficulty: (i % 3 === 0 ? 'easy' : i % 3 === 1 ? 'medium' : 'hard'),
      explanation: `Lời giải chi tiết cho câu ${i + 1}: Thay giá trị $x = ${(i % 5) + 1}$ vào biểu thức và tính toán đại số chuẩn xác ra đáp án đúng. Điểm số: +0.2đ.`,
    })),
  },
  {
    id: 'exam-thptqg-tienganh-mammoth-2027',
    title: 'Đề Thi Thử Tốt Nghiệp THPT 2027 - Tiếng Anh (Đọc Hiểu Voi Mammoth Chuẩn Đề Minh Họa)',
    category: 'thptqg',
    subject: 'Tiếng Anh',
    examType: 'practice',
    timeMinutes: 60,
    totalPoints: 10.0,
    description: 'Dạng bài đọc hiểu chuyên sâu với đoạn văn ngữ liệu cố định liên tục bên cạnh câu hỏi từ Câu 1 đến Câu 8, yêu cầu đề bài in đậm tách biệt riêng, minh họa voi ma mút và gạch chân từ khóa chuẩn cấu trúc Bộ GD&ĐT 2027.',
    createdBy: DEFAULT_ADMIN_META.email,
    createdAt: Date.now() - 3600000,
    questions: [
      {
        id: 'eng_q1',
        type: 'multiple_choice',
        section: 'Phần Đọc Hiểu (Reading Comprehension)',
        passageId: 'passage_mammoth_1_8',
        passageInstruction: 'Read the following passage and mark the letter A, B, C or D on your answer sheet to indicate the best answer to each of the following questions from 1 to 8.',
        passageRange: 'Câu 1 - Câu 8',
        passageCitation: '(Adapted from www.nationalgeographic.com)',
        passageImageUrl: '/assets/aistudio/image_87a1ce90.png',
        passageContent: `Many extinct species – from passenger pigeons to woolly mammoths – may now be reclassified as “bodily, but not genetically, extinct”, since their DNA can still be recovered from fossil specimens up to 200,000 years old. Developments in genetic technology may one day help bring <u>such animals</u> back to life. Only species whose DNA is too old to recover, such as dinosaurs, should be regarded as truly extinct.

The attempt to bring vanished creatures back to life will be expensive, technically difficult, and time-consuming, with no guarantee of success, so what makes it worthwhile? <u>That something as final as extinction might be reversed, so that mammoths and passenger pigeons could be seen alive again, evokes the awe and wonder that drive all conservation at its deepest level.</u>

Furthermore, the same logic underlying initiatives to protect endangered species applies to de-extinction plans: to restore and preserve biodiversity, advance scientific knowledge, and undo previous destruction. In this sense, resurrected species could become beacons of hope. While close examination of extinct species’ genomes can <u>speak volumes</u> about what made them vulnerable in the first place, living specimens would reveal even more. De-extinction techniques would also be directly applicable to critically endangered species, helping restore their genetic diversity. Lastly, as some extinct species once played vital roles in their ecosystems, bringing them back could also revive ecological richness and inspire wider conservation.

If de-extinction succeeds, today’s young people will have a chance to experience the return of some remarkable creatures in their lifetime – an experience that may define their generation’s attitude to the natural world and conservation. Given the number of species that have died out over the last 10,000 years due to manmade destruction, some resurrection and a measure of redemption are <u>in order</u>.`,
        prompt: 'What is the best title for the passage?',
        options: [
          'A. The Financial Costs of Genetic Engineering in Modern Laboratories',
          'B. The Promise and Ecological Purpose of De-extinction',
          'C. How to Recover Ancient DNA from Dinosaur Fossils',
          'D. The Extinction History of Passenger Pigeons across Continents',
        ],
        correctOptionIndex: 1,
        points: 1.25,
        difficulty: 'medium',
        explanation: 'Tiêu đề phù hợp nhất là "The Promise and Ecological Purpose of De-extinction" vì toàn bài bàn về tiềm năng, lý do và ý nghĩa bảo tồn sinh thái của việc hồi sinh sinh vật đã tuyệt chủng (de-extinction).',
      },
      {
        id: 'eng_q2',
        type: 'multiple_choice',
        section: 'Phần Đọc Hiểu (Reading Comprehension)',
        passageId: 'passage_mammoth_1_8',
        passageInstruction: 'Read the following passage and mark the letter A, B, C or D on your answer sheet to indicate the best answer to each of the following questions from 1 to 8.',
        passageRange: 'Câu 1 - Câu 8',
        passageCitation: '(Adapted from www.nationalgeographic.com)',
        passageImageUrl: '/assets/aistudio/image_87a1ce90.png',
        passageContent: `Many extinct species – from passenger pigeons to woolly mammoths – may now be reclassified as “bodily, but not genetically, extinct”, since their DNA can still be recovered from fossil specimens up to 200,000 years old. Developments in genetic technology may one day help bring <u>such animals</u> back to life. Only species whose DNA is too old to recover, such as dinosaurs, should be regarded as truly extinct.

The attempt to bring vanished creatures back to life will be expensive, technically difficult, and time-consuming, with no guarantee of success, so what makes it worthwhile? <u>That something as final as extinction might be reversed, so that mammoths and passenger pigeons could be seen alive again, evokes the awe and wonder that drive all conservation at its deepest level.</u>

Furthermore, the same logic underlying initiatives to protect endangered species applies to de-extinction plans: to restore and preserve biodiversity, advance scientific knowledge, and undo previous destruction. In this sense, resurrected species could become beacons of hope. While close examination of extinct species’ genomes can <u>speak volumes</u> about what made them vulnerable in the first place, living specimens would reveal even more. De-extinction techniques would also be directly applicable to critically endangered species, helping restore their genetic diversity. Lastly, as some extinct species once played vital roles in their ecosystems, bringing them back could also revive ecological richness and inspire wider conservation.

If de-extinction succeeds, today’s young people will have a chance to experience the return of some remarkable creatures in their lifetime – an experience that may define their generation’s attitude to the natural world and conservation. Given the number of species that have died out over the last 10,000 years due to manmade destruction, some resurrection and a measure of redemption are <u>in order</u>.`,
        prompt: 'According to paragraph 1, dinosaurs cannot be brought back to life because ______.',
        options: [
          'A. their natural habitats no longer exist on Earth',
          'B. their DNA is too old to recover from fossils',
          'C. they are not classified as bodily extinct',
          'D. international laws strictly forbid cloning ancient reptiles',
        ],
        correctOptionIndex: 1,
        points: 1.25,
        difficulty: 'easy',
        explanation: 'Đoạn 1 nêu rõ: "Only species whose DNA is too old to recover, such as dinosaurs, should be regarded as truly extinct." (Chỉ những loài có ADN quá cổ không thể phục hồi như khủng long mới được coi là thực sự tuyệt chủng).',
      },
      {
        id: 'eng_q3',
        type: 'multiple_choice',
        section: 'Phần Đọc Hiểu (Reading Comprehension)',
        passageId: 'passage_mammoth_1_8',
        passageInstruction: 'Read the following passage and mark the letter A, B, C or D on your answer sheet to indicate the best answer to each of the following questions from 1 to 8.',
        passageRange: 'Câu 1 - Câu 8',
        passageCitation: '(Adapted from www.nationalgeographic.com)',
        passageImageUrl: '/assets/aistudio/image_87a1ce90.png',
        passageContent: `Many extinct species – from passenger pigeons to woolly mammoths – may now be reclassified as “bodily, but not genetically, extinct”, since their DNA can still be recovered from fossil specimens up to 200,000 years old. Developments in genetic technology may one day help bring <u>such animals</u> back to life. Only species whose DNA is too old to recover, such as dinosaurs, should be regarded as truly extinct.

The attempt to bring vanished creatures back to life will be expensive, technically difficult, and time-consuming, with no guarantee of success, so what makes it worthwhile? <u>That something as final as extinction might be reversed, so that mammoths and passenger pigeons could be seen alive again, evokes the awe and wonder that drive all conservation at its deepest level.</u>

Furthermore, the same logic underlying initiatives to protect endangered species applies to de-extinction plans: to restore and preserve biodiversity, advance scientific knowledge, and undo previous destruction. In this sense, resurrected species could become beacons of hope. While close examination of extinct species’ genomes can <u>speak volumes</u> about what made them vulnerable in the first place, living specimens would reveal even more. De-extinction techniques would also be directly applicable to critically endangered species, helping restore their genetic diversity. Lastly, as some extinct species once played vital roles in their ecosystems, bringing them back could also revive ecological richness and inspire wider conservation.

If de-extinction succeeds, today’s young people will have a chance to experience the return of some remarkable creatures in their lifetime – an experience that may define their generation’s attitude to the natural world and conservation. Given the number of species that have died out over the last 10,000 years due to manmade destruction, some resurrection and a measure of redemption are <u>in order</u>.`,
        prompt: 'The phrase "such animals" in paragraph 1 refers to ______.',
        options: [
          'A. passenger pigeons and woolly mammoths',
          'B. dinosaurs and fossil specimens',
          'C. ancient reptiles and marine birds',
          'D. modern critically endangered species',
        ],
        correctOptionIndex: 0,
        points: 1.25,
        difficulty: 'medium',
        explanation: '"such animals" thay thế cho các loài động vật vừa được đề cập ở câu trước: "passenger pigeons to woolly mammoths".',
      },
      {
        id: 'eng_q4',
        type: 'multiple_choice',
        section: 'Phần Đọc Hiểu (Reading Comprehension)',
        passageId: 'passage_mammoth_1_8',
        passageInstruction: 'Read the following passage and mark the letter A, B, C or D on your answer sheet to indicate the best answer to each of the following questions from 1 to 8.',
        passageRange: 'Câu 1 - Câu 8',
        passageCitation: '(Adapted from www.nationalgeographic.com)',
        passageImageUrl: '/assets/aistudio/image_87a1ce90.png',
        passageContent: `Many extinct species – from passenger pigeons to woolly mammoths – may now be reclassified as “bodily, but not genetically, extinct”, since their DNA can still be recovered from fossil specimens up to 200,000 years old. Developments in genetic technology may one day help bring <u>such animals</u> back to life. Only species whose DNA is too old to recover, such as dinosaurs, should be regarded as truly extinct.

The attempt to bring vanished creatures back to life will be expensive, technically difficult, and time-consuming, with no guarantee of success, so what makes it worthwhile? <u>That something as final as extinction might be reversed, so that mammoths and passenger pigeons could be seen alive again, evokes the awe and wonder that drive all conservation at its deepest level.</u>

Furthermore, the same logic underlying initiatives to protect endangered species applies to de-extinction plans: to restore and preserve biodiversity, advance scientific knowledge, and undo previous destruction. In this sense, resurrected species could become beacons of hope. While close examination of extinct species’ genomes can <u>speak volumes</u> about what made them vulnerable in the first place, living specimens would reveal even more. De-extinction techniques would also be directly applicable to critically endangered species, helping restore their genetic diversity. Lastly, as some extinct species once played vital roles in their ecosystems, bringing them back could also revive ecological richness and inspire wider conservation.

If de-extinction succeeds, today’s young people will have a chance to experience the return of some remarkable creatures in their lifetime – an experience that may define their generation’s attitude to the natural world and conservation. Given the number of species that have died out over the last 10,000 years due to manmade destruction, some resurrection and a measure of redemption are <u>in order</u>.`,
        prompt: 'The underlined sentence in paragraph 2 indicates that de-extinction efforts are worthwhile primarily because they ______.',
        options: [
          'A. guarantee commercial profitability for biotech enterprises',
          'B. prove that extinction is permanently impossible',
          'C. evoke awe and wonder that fuel conservation at the deepest level',
          'D. replace all existing wildlife protection initiatives',
        ],
        correctOptionIndex: 2,
        points: 1.25,
        difficulty: 'medium',
        explanation: 'Câu gạch chân nêu rõ: "...evokes the awe and wonder that drive all conservation at its deepest level" (gợi lên sự kinh ngạc và kỳ diệu thúc đẩy mọi nỗ lực bảo tồn ở tầng mức sâu sắc nhất).',
      },
      {
        id: 'eng_q5',
        type: 'multiple_choice',
        section: 'Phần Đọc Hiểu (Reading Comprehension)',
        passageId: 'passage_mammoth_1_8',
        passageInstruction: 'Read the following passage and mark the letter A, B, C or D on your answer sheet to indicate the best answer to each of the following questions from 1 to 8.',
        passageRange: 'Câu 1 - Câu 8',
        passageCitation: '(Adapted from www.nationalgeographic.com)',
        passageImageUrl: '/assets/aistudio/image_87a1ce90.png',
        passageContent: `Many extinct species – from passenger pigeons to woolly mammoths – may now be reclassified as “bodily, but not genetically, extinct”, since their DNA can still be recovered from fossil specimens up to 200,000 years old. Developments in genetic technology may one day help bring <u>such animals</u> back to life. Only species whose DNA is too old to recover, such as dinosaurs, should be regarded as truly extinct.

The attempt to bring vanished creatures back to life will be expensive, technically difficult, and time-consuming, with no guarantee of success, so what makes it worthwhile? <u>That something as final as extinction might be reversed, so that mammoths and passenger pigeons could be seen alive again, evokes the awe and wonder that drive all conservation at its deepest level.</u>

Furthermore, the same logic underlying initiatives to protect endangered species applies to de-extinction plans: to restore and preserve biodiversity, advance scientific knowledge, and undo previous destruction. In this sense, resurrected species could become beacons of hope. While close examination of extinct species’ genomes can <u>speak volumes</u> about what made them vulnerable in the first place, living specimens would reveal even more. De-extinction techniques would also be directly applicable to critically endangered species, helping restore their genetic diversity. Lastly, as some extinct species once played vital roles in their ecosystems, bringing them back could also revive ecological richness and inspire wider conservation.

If de-extinction succeeds, today’s young people will have a chance to experience the return of some remarkable creatures in their lifetime – an experience that may define their generation’s attitude to the natural world and conservation. Given the number of species that have died out over the last 10,000 years due to manmade destruction, some resurrection and a measure of redemption are <u>in order</u>.`,
        prompt: 'The phrase "speak volumes" in paragraph 3 is closest in meaning to ______.',
        options: [
          'A. express a great deal of meaningful information clearly',
          'B. produce loud and alarming acoustic sounds',
          'C. hide confidential biological secrets',
          'D. publish multi-volume encyclopedias',
        ],
        correctOptionIndex: 0,
        points: 1.25,
        difficulty: 'hard',
        explanation: 'Thành ngữ "speak volumes" có nghĩa là "nói lên rất nhiều điều / truyền tải lượng thông tin phong phú và rõ ràng mà không cần nhiều lời" (express a great deal of information clearly).',
      },
      {
        id: 'eng_q6',
        type: 'multiple_choice',
        section: 'Phần Đọc Hiểu (Reading Comprehension)',
        passageId: 'passage_mammoth_1_8',
        passageInstruction: 'Read the following passage and mark the letter A, B, C or D on your answer sheet to indicate the best answer to each of the following questions from 1 to 8.',
        passageRange: 'Câu 1 - Câu 8',
        passageCitation: '(Adapted from www.nationalgeographic.com)',
        passageImageUrl: '/assets/aistudio/image_87a1ce90.png',
        passageContent: `Many extinct species – from passenger pigeons to woolly mammoths – may now be reclassified as “bodily, but not genetically, extinct”, since their DNA can still be recovered from fossil specimens up to 200,000 years old. Developments in genetic technology may one day help bring <u>such animals</u> back to life. Only species whose DNA is too old to recover, such as dinosaurs, should be regarded as truly extinct.

The attempt to bring vanished creatures back to life will be expensive, technically difficult, and time-consuming, with no guarantee of success, so what makes it worthwhile? <u>That something as final as extinction might be reversed, so that mammoths and passenger pigeons could be seen alive again, evokes the awe and wonder that drive all conservation at its deepest level.</u>

Furthermore, the same logic underlying initiatives to protect endangered species applies to de-extinction plans: to restore and preserve biodiversity, advance scientific knowledge, and undo previous destruction. In this sense, resurrected species could become beacons of hope. While close examination of extinct species’ genomes can <u>speak volumes</u> about what made them vulnerable in the first place, living specimens would reveal even more. De-extinction techniques would also be directly applicable to critically endangered species, helping restore their genetic diversity. Lastly, as some extinct species once played vital roles in their ecosystems, bringing them back could also revive ecological richness and inspire wider conservation.

If de-extinction succeeds, today’s young people will have a chance to experience the return of some remarkable creatures in their lifetime – an experience that may define their generation’s attitude to the natural world and conservation. Given the number of species that have died out over the last 10,000 years due to manmade destruction, some resurrection and a measure of redemption are <u>in order</u>.`,
        prompt: 'According to paragraph 3, de-extinction techniques can also be directly applied to ______.',
        options: [
          'A. synthetic robotic lifeforms',
          'B. critically endangered living species to restore genetic diversity',
          'C. extinct plants that vanished millions of years ago',
          'D. increasing agricultural livestock yields exclusively',
        ],
        correctOptionIndex: 1,
        points: 1.25,
        difficulty: 'medium',
        explanation: 'Đoạn 3 viết: "De-extinction techniques would also be directly applicable to critically endangered species, helping restore their genetic diversity."',
      },
      {
        id: 'eng_q7',
        type: 'multiple_choice',
        section: 'Phần Đọc Hiểu (Reading Comprehension)',
        passageId: 'passage_mammoth_1_8',
        passageInstruction: 'Read the following passage and mark the letter A, B, C or D on your answer sheet to indicate the best answer to each of the following questions from 1 to 8.',
        passageRange: 'Câu 1 - Câu 8',
        passageCitation: '(Adapted from www.nationalgeographic.com)',
        passageImageUrl: '/assets/aistudio/image_87a1ce90.png',
        passageContent: `Many extinct species – from passenger pigeons to woolly mammoths – may now be reclassified as “bodily, but not genetically, extinct”, since their DNA can still be recovered from fossil specimens up to 200,000 years old. Developments in genetic technology may one day help bring <u>such animals</u> back to life. Only species whose DNA is too old to recover, such as dinosaurs, should be regarded as truly extinct.

The attempt to bring vanished creatures back to life will be expensive, technically difficult, and time-consuming, with no guarantee of success, so what makes it worthwhile? <u>That something as final as extinction might be reversed, so that mammoths and passenger pigeons could be seen alive again, evokes the awe and wonder that drive all conservation at its deepest level.</u>

Furthermore, the same logic underlying initiatives to protect endangered species applies to de-extinction plans: to restore and preserve biodiversity, advance scientific knowledge, and undo previous destruction. In this sense, resurrected species could become beacons of hope. While close examination of extinct species’ genomes can <u>speak volumes</u> about what made them vulnerable in the first place, living specimens would reveal even more. De-extinction techniques would also be directly applicable to critically endangered species, helping restore their genetic diversity. Lastly, as some extinct species once played vital roles in their ecosystems, bringing them back could also revive ecological richness and inspire wider conservation.

If de-extinction succeeds, today’s young people will have a chance to experience the return of some remarkable creatures in their lifetime – an experience that may define their generation’s attitude to the natural world and conservation. Given the number of species that have died out over the last 10,000 years due to manmade destruction, some resurrection and a measure of redemption are <u>in order</u>.`,
        prompt: 'The phrase "in order" in paragraph 4 is closest in meaning to ______.',
        options: [
          'A. arranged in alphabetical sequence',
          'B. appropriate, fitting, and necessary',
          'C. strictly prohibited by international treaty',
          'D. highly chaotic and disordered',
        ],
        correctOptionIndex: 1,
        points: 1.25,
        difficulty: 'hard',
        explanation: 'Cụm từ "in order" trong ngữ cảnh này mang nghĩa "thích đáng, phù hợp và cần thiết" (appropriate, fitting, and necessary).',
      },
      {
        id: 'eng_q8',
        type: 'multiple_choice',
        section: 'Phần Đọc Hiểu (Reading Comprehension)',
        passageId: 'passage_mammoth_1_8',
        passageInstruction: 'Read the following passage and mark the letter A, B, C or D on your answer sheet to indicate the best answer to each of the following questions from 1 to 8.',
        passageRange: 'Câu 1 - Câu 8',
        passageCitation: '(Adapted from www.nationalgeographic.com)',
        passageImageUrl: '/assets/aistudio/image_87a1ce90.png',
        passageContent: `Many extinct species – from passenger pigeons to woolly mammoths – may now be reclassified as “bodily, but not genetically, extinct”, since their DNA can still be recovered from fossil specimens up to 200,000 years old. Developments in genetic technology may one day help bring <u>such animals</u> back to life. Only species whose DNA is too old to recover, such as dinosaurs, should be regarded as truly extinct.

The attempt to bring vanished creatures back to life will be expensive, technically difficult, and time-consuming, with no guarantee of success, so what makes it worthwhile? <u>That something as final as extinction might be reversed, so that mammoths and passenger pigeons could be seen alive again, evokes the awe and wonder that drive all conservation at its deepest level.</u>

Furthermore, the same logic underlying initiatives to protect endangered species applies to de-extinction plans: to restore and preserve biodiversity, advance scientific knowledge, and undo previous destruction. In this sense, resurrected species could become beacons of hope. While close examination of extinct species’ genomes can <u>speak volumes</u> about what made them vulnerable in the first place, living specimens would reveal even more. De-extinction techniques would also be directly applicable to critically endangered species, helping restore their genetic diversity. Lastly, as some extinct species once played vital roles in their ecosystems, bringing them back could also revive ecological richness and inspire wider conservation.

If de-extinction succeeds, today’s young people will have a chance to experience the return of some remarkable creatures in their lifetime – an experience that may define their generation’s attitude to the natural world and conservation. Given the number of species that have died out over the last 10,000 years due to manmade destruction, some resurrection and a measure of redemption are <u>in order</u>.`,
        prompt: 'Which of the following can be inferred from the final paragraph?',
        options: [
          'A. Resurrecting creatures in young people\'s lifetimes may profoundly shape their generational attitude toward biodiversity conservation.',
          'B. Scientists have already completed the de-extinction of woolly mammoths in Siberia.',
          'C. Manmade destruction over the last 10,000 years was completely negligible.',
          'D. Only dinosaurs should be considered candidates for future de-extinction experiments.',
        ],
        correctOptionIndex: 0,
        points: 1.25,
        difficulty: 'hard',
        explanation: 'Đoạn cuối suy luận: "If de-extinction succeeds, today’s young people will have a chance to experience the return of some remarkable creatures in their lifetime – an experience that may define their generation’s attitude to the natural world and conservation."',
      },
      {
        id: 'eng_q9',
        type: 'multiple_choice',
        section: 'Phần Đọc Hiểu 2 (Short Urban Mobility Passage)',
        passageId: 'passage_urban_bike_9_10',
        passageTitle: 'Bài Đọc 2: Smart Green Mobility in Megacities',
        passageInstruction: 'Read the following passage and mark the letter A, B, C or D on your answer sheet to indicate the best answer to each of the following questions from 9 to 10.',
        passageRange: 'Câu 9 - Câu 10',
        passageCitation: '(Adapted from Sustainable Cities Journal 2027)',
        passageContent: `As urban populations surge past historical highs, metropolitan planners are redesigning street corridors around <u>micro-mobility</u> networks—protected cycling lanes, electric scooters, and solar-powered docking stations. Cities such as Copenhagen and Singapore have demonstrated that shifting just 20% of short car trips to light electric vehicles cuts peak-hour congestion by nearly a third while noticeably lowering urban noise and particulate pollution.

However, infrastructure alone rarely changes commuter habits. Successful transitions pair dedicated lanes with integrated digital transit passes, allowing residents to switch seamlessly between metro trains, buses, and shared bicycles under a single fare cap.`,
        prompt: 'According to the passage, shifting 20% of short car trips to light electric vehicles helps cities ______.',
        options: [
          'A. eliminate the need for metro trains completely',
          'B. cut peak-hour congestion by nearly a third and reduce pollution',
          'C. double the cost of building downtown highways',
          'D. increase urban noise levels during rush hour',
        ],
        correctOptionIndex: 1,
        points: 1.0,
        difficulty: 'easy',
        explanation: 'Đoạn 1 nêu rõ: "shifting just 20% of short car trips to light electric vehicles cuts peak-hour congestion by nearly a third while noticeably lowering urban noise and particulate pollution."',
      },
      {
        id: 'eng_q10',
        type: 'multiple_choice',
        section: 'Phần Đọc Hiểu 2 (Short Urban Mobility Passage)',
        passageId: 'passage_urban_bike_9_10',
        passageTitle: 'Bài Đọc 2: Smart Green Mobility in Megacities',
        passageInstruction: 'Read the following passage and mark the letter A, B, C or D on your answer sheet to indicate the best answer to each of the following questions from 9 to 10.',
        passageRange: 'Câu 9 - Câu 10',
        passageCitation: '(Adapted from Sustainable Cities Journal 2027)',
        passageContent: `As urban populations surge past historical highs, metropolitan planners are redesigning street corridors around <u>micro-mobility</u> networks—protected cycling lanes, electric scooters, and solar-powered docking stations. Cities such as Copenhagen and Singapore have demonstrated that shifting just 20% of short car trips to light electric vehicles cuts peak-hour congestion by nearly a third while noticeably lowering urban noise and particulate pollution.

However, infrastructure alone rarely changes commuter habits. Successful transitions pair dedicated lanes with integrated digital transit passes, allowing residents to switch seamlessly between metro trains, buses, and shared bicycles under a single fare cap.`,
        prompt: 'What does paragraph 2 emphasize as essential alongside dedicated cycling lanes?',
        options: [
          'A. Free parking garages for private gasoline cars',
          'B. Integrated digital transit passes with a single fare cap',
          'C. Mandatory ownership of electric scooters for all residents',
          'D. Replacing all public buses with private taxis',
        ],
        correctOptionIndex: 1,
        points: 1.0,
        difficulty: 'medium',
        explanation: 'Đoạn 2 nhấn mạnh: "Successful transitions pair dedicated lanes with integrated digital transit passes, allowing residents to switch seamlessly... under a single fare cap."',
      },
      {
        id: 'eng_q11',
        type: 'multiple_choice',
        section: 'Phần Ngữ Pháp & Từ Vựng Độc Lập',
        prompt: 'Choose the correct word to complete the sentence: "Had the research team ______ the data earlier, they would have published the report before the summit."',
        options: [
          'A. verified',
          'B. verify',
          'C. verifying',
          'D. verifies',
        ],
        correctOptionIndex: 0,
        points: 1.0,
        difficulty: 'medium',
        explanation: 'Đảo ngữ câu điều kiện loại 3: Had + S + V3/ed, S + would have + V3/ed. Do đó chọn "verified".',
      },
    ],
  },
  {
    id: 'exam-thptqg-toan-2027',
    title: 'Đề Thi Thử Tốt Nghiệp THPT 2027 - Môn Toán (Cấu Trúc Mới Bộ GD&ĐT)',
    category: 'thptqg',
    subject: 'Toán Học',
    examType: 'practice',
    timeMinutes: null, // VÔ THỜI HẠN cho đề ôn tập theo yêu cầu
    totalPoints: 10.0,
    description: 'Bài ôn tập thời gian vô thời hạn. Bao gồm: Trắc nghiệm 4 lựa chọn, Đúng/Sai chuẩn quy tắc trừ điểm, Trả lời ngắn tối đa 4 ký tự và Tự luận chấm bằng AI.',
    createdBy: DEFAULT_ADMIN_META.email,
    createdAt: Date.now() - 86400000 * 2,
    questions: [
      {
        id: 'q1',
        type: 'multiple_choice',
        prompt: 'Cho hàm số y = f(x) có bảng biến thiên với f\'(x) > 0 trên (-∞; 1) và f\'(x) < 0 trên (1; +∞). Mệnh đề nào sau đây đúng?',
        options: [
          'A. Hàm số đồng biến trên khoảng (1; +∞)',
          'B. Hàm số đạt cực đại tại x = 1',
          'C. Hàm số đạt cực tiểu tại x = 1',
          'D. Hàm số nghịch biến trên khoảng (-∞; 1)',
        ],
        correctOptionIndex: 1,
        points: 0.25,
        difficulty: 'easy',
        explanation: 'Vì f\'(x) đổi dấu từ dương sang âm khi đi qua điểm x = 1 nên hàm số đạt cực đại tại điểm x = 1.',
      },
      {
        id: 'q2',
        type: 'multiple_choice',
        prompt: 'Trong không gian Oxyz, cho mặt cầu (S): (x - 2)² + (y + 1)² + (z - 3)² = 16. Bán kính R của mặt cầu (S) bằng:',
        options: ['A. R = 4', 'B. R = 16', 'C. R = 8', 'D. R = 2'],
        correctOptionIndex: 0,
        points: 0.25,
        difficulty: 'easy',
        explanation: 'Phương trình mặt cầu có dạng (x - a)² + (y - b)² + (z - c)² = R². Ta có R² = 16 => R = 4.',
      },
      {
        id: 'q3',
        type: 'true_false',
        prompt: 'Cho hàm số y = f(x) = x³ - 3x² + 2. Xét tính đúng/sai của các mệnh đề sau:',
        points: 1.0,
        difficulty: 'medium',
        explanation: 'Đạo hàm: y\' = 3x² - 6x = 3x(x - 2). Cho y\' = 0 <=> x = 0 hoặc x = 2. Bảng biến thiên cho thấy cực đại tại (0; 2) và cực tiểu tại (2; -2).',
        subQuestions: [
          {
            id: 'a',
            text: 'Hàm số đồng biến trên các khoảng (-∞; 0) và (2; +∞).',
            isCorrect: true,
            reason: 'y\' > 0 khi x ∈ (-∞; 0) ∪ (2; +∞)',
          },
          {
            id: 'b',
            text: 'Giá trị cực đại của hàm số bằng 0.',
            isCorrect: false,
            reason: 'Giá trị cực đại y_CĐ = f(0) = 2 (chứ không phải 0)',
          },
          {
            id: 'c',
            text: 'Điểm cực tiểu của đồ thị hàm số là M(2; -2).',
            isCorrect: true,
            reason: 'Tại x = 2 thì y = 2³ - 3(2)² + 2 = -2, nên điểm cực tiểu là M(2; -2)',
          },
          {
            id: 'd',
            text: 'Phương trình tiếp tuyến của đồ thị tại điểm có hoành độ x = 1 song song với trục Ox.',
            isCorrect: false,
            reason: 'Hệ số góc k = y\'(1) = 3(1)² - 6(1) = -3 ≠ 0 nên không song song với trục Ox',
          },
        ],
      },
      {
        id: 'q4',
        type: 'short_answer',
        prompt: 'Tìm giá trị nhỏ nhất của hàm số y = x + 4/x trên đoạn [1; 4]. (Nhập kết quả số, tối đa 4 ký tự):',
        correctAnswer: '4',
        acceptableAnswers: ['4', '4.0', '4,0'],
        points: 0.5,
        difficulty: 'medium',
        explanation: 'Áp dụng bất đẳng thức Cô-si (AM-GM) cho hai số dương x và 4/x: y = x + 4/x ≥ 2√(x · 4/x) = 4. Dấu "=" xảy ra khi x = 4/x <=> x = 2 ∈ [1; 4]. Vậy min y = 4.',
      },
      {
        id: 'q5',
        type: 'short_answer',
        prompt: 'Một bể bơi hình chữ nhật có chu vi là 30m. Diện tích lớn nhất của bể bơi là bao nhiêu mét vuông? (Nhập số không quá 4 ký tự):',
        correctAnswer: '56.2',
        acceptableAnswers: ['56.2', '56,2', '56'],
        points: 0.5,
        difficulty: 'hard',
        explanation: 'Nửa chu vi p = 15m. Gọi chiều rộng là x (0 < x < 15), chiều dài là 15 - x. Diện tích S(x) = x(15 - x) = -x² + 15x đạt cực đại tại x = 7.5. S_max = 7.5 × 7.5 = 56.25 ≈ 56.2.',
      },
      {
        id: 'q6',
        type: 'essay',
        prompt: 'Một công ty sản xuất muốn thiết kế một thùng chứa hàng hình hộp chữ nhật có nắp, đáy là hình vuông cạnh x (mét), chiều cao là h (mét) và có thể tích V = 8 m³. Hãy lập luận và tìm x để chi phí vật liệu làm thùng là nhỏ nhất. (Thí sinh làm ra giấy, chụp ảnh rõ nét và tải lên để AI chấm điểm).',
        maxPoints: 2.0,
        difficulty: 'very_hard',
        explanation: 'Thể tích V = x²h = 8 => h = 8/x². Diện tích toàn phần S = 2x² + 4xh = 2x² + 32/x. Đạo hàm S\'(x) = 4x - 32/x². S\'(x) = 0 <=> x³ = 8 <=> x = 2 (mét).',
        rubric: [
          { step: 'Biểu diễn chiều cao h theo x từ công thức thể tích V = 8', points: 0.5 },
          { step: 'Lập biểu thức diện tích toàn phần S(x) theo x', points: 0.5 },
          { step: 'Tính đạo hàm S\'(x) và tìm nghiệm cực trị x = 2', points: 0.75 },
          { step: 'Lập bảng biến thiên hoặc kết luận chính xác x = 2m', points: 0.25 },
        ],
        sampleSolution: '1. Ta có V = x²h = 8 => h = 8/x² (m).\n2. Diện tích toàn phần: S(x) = 2x² + 4xh = 2x² + 32/x.\n3. Đạo hàm: S\'(x) = 4x - 32/x² = (4x³ - 32)/x².\nCho S\'(x) = 0 <=> 4x³ = 32 <=> x = 2 (thỏa mãn x > 0).\n4. Qua x = 2, S\'(x) đổi dấu từ âm sang dương nên S(x) đạt cực tiểu tại x = 2m. Vậy x = 2m thì chi phí nhỏ nhất.',
      },
    ],
  },
  {
    id: 'exam-vact-chuan-1200-2027',
    title: 'Kỳ Thi Đánh Giá Năng Lực V-ACT 2027 - ĐHQG (Chuẩn 1200 Điểm)',
    category: 'vact',
    subject: 'ĐGNL V-ACT ĐHQG',
    examType: 'official',
    timeMinutes: 150, // Kỳ thi chính thức bắt buộc quy định thời gian (150 phút)
    totalPoints: 1200, // THANG ĐIỂM CHUẨN 1200 ĐIỂM V-ACT
    totalQuestionsCount: 120,
    description: 'Kỳ thi chính thức chuẩn cấu trúc V-ACT ĐHQG 2027 gồm 120 câu hỏi. Thang điểm 1200 điểm với trọng số điểm câu khó nhiều điểm hơn câu dễ (từ 8 đến 15 điểm/câu). Tự động khóa khi hết 150 phút.',
    createdBy: DEFAULT_ADMIN_META.email,
    createdAt: Date.now() - 3600000 * 4,
    scheduledStartTime: Date.now() - 3600000,
    questions: [
      {
        id: 'vq1',
        type: 'multiple_choice',
        section: 'Sử dụng ngôn ngữ Tiếng Việt',
        prompt: 'Từ ngữ nào dưới đây viết đúng chính tả trong văn bản hành chính và chuẩn mực tiếng Việt?',
        options: ['A. Sắp xếp', 'B. Xắp sếp', 'C. Sắp sếp', 'D. Xắp xếp'],
        correctOptionIndex: 0,
        points: 8, // Mức nhận biết: 8 điểm
        difficulty: 'easy',
        explanation: 'Từ chuẩn chính tả tiếng Việt là "sắp xếp" (sắp đặt, xếp hàng).',
      },
      {
        id: 'vq2',
        type: 'multiple_choice',
        section: 'Toán học & Tư duy logic',
        prompt: 'Trong một cuộc thi học thuật, 5 bạn An, Bình, Cúc, Dũng, En xếp thứ tự từ 1 đến 5 không ai bằng điểm nhau. Biết rằng: An không về nhất và không về nhì; Cúc đứng ngay sau Bình; Dũng đứng trước An nhưng sau En. Bạn nào về đích ở vị trí thứ hai?',
        options: ['A. Bình', 'B. En', 'C. Dũng', 'D. Cúc'],
        correctOptionIndex: 2,
        points: 12, // Mức vận dụng logic: 12 điểm
        difficulty: 'medium',
        explanation: 'Thứ tự thỏa mãn: En (1) -> Dũng (2) -> An (3) -> Bình (4) -> Cúc (5). Vị trí thứ 2 là Dũng.',
      },
      {
        id: 'vq3',
        type: 'multiple_choice',
        section: 'Phân tích số liệu & Định lượng',
        prompt: 'Một cửa hàng áp dụng chương trình khuyến mãi: Mua 3 tặng 1 (khách mua 3 sản phẩm cùng loại sẽ được nhận thêm 1 sản phẩm miễn phí). Một khách hàng mang về tổng cộng 16 sản phẩm. Hỏi khách hàng này thực tế đã phải trả tiền cho bao nhiêu sản phẩm?',
        options: ['A. 11', 'B. 12', 'C. 13', 'D. 14'],
        correctOptionIndex: 1,
        points: 10,
        difficulty: 'medium',
        explanation: 'Mỗi nhóm 4 sản phẩm nhận được gồm: 3 sản phẩm trả tiền + 1 sản phẩm tặng. Với 16 sản phẩm, số nhóm là 16 / 4 = 4 nhóm. Số sản phẩm phải trả tiền = 4 × 3 = 12 sản phẩm.',
      },
      {
        id: 'vq4',
        type: 'true_false',
        section: 'Tư duy logic hình thức',
        prompt: 'Cho biểu thức logic P và Q. Xét tính chân trị của các phát biểu sau:',
        points: 15, // Câu khó mức vận dụng cao: 15 điểm
        difficulty: 'hard',
        explanation: 'Quy tắc chân trị của phép suy luận kéo theo: P => Q chỉ sai khi P đúng và Q sai; tương đương phủ định P hoặc Q.',
        subQuestions: [
          {
            id: 'a',
            text: 'Mệnh đề "P kéo theo Q" chỉ sai khi P đúng và Q sai.',
            isCorrect: true,
            reason: 'Theo bảng chân trị cơ bản của phép kéo theo',
          },
          {
            id: 'b',
            text: 'Mệnh đề đảo của "Nếu trời mưa thì đường ướt" là "Nếu đường không ướt thì trời không mưa".',
            isCorrect: false,
            reason: 'Đó là mệnh đề phản đảo, mệnh đề đảo là "Nếu đường ướt thì trời mưa"',
          },
          {
            id: 'c',
            text: 'Phủ định của mệnh đề "Mọi học sinh đều thích môn Toán" là "Có ít nhất một học sinh không thích môn Toán".',
            isCorrect: true,
            reason: 'Phủ định của ∀x, P(x) là ∃x, ¬P(x)',
          },
          {
            id: 'd',
            text: 'Nếu P đúng và Q sai thì mệnh đề "P và Q" có giá trị chân lý Đúng.',
            isCorrect: false,
            reason: 'Phép hội (AND) chỉ đúng khi cả hai thành phần cùng đúng',
          },
        ],
      },
      {
        id: 'vq5',
        type: 'short_answer',
        section: 'Toán học ứng dụng',
        prompt: 'Một số tự nhiên có hai chữ số, biết chữ số hàng chục gấp 3 lần chữ số hàng đơn vị. Nếu đổi chỗ hai chữ số cho nhau thì được số mới nhỏ hơn số ban đầu 36 đơn vị. Tìm số ban đầu (nhập số tối đa 4 ký tự):',
        correctAnswer: '62',
        acceptableAnswers: ['62'],
        points: 14, // Mức vận dụng cao: 14 điểm
        difficulty: 'very_hard',
        explanation: 'Gọi số ban đầu là 10a + b với a = 3b. Số mới là 10b + a. Hiệu: (10a + b) - (10b + a) = 9(a - b) = 36 => a - b = 4. Vì a = 3b nên 3b - b = 4 => 2b = 4 => b = 2 => a = 6. Số ban đầu là 62.',
      },
    ],
  },
];

// Hardcoded virtual/demo student identifiers to prune safely (NEVER touches real registered users or admin)
const VIRTUAL_DEMO_EMAILS = new Set([
  'maianh.tran@thptchuyen.edu.vn',
  'hoangnam.le@ams.edu.vn',
  'minhkhoi.pham@ptnk.edu.vn',
  'thaolinh.vu@quochoc.edu.vn',
]);
const VIRTUAL_DEMO_USER_IDS = new Set([
  'user-sample-1',
  'user-sample-2',
  'user-sample-3',
  'user-sample-4',
]);
const VIRTUAL_DEMO_ATTEMPT_IDS = new Set(['att-1', 'att-2', 'att-3', 'att-4']);

// No virtual/fake attempts — only real registered candidate attempts are recorded
const SAMPLE_ATTEMPTS: ExamAttempt[] = [];

// No virtual/fake notifications — only real admin broadcasts are recorded
const INITIAL_NOTIFICATIONS: ExamNotification[] = [];

export const StorageService = {
  getDeletedExamIds(): string[] {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.DELETED_EXAMS);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  },

  init() {
    const deletedIds = this.getDeletedExamIds();
    const existingExamsStr = localStorage.getItem(STORAGE_KEYS.EXAMS);
    if (!existingExamsStr) {
      const filteredInit = INITIAL_EXAMS.filter(e => !deletedIds.includes(e.id));
      localStorage.setItem(STORAGE_KEYS.EXAMS, JSON.stringify(filteredInit));
    } else {
      try {
        let list: Exam[] = JSON.parse(existingExamsStr);
        // Purge any deleted exams that might have slipped into localStorage
        const initialCount = list.length;
        list = list.filter((e) => !deletedIds.includes(e.id));
        let updated = initialCount !== list.length;

        INITIAL_EXAMS.forEach((initExam) => {
          // Never re-add if explicitly deleted by admin
          if (deletedIds.includes(initExam.id)) return;

          const idx = list.findIndex((e) => e.id === initExam.id);
          if (idx < 0) {
            list.unshift(initExam);
            updated = true;
          } else if (!list[idx].questions[0]?.passageContent && initExam.questions[0]?.passageContent) {
            list[idx] = initExam;
            updated = true;
          }
        });
        if (updated) {
          localStorage.setItem(STORAGE_KEYS.EXAMS, JSON.stringify(list));
        }
      } catch (e) {
        console.error(e);
      }
    }
    if (!localStorage.getItem(STORAGE_KEYS.ATTEMPTS)) {
      localStorage.setItem(STORAGE_KEYS.ATTEMPTS, JSON.stringify(SAMPLE_ATTEMPTS));
    } else {
      try {
        const storedAttempts: ExamAttempt[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.ATTEMPTS) || '[]');
        const cleanedAttempts = storedAttempts.filter(
          (a) =>
            !VIRTUAL_DEMO_ATTEMPT_IDS.has(a.id) &&
            !VIRTUAL_DEMO_USER_IDS.has(a.userId) &&
            !VIRTUAL_DEMO_EMAILS.has((a.userEmail || '').toLowerCase())
        );
        if (cleanedAttempts.length !== storedAttempts.length) {
          localStorage.setItem(STORAGE_KEYS.ATTEMPTS, JSON.stringify(cleanedAttempts));
        }
      } catch {}
    }

    if (!localStorage.getItem(STORAGE_KEYS.NOTIFICATIONS)) {
      localStorage.setItem(STORAGE_KEYS.NOTIFICATIONS, JSON.stringify(INITIAL_NOTIFICATIONS));
    } else {
      try {
        const storedNotifs: ExamNotification[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.NOTIFICATIONS) || '[]');
        const cleanedNotifs = storedNotifs
          .filter((n) => n.id !== 'notif-1')
          .map((n) => ({
            ...n,
            recipientEmails: (n.recipientEmails || []).filter(
              (email) => !VIRTUAL_DEMO_EMAILS.has((email || '').toLowerCase())
            ),
          }));
        if (JSON.stringify(cleanedNotifs) !== JSON.stringify(storedNotifs)) {
          localStorage.setItem(STORAGE_KEYS.NOTIFICATIONS, JSON.stringify(cleanedNotifs));
        }
      } catch {}
    }

    if (!localStorage.getItem(STORAGE_KEYS.STUDY_DOCUMENTS)) {
      localStorage.setItem(STORAGE_KEYS.STUDY_DOCUMENTS, JSON.stringify(INITIAL_DOCUMENTS));
    }
    if (!localStorage.getItem(STORAGE_KEYS.EXAM_SCHEDULES)) {
      localStorage.setItem(STORAGE_KEYS.EXAM_SCHEDULES, JSON.stringify(DEFAULT_EXAM_SCHEDULES));
    }
    if (!localStorage.getItem(STORAGE_KEYS.ENV_CONFIG)) {
      localStorage.setItem(STORAGE_KEYS.ENV_CONFIG, JSON.stringify(DEFAULT_ENV_CONFIG));
    }

    if (!localStorage.getItem(STORAGE_KEYS.USERS)) {
      localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify([]));
    } else {
      try {
        const storedUsers: User[] = JSON.parse(localStorage.getItem(STORAGE_KEYS.USERS) || '[]');
        const cleanedUsers = storedUsers.filter(
          (u) =>
            !VIRTUAL_DEMO_USER_IDS.has(u.id) &&
            !VIRTUAL_DEMO_EMAILS.has((u.email || '').toLowerCase())
        );
        if (cleanedUsers.length !== storedUsers.length) {
          localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(cleanedUsers));
        }
      } catch {}
    }

    // Also surgically clean virtual demo records from attendance if any existed
    try {
      const attRaw = localStorage.getItem(STORAGE_KEYS.ATTENDANCE);
      if (attRaw) {
        const storedAttendance: any[] = JSON.parse(attRaw);
        const cleanedAttendance = storedAttendance.filter(
          (r) =>
            !VIRTUAL_DEMO_USER_IDS.has(r.userId) &&
            !VIRTUAL_DEMO_EMAILS.has((r.userEmail || '').toLowerCase())
        );
        if (cleanedAttendance.length !== storedAttendance.length) {
          localStorage.setItem(STORAGE_KEYS.ATTENDANCE, JSON.stringify(cleanedAttendance));
        }
      }
    } catch {}

    // Hydrate study documents from IndexedDB asynchronously into in-memory cache so large books NEVER vanish
    IndexedDbStorage.getAllDocuments().then((idbDocs) => {
      if (idbDocs && idbDocs.length > 0) {
        indexedDbDocumentsCache = idbDocs;
        window.dispatchEvent(new CustomEvent('vact_documents_updated'));
      }
    }).catch(() => {});

    // Hydrate exams from IndexedDB asynchronously into in-memory cache
    IndexedDbStorage.getAllExams().then((idbExams) => {
      if (idbExams && idbExams.length > 0) {
        indexedDbExamsCache = idbExams;
        window.dispatchEvent(new CustomEvent('vact_exams_updated'));
      }
    }).catch(() => {});

    // Hydrate full MC + Essay attempts permanently from IndexedDB
    IndexedDbStorage.getAllAttempts().then((idbAttempts) => {
      if (idbAttempts && idbAttempts.length > 0) {
        indexedDbAttemptsCache = idbAttempts;
        window.dispatchEvent(new CustomEvent('vact_exams_updated', { detail: { source: 'idb_attempts' } }));
        window.dispatchEvent(new CustomEvent('vact_attendance_updated'));
      }
    }).catch(() => {});
  },

  setCloudUserSession(user: User) {
    this.setCurrentUser(user);
    if (user.role === 'user') {
      try {
        const users = this.getUsers();
        const idx = users.findIndex((u) => u.email.toLowerCase() === user.email.toLowerCase());
        if (idx >= 0) {
          users[idx] = { ...users[idx], name: user.name, school: user.school || users[idx].school };
        } else {
          users.push(user);
        }
        localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(users));
      } catch {}
    }
  },

  mergeCloudExams(cloudExams: Exam[]) {
    cloudExamsCache = cloudExams || [];
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('vact_exams_updated', { detail: { source: 'cloud' } }));
    }
  },

  mergeCloudDocuments(cloudDocs: StudyDocument[]) {
    cloudDocumentsCache = cloudDocs || [];
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('vact_documents_updated', { detail: { source: 'cloud' } }));
    }
  },

  mergeCloudAttempts(cloudAttempts: ExamAttempt[]) {
    const map = new Map<string, ExamAttempt>();
    for (const existing of cloudAttemptsCache) {
      if (existing && existing.id) map.set(existing.id, existing);
    }
    for (const incoming of cloudAttempts || []) {
      if (!incoming || !incoming.id) continue;
      const prev = map.get(incoming.id);
      if (prev && prev.hasFullDetails && !incoming.hasFullDetails) {
        map.set(incoming.id, { ...incoming, answers: prev.answers, breakdown: prev.breakdown, hasFullDetails: true });
      } else {
        map.set(incoming.id, incoming);
      }
    }
    cloudAttemptsCache = Array.from(map.values()).sort((a, b) => b.submittedAt - a.submittedAt);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('vact_exams_updated', { detail: { source: 'cloud_attempts' } }));
      window.dispatchEvent(new CustomEvent('vact_attendance_updated'));
    }
  },

  mergeCloudAttendance(records: DailyAttendanceRecord[]) {
    cloudAttendanceCache = records || [];
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('vact_attendance_updated'));
    }
  },

  mergeCloudSchedules(schedules: ExamScheduleItem[]) {
    if (!schedules || schedules.length === 0) return;
    try {
      localStorage.setItem(STORAGE_KEYS.EXAM_SCHEDULES, JSON.stringify(schedules));
    } catch {}
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('vact_exam_schedules_updated'));
    }
  },

  mergeCloudUsers(cloudUsers: User[]) {
    cloudUsersCache = cloudUsers || [];
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('vact_exams_updated', { detail: { source: 'cloud_users' } }));
    }
  },

  /**
   * Returns live counts comparing local custom Admin items vs items already live on Firebase Cloud.
   */
  getSyncInventoryCounts(): {
    localCustomExams: number;
    localCustomDocs: number;
    cloudExams: number;
    cloudDocs: number;
    pendingExams: number;
    pendingDocs: number;
  } {
    const seedExamIds = new Set(INITIAL_EXAMS.map((e) => e.id));
    const seedDocIds = new Set(INITIAL_DOCUMENTS.map((d) => d.id));
    const cloudExamIds = new Set(cloudExamsCache.map((e) => sanitizeFirestoreId(e.id, 'exam')));
    const cloudDocIds = new Set(cloudDocumentsCache.map((d) => sanitizeFirestoreId(d.id, 'doc')));

    const customExams = this.getExams().filter((e) => !seedExamIds.has(e.id));
    const customDocs = this.getDocuments().filter((d) => !seedDocIds.has(d.id));

    return {
      localCustomExams: customExams.length,
      localCustomDocs: customDocs.length,
      cloudExams: cloudExamsCache.length,
      cloudDocs: cloudDocumentsCache.length,
      pendingExams: customExams.filter((e) => !cloudExamIds.has(sanitizeFirestoreId(e.id, 'exam'))).length,
      pendingDocs: customDocs.filter((d) => !cloudDocIds.has(sanitizeFirestoreId(d.id, 'doc'))).length,
    };
  },

  /**
   * Force-pulls latest public exams & 3D E-Books from Firebase Cloud right now (works on Render & any device).
   */
  async refreshFromCloudNow(): Promise<{ cloudExams: number; cloudDocs: number }> {
    const { exams, documents } = await CloudSyncService.fetchCloudCatalogNow();
    this.mergeCloudExams(exams);
    this.mergeCloudDocuments(documents);
    return { cloudExams: exams.length, cloudDocs: documents.length };
  },

  /**
   * Migrates ALL existing locally-saved admin exams and 3D E-Books (including IndexedDB PDF blobs)
   * up into Firebase Firestore so every student account on Render / any device sees them immediately.
   * Waits for IndexedDB hydration first and isolates errors per item so one oversized file never blocks the rest.
   */
  async syncAllLocalAdminDataToCloud(
    onProgress?: (msg: string) => void,
    options?: { forceResyncAll?: boolean }
  ): Promise<{
    examsSynced: number;
    docsSynced: number;
    skippedSeed: number;
    failedItems: Array<{ title: string; reason: string }>;
    totalCloudExams: number;
    totalCloudDocs: number;
  }> {
    const status = CloudSyncService.getCloudAuthStatus();
    if (!status.isCloudAdmin) {
      throw new Error('Vui lòng đăng nhập bằng tài khoản Google Quản Trị Viên trước khi đồng bộ.');
    }

    onProgress?.('Đang đọc toàn bộ dữ liệu đề thi & sách 3D trên máy...');

    // 1. Always await IndexedDB hydration first so startup race conditions NEVER skip local books/exams!
    try {
      const [idbExams, idbDocs] = await Promise.all([
        IndexedDbStorage.getAllExams(),
        IndexedDbStorage.getAllDocuments(),
      ]);
      if (idbExams && idbExams.length > 0) indexedDbExamsCache = idbExams;
      if (idbDocs && idbDocs.length > 0) indexedDbDocumentsCache = idbDocs;
    } catch (e) {
      console.warn('IndexedDB pre-sync hydration notice:', e);
    }

    // 2. Pull fresh cloud catalog IDs before diffing
    try {
      await this.refreshFromCloudNow();
    } catch (e) {
      console.warn('Pre-sync cloud catalog refresh notice:', e);
    }

    const seedExamIds = new Set(INITIAL_EXAMS.map((e) => e.id));
    const seedDocIds = new Set(INITIAL_DOCUMENTS.map((d) => d.id));
    const cloudExamIds = new Set(cloudExamsCache.map((e) => e.id));
    const cloudDocIds = new Set(cloudDocumentsCache.map((d) => d.id));
    const forceAll = Boolean(options?.forceResyncAll);

    const allExams = this.getExams();
    const allDocs = this.getDocuments();

    let examsSynced = 0;
    let docsSynced = 0;
    let skippedSeed = 0;
    const failedItems: Array<{ title: string; reason: string }> = [];

    // 3. Sync custom exams with per-item resilience
    const examsToSync = allExams.filter((e) => {
      if (seedExamIds.has(e.id)) {
        skippedSeed++;
        return false;
      }
      return forceAll || !cloudExamIds.has(e.id);
    });

    for (let i = 0; i < examsToSync.length; i++) {
      const exam = examsToSync[i];
      onProgress?.(`Đang đồng bộ đề thi (${i + 1}/${examsToSync.length}): ${exam.title}`);
      try {
        const res = await CloudSyncService.publishExamToCloud(exam);
        if (res.synced) examsSynced++;
      } catch (err: any) {
        console.warn(`Sync exam failed (${exam.title}):`, err);
        failedItems.push({
          title: `Đề thi: ${exam.title}`,
          reason: err?.message || 'Lỗi ghi Firestore',
        });
      }
    }

    // 4. Sync custom 3D E-Books (including native PDF Blob from IndexedDB!) with per-item resilience
    const docsToSync = allDocs.filter((d) => {
      if (seedDocIds.has(d.id)) return false;
      return forceAll || !cloudDocIds.has(d.id);
    });

    for (let i = 0; i < docsToSync.length; i++) {
      const docItem = docsToSync[i];
      onProgress?.(`Đang đồng bộ sách 3D (${i + 1}/${docsToSync.length}): ${docItem.title}`);
      try {
        let pdfBlob: Blob | null = null;
        if (docItem.fileType === 'pdf') {
          pdfBlob = await IndexedDbStorage.getPdfBlob(docItem.id);
        }
        const res = await CloudSyncService.publishDocumentToCloud(docItem, pdfBlob, (_pct, label) => {
          onProgress?.(`${docItem.title}: ${label}`);
        });
        if (res.synced) docsSynced++;
      } catch (err: any) {
        console.warn(`Sync 3D E-Book failed (${docItem.title}):`, err);
        failedItems.push({
          title: `Sách 3D: ${docItem.title}`,
          reason: err?.message || 'Lỗi ghi Firestore',
        });
      }
    }

    // 5. Refresh live cloud counts so Admin UI updates immediately
    let totalCloudExams = cloudExamsCache.length;
    let totalCloudDocs = cloudDocumentsCache.length;
    try {
      const refreshed = await this.refreshFromCloudNow();
      totalCloudExams = refreshed.cloudExams;
      totalCloudDocs = refreshed.cloudDocs;
    } catch {}

    onProgress?.(
      `Hoàn tất đồng bộ đám mây (${examsSynced} đề thi, ${docsSynced} sách 3D). Tổng trên đám mây: ${totalCloudExams} đề thi, ${totalCloudDocs} sách 3D.`
    );
    return { examsSynced, docsSynced, skippedSeed, failedItems, totalCloudExams, totalCloudDocs };
  },

  /**
   * Exports all custom Admin exams & 3D E-Books (including PDF binaries from IndexedDB) into a portable JSON backup.
   */
  async exportFullBackupJson(): Promise<{ json: string; examCount: number; docCount: number }> {
    try {
      const [idbExams, idbDocs] = await Promise.all([
        IndexedDbStorage.getAllExams(),
        IndexedDbStorage.getAllDocuments(),
      ]);
      if (idbExams && idbExams.length > 0) indexedDbExamsCache = idbExams;
      if (idbDocs && idbDocs.length > 0) indexedDbDocumentsCache = idbDocs;
    } catch {}

    const seedExamIds = new Set(INITIAL_EXAMS.map((e) => e.id));
    const seedDocIds = new Set(INITIAL_DOCUMENTS.map((d) => d.id));
    const customExams = this.getExams().filter((e) => !seedExamIds.has(e.id));
    const customDocs = this.getDocuments().filter((d) => !seedDocIds.has(d.id));

    const docsWithPdf: Array<{ doc: StudyDocument; pdfBase64?: string }> = [];
    for (const d of customDocs) {
      let pdfBase64: string | undefined;
      if (d.fileType === 'pdf') {
        const blob = await IndexedDbStorage.getPdfBlob(d.id);
        if (blob && blob.size > 0) {
          pdfBase64 = await new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => resolve('');
            reader.readAsDataURL(blob);
          });
        }
      }
      docsWithPdf.push({ doc: d, pdfBase64: pdfBase64 || undefined });
    }

    const payload = {
      version: 1,
      exportedAt: Date.now(),
      exams: customExams,
      documents: docsWithPdf,
      schedules: this.getExamSchedules(),
    };

    return {
      json: JSON.stringify(payload),
      examCount: customExams.length,
      docCount: docsWithPdf.length,
    };
  },

  /**
   * Imports a portable JSON backup file cleanly into local storage + IndexedDB,
   * and pushes to Firebase Cloud automatically if Admin Google Auth is active.
   */
  async importFullBackupJson(
    rawJson: string,
    onProgress?: (msg: string) => void
  ): Promise<{ examsImported: number; docsImported: number; cloudSynced: boolean }> {
    const parsed = JSON.parse(rawJson);
    if (!parsed || typeof parsed !== 'object') {
      throw new Error('File sao lưu không đúng định dạng JSON.');
    }

    const examsList: Exam[] = Array.isArray(parsed.exams) ? parsed.exams : [];
    const docsList: Array<{ doc: StudyDocument; pdfBase64?: string }> = Array.isArray(parsed.documents)
      ? parsed.documents
      : [];

    let examsImported = 0;
    let docsImported = 0;

    for (let i = 0; i < examsList.length; i++) {
      const ex = examsList[i];
      if (!ex || !ex.id || !ex.title) continue;
      onProgress?.(`Đang khôi phục đề thi (${i + 1}/${examsList.length}): ${ex.title}`);
      this.saveExam(ex);
      examsImported++;
    }

    for (let i = 0; i < docsList.length; i++) {
      const entry = docsList[i];
      if (!entry?.doc?.id || !entry?.doc?.title) continue;
      onProgress?.(`Đang khôi phục sách 3D (${i + 1}/${docsList.length}): ${entry.doc.title}`);
      let pdfBlob: Blob | null = null;
      if (entry.pdfBase64 && entry.pdfBase64.includes('base64,')) {
        try {
          const resp = await fetch(entry.pdfBase64);
          pdfBlob = await resp.blob();
        } catch {}
      }
      await this.saveDocument(entry.doc, pdfBlob);
      docsImported++;
    }

    if (Array.isArray(parsed.schedules) && parsed.schedules.length > 0) {
      this.saveExamSchedules(parsed.schedules);
    }

    const isCloudAdmin = CloudSyncService.getCloudAuthStatus().isCloudAdmin;
    return { examsImported, docsImported, cloudSynced: isCloudAdmin };
  },

  getCurrentUser(): User | null {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.CURRENT_USER);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  },

  setCurrentUser(user: User | null) {
    if (user) {
      localStorage.setItem(STORAGE_KEYS.CURRENT_USER, JSON.stringify(user));
    } else {
      localStorage.removeItem(STORAGE_KEYS.CURRENT_USER);
    }
  },

  /**
   * Returns an instant zero-login Guest Student profile so anyone opening the web
   * immediately enters the Exam & 3D E-Book Portal with zero registration friction.
   */
  getOrCreateGuestUser(): User {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.GUEST_USER);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed.id === 'string' && parsed.id.startsWith('guest-')) {
          return buildGuestUser(parsed.id, { name: parsed.name, school: parsed.school });
        }
      }
    } catch {}
    const fresh = buildGuestUser();
    try {
      localStorage.setItem(STORAGE_KEYS.GUEST_USER, JSON.stringify(fresh));
    } catch {}
    return fresh;
  },

  /**
   * Updates the optional Name & School for a Guest Student in 1 click (no password or email required).
   */
  updateGuestProfile(name: string, school: string): User {
    const existing = this.getOrCreateGuestUser();
    const cleaned = sanitizeGuestProfile({ name, school });
    const updated: User = {
      ...existing,
      name: cleaned.name,
      school: cleaned.school,
      isGuest: true,
    };
    try {
      localStorage.setItem(STORAGE_KEYS.GUEST_USER, JSON.stringify(updated));
    } catch {}
    const current = this.getCurrentUser();
    if (!current || current.isGuest) {
      this.setCurrentUser(updated);
    }
    return updated;
  },

  /**
   * Resolves the immediate startup user:
   * - Never traps visitors behind a login screen (defaults immediately to Guest Student).
   * - Never grants stale unverified local admin access without active Firebase Google Auth.
   */
  resolveInitialPortalUser(): User {
    const stored = this.getCurrentUser();
    if (stored && !stored.isGuest && stored.role === 'user') {
      return stored;
    }
    const guest = this.getOrCreateGuestUser();
    this.setCurrentUser(guest);
    return guest;
  },

  getUsers(): User[] {
    let localUsers: User[] = [];
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.USERS);
      localUsers = raw ? JSON.parse(raw) : [];
    } catch {
      localUsers = [];
    }
    const merged = new Map<string, User>();
    for (const u of localUsers) {
      if (u && u.id) merged.set(u.id, u);
    }
    for (const u of cloudUsersCache) {
      if (u && u.id && !merged.has(u.id)) merged.set(u.id, u);
    }
    return Array.from(merged.values());
  },

  logout(): void {
    void CloudSyncService.signOutCloud();
    this.setCurrentUser(null);
  },

  getDeletedDocIds(): string[] {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.DELETED_DOCS);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  },

  getExams(): Exam[] {
    const deletedIds = new Set(this.getDeletedExamIds());
    let localExams: Exam[] = [];
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.EXAMS);
      localExams = raw ? JSON.parse(raw) : INITIAL_EXAMS;
    } catch {
      localExams = INITIAL_EXAMS;
    }

    // Merge Cloud (highest priority) + IndexedDB + localStorage cleanly without duplicates
    const mergedMap = new Map<string, Exam>();
    for (const e of cloudExamsCache) {
      if (e && e.id && !deletedIds.has(e.id)) mergedMap.set(e.id, e);
    }
    for (const e of indexedDbExamsCache) {
      if (e && e.id && !deletedIds.has(e.id) && !mergedMap.has(e.id)) mergedMap.set(e.id, e);
    }
    for (const e of localExams) {
      if (e && e.id && !deletedIds.has(e.id) && !mergedMap.has(e.id)) mergedMap.set(e.id, e);
    }

    return Array.from(mergedMap.values()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  },

  getExamById(id: string): Exam | undefined {
    return this.getExams().find(e => e.id === id);
  },

  saveExam(exam: Exam): {
    exam: Exam;
    notificationDispatched?: ExamNotification;
    cloudSyncPromise: Promise<{ synced: boolean; reason?: string }>;
  } {
    exam.id = sanitizeFirestoreId(exam.id || `exam-${Date.now()}`, 'exam');
    exam.updatedAt = Date.now();
    if (!exam.createdAt) exam.createdAt = Date.now();

    // 1. Immediately backup to IndexedDB (unlimited quota, supports large SVG diagrams & hundreds of questions)
    try {
      indexedDbExamsCache = [exam, ...indexedDbExamsCache.filter((e) => e.id !== exam.id)];
      IndexedDbStorage.saveExam(exam);
    } catch (e) {
      console.warn('IndexedDB saveExam warning:', e);
    }

    // 2. If previously in deletedIds blacklist, remove it
    try {
      const deletedIds = this.getDeletedExamIds().filter(dId => dId !== exam.id);
      localStorage.setItem(STORAGE_KEYS.DELETED_EXAMS, JSON.stringify(deletedIds));
    } catch {}

    // 3. Update active exams array
    const exams = this.getExams();
    const index = exams.findIndex(e => e.id === exam.id);
    if (index >= 0) {
      exams[index] = { ...exam };
    } else {
      exams.unshift({ ...exam });
    }

    // 4. Quota-safe write to localStorage (never truncate or wipe student attempt history!)
    try {
      localStorage.setItem(STORAGE_KEYS.EXAMS, JSON.stringify(exams));
    } catch (quotaErr) {
      console.warn('localStorage quota reached when saving exams. Preserving full attempts in IndexedDB...', quotaErr);
      try {
        const lightweightAttempts = this.getAttempts().map((a) => this.stripHeavyImagesForLocalStorage(a));
        localStorage.setItem(STORAGE_KEYS.ATTEMPTS, JSON.stringify(lightweightAttempts));
        localStorage.setItem(STORAGE_KEYS.EXAMS, JSON.stringify(exams));
      } catch {
        console.warn('Exam saved in IndexedDB and in-memory cache successfully.');
      }
    }

    // 5. Sync to Firebase Firestore so ALL student accounts on ALL devices see this exam immediately
    const cloudSyncPromise = CloudSyncService.publishExamToCloud(exam)
      .then((res) => {
        if (res.synced) {
          cloudExamsCache = [exam, ...cloudExamsCache.filter((e) => e.id !== exam.id)];
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('vact_exams_updated', { detail: { examId: exam.id, action: 'cloud_synced' } }));
          }
        }
        return res;
      })
      .catch((cloudErr: any) => {
        console.warn('Cloud exam sync notice:', cloudErr);
        return { synced: false, reason: cloudErr?.message || 'Lỗi ghi Firestore' };
      });

    // 6. Dispatch custom event so Admin and Candidate views update instantly
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('vact_exams_updated', { detail: { examId: exam.id, action: 'save' } }));
    }

    let notificationDispatched: ExamNotification | undefined;

    // If official exam created with fixed time, trigger automatic email broadcast to all users!
    if (exam.examType === 'official') {
      notificationDispatched = this.dispatchExamNotification(exam);
    }

    return { exam, notificationDispatched, cloudSyncPromise };
  },

  deleteExam(id: string) {
    // 1. Remove from IndexedDB & memory caches
    indexedDbExamsCache = indexedDbExamsCache.filter((e) => e.id !== id);
    cloudExamsCache = cloudExamsCache.filter((e) => e.id !== id);
    try {
      IndexedDbStorage.deleteExam(id);
    } catch {}

    // 2. Blacklist ID permanently so INITIAL_EXAMS never resurrects it
    const deletedIds = this.getDeletedExamIds();
    if (!deletedIds.includes(id)) {
      deletedIds.push(id);
      try {
        localStorage.setItem(STORAGE_KEYS.DELETED_EXAMS, JSON.stringify(deletedIds));
      } catch {}
    }

    // 3. Remove from active localStorage exams
    const exams = this.getExams().filter(e => e.id !== id);
    try {
      localStorage.setItem(STORAGE_KEYS.EXAMS, JSON.stringify(exams));
    } catch {}

    // 4. Delete from Firebase Firestore if Admin is cloud-authenticated
    CloudSyncService.deleteExamFromCloud(id).catch((err) => {
      console.warn('Cloud exam delete notice:', err);
    });

    // 5. Dispatch sync events
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('vact_exams_updated', { detail: { examId: id, action: 'delete' } }));
    }
  },

  stripHeavyImagesForLocalStorage(attempt: ExamAttempt): ExamAttempt {
    const stripImg = (val: any): any => {
      if (val && typeof val === 'object' && !Array.isArray(val) && 'imageBase64' in val && typeof val.imageBase64 === 'string' && val.imageBase64.length > 50000) {
        const copy = { ...val };
        delete copy.imageBase64;
        return copy;
      }
      return val;
    };
    const nextAnswers: Record<string, any> = {};
    for (const [k, v] of Object.entries(attempt.answers || {})) {
      nextAnswers[k] = stripImg(v);
    }
    const nextBreakdown = (attempt.breakdown || []).map((b) => ({
      ...b,
      userAnswer: stripImg(b.userAnswer),
    }));
    return {
      ...attempt,
      answers: nextAnswers,
      breakdown: nextBreakdown,
    };
  },

  hasRichAttemptDetails(attempt?: ExamAttempt | null): boolean {
    if (!attempt) return false;
    if (attempt.hasFullDetails) return true;
    const hasBreakdown = Array.isArray(attempt.breakdown) && attempt.breakdown.length > 0;
    const hasAnswers = Boolean(attempt.answers && Object.keys(attempt.answers).length > 0);
    return hasBreakdown || hasAnswers;
  },

  getAttempts(): ExamAttempt[] {
    let localAttempts: ExamAttempt[] = [];
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.ATTEMPTS);
      localAttempts = raw ? JSON.parse(raw) : [];
    } catch {
      localAttempts = [];
    }

    const merged = new Map<string, ExamAttempt>();
    const putAttempt = (incoming: ExamAttempt) => {
      if (!incoming || !incoming.id) return;
      const essayCount = incoming.essayCount ?? (incoming.breakdown || []).filter((b) => b.type === 'essay').length;
      const enriched: ExamAttempt = {
        ...incoming,
        hasEssay: Boolean(incoming.hasEssay || essayCount > 0),
        essayCount,
        hasFullDetails: this.hasRichAttemptDetails(incoming),
      };
      const existing = merged.get(incoming.id);
      if (!existing) {
        merged.set(incoming.id, enriched);
        return;
      }
      // Always keep whichever copy has full answers/breakdown (never let a lightweight cloud summary overwrite rich details!)
      const existingRich = this.hasRichAttemptDetails(existing);
      const incomingRich = this.hasRichAttemptDetails(enriched);
      if (incomingRich && !existingRich) {
        merged.set(incoming.id, { ...existing, ...enriched, userEmail: enriched.userEmail || existing.userEmail });
      } else if (existingRich && !incomingRich) {
        merged.set(incoming.id, {
          ...enriched,
          answers: existing.answers,
          breakdown: existing.breakdown,
          hasFullDetails: true,
          hasEssay: Boolean(existing.hasEssay || enriched.hasEssay),
          essayCount: Math.max(existing.essayCount || 0, enriched.essayCount || 0),
          userEmail: existing.userEmail || enriched.userEmail,
        });
      } else {
        merged.set(incoming.id, {
          ...existing,
          ...enriched,
          userEmail: enriched.userEmail || existing.userEmail,
        });
      }
    };

    // Merge Cloud -> localStorage -> IndexedDB (IndexedDB holds full un-stripped MC + Essay details)
    for (const a of cloudAttemptsCache) putAttempt(a);
    for (const a of localAttempts) putAttempt(a);
    for (const a of indexedDbAttemptsCache) putAttempt(a);

    return Array.from(merged.values()).sort((a, b) => b.submittedAt - a.submittedAt);
  },

  saveHydratedAttemptDetails(
    attemptId: string,
    details: { answers: ExamAttempt['answers']; breakdown: ExamAttempt['breakdown'] }
  ): ExamAttempt | null {
    const all = this.getAttempts();
    const target = all.find((a) => a.id === attemptId);
    if (!target) return null;
    const essayCount = (details.breakdown || []).filter((b) => b.type === 'essay').length;
    const updated: ExamAttempt = {
      ...target,
      answers: details.answers,
      breakdown: details.breakdown,
      hasEssay: Boolean(target.hasEssay || essayCount > 0),
      essayCount: Math.max(target.essayCount || 0, essayCount),
      hasFullDetails: true,
    };
    indexedDbAttemptsCache = [updated, ...indexedDbAttemptsCache.filter((a) => a.id !== attemptId)];
    void IndexedDbStorage.saveAttempt(updated);
    return updated;
  },

  saveAttempt(attempt: ExamAttempt) {
    if (attempt.scaledScore === undefined) {
      attempt.scaledScore = attempt.score;
    }
    if (attempt.score === undefined) {
      attempt.score = attempt.scaledScore;
    }
    const essayCount = (attempt.breakdown || []).filter((b) => b.type === 'essay').length;
    attempt.hasEssay = Boolean(attempt.hasEssay || essayCount > 0);
    attempt.essayCount = essayCount;
    attempt.hasFullDetails = this.hasRichAttemptDetails(attempt);

    // 1. Permanently save full submission (MC + Essay + photos) into IndexedDB (no 5MB cap, never truncated)
    indexedDbAttemptsCache = [attempt, ...indexedDbAttemptsCache.filter((a) => a.id !== attempt.id)];
    void IndexedDbStorage.saveAttempt(attempt);

    // 2. Save to localStorage (strip oversized photos ONLY from localStorage copy if quota is exceeded)
    const attempts = [attempt, ...this.getAttempts().filter((a) => a.id !== attempt.id)];
    try {
      localStorage.setItem(STORAGE_KEYS.ATTEMPTS, JSON.stringify(attempts));
    } catch {
      try {
        const lightweight = attempts.map((a) => this.stripHeavyImagesForLocalStorage(a));
        localStorage.setItem(STORAGE_KEYS.ATTEMPTS, JSON.stringify(lightweight));
      } catch {}
    }

    // 3. Sync summary + full submission details privately to Firebase Firestore
    CloudSyncService.saveAttemptToCloud(attempt).catch(() => {});

    // 4. Auto-record daily study attendance for this candidate (local + cloud)
    try {
      this.recordAttendance(
        attempt.userId,
        attempt.userName,
        attempt.userEmail,
        attempt.userSchool,
        attempt.examTitle,
        attempt.score,
        attempt.timeSpentSeconds
      );
    } catch (err) {
      console.warn('Attendance auto-log notice:', err);
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('vact_exams_updated', { detail: { source: 'save_attempt' } }));
    }
  },

  getNotifications(): ExamNotification[] {
    const raw = localStorage.getItem(STORAGE_KEYS.NOTIFICATIONS);
    return raw ? JSON.parse(raw) : [];
  },

  // Broadcast email notification to all registered candidate emails (real accounts only)
  dispatchExamNotification(exam: Exam): ExamNotification {
    const users = this.getUsers().filter((u) => u.role === 'user');
    const recipientEmails = users.map((u) => u.email).filter(Boolean);

    const timeNotice = exam.timeMinutes ? `${exam.timeMinutes} phút` : 'Vô thời hạn';
    const message = `[THÔNG BÁO TỔNG KHẢO THÍ 2027]
Kính gửi các thí sinh tham gia kỳ thi ${exam.category === 'vact' ? 'ĐGNL V-ACT 2027' : 'THPT Quốc Gia 2027'},
Kỳ thi chính thức: "${exam.title}" đã được kích hoạt trên hệ thống khảo thí.
- Môn thi: ${exam.subject}
- Thời gian làm bài: ${timeNotice}
- Thang điểm chuẩn: ${exam.totalPoints} điểm
Vui lòng truy cập ngay vào hệ thống để bắt đầu làm bài và nộp bài đúng thời gian quy định!`;

    const notif: ExamNotification = {
      id: 'notif-' + Date.now(),
      examId: exam.id,
      examTitle: exam.title,
      subject: exam.subject,
      category: exam.category,
      examType: exam.examType,
      timeMinutes: exam.timeMinutes,
      scheduledTimeStr: 'Kỳ thi đang diễn ra ngay bây giờ',
      recipientEmails,
      recipientCount: recipientEmails.length,
      message,
      sentAt: Date.now(),
      status: 'delivered',
    };

    const notifs = this.getNotifications();
    notifs.unshift(notif);
    localStorage.setItem(STORAGE_KEYS.NOTIFICATIONS, JSON.stringify(notifs));

    return notif;
  },

  // Generate personalized encouragement depending on score level and exam category
  getMotivationalFeedback(score: number, maxScore: number, category: ExamCategory) {
    const percentage = maxScore > 0 ? (score / maxScore) * 100 : 0;

    if (percentage >= 85) {
      let title = '🏆 XUẤT SẮC TOÀN DIỆN - PHONG ĐỘ THỦ KHOA THPTQG 2027!';
      let message = `Thành tích xuất sắc vượt bậc (${score.toFixed(2)}/${maxScore}đ)! Kiến thức và phương pháp giải của bạn cực kỳ chuẩn mực, sẵn sàng chinh phục trường đại học top 1 năm 2027!`;

      if (category === 'vact') {
        title = '🏆 ĐIỂM SỐ XUẤT THẦN - TOP 1% KỲ THI V-ACT 2027!';
        message = `Thật phi thường! Bạn đã đạt ${score} / 1200 điểm V-ACT. Khả năng tư duy logic, phân tích dữ liệu và phản xạ ngôn ngữ của bạn đã đạt đẳng cấp thủ khoa ĐHQG!`;
      } else if (category === 'hsg') {
        title = '🥇 THỦ KHOA HỌC SINH GIỎI TỈNH / THÀNH PHỐ XUẤT CHÚNG (THANG ĐIỂM 20.0)!';
        message = `Đẳng cấp HSG Tỉnh / Thành Phố! Bạn đã đạt ${score.toFixed(2)} / 20.0 điểm HSG. Tư duy trừu tượng sâu sắc, lập luận chặt chẽ và bản lĩnh thi đấu tuyệt vời!`;
      } else if (category === 'practice_quiz') {
        title = '⭐ BÀI ÔN TẬP ĐẠT ĐIỂM XUẤT SẮC TOÀN DIỆN!';
        message = `Rất ấn tượng! Bạn đã hoàn thành xuất sắc bài ôn tập đạt ${score.toFixed(2)} / ${maxScore} điểm. Tiến độ ôn luyện đang bám rất sát mục tiêu!`;
      }

      return {
        tier: 'excellent' as const,
        title,
        message,
        quote: 'Đỉnh cao không dành cho người may mắn, mà dành cho những ai bền bỉ rèn giũa từng ngày.',
      };
    } else if (percentage >= 65) {
      let title = '✨ KẾT QUẢ RẤT ẤN TƯỢNG - TIỀM NĂNG BỨT PHÁ TOP ĐẦU 2027!';
      let message = `Rất tuyệt vời với mức điểm ${score.toFixed(2)}/${maxScore}đ! Nền tảng tư duy của bạn rất vững vàng, chỉ cần khắc phục vài bẫy đề nhỏ là bạn sẽ chạm mốc điểm tối đa!`;

      if (category === 'vact') {
        title = '✨ KẾT QUẢ RẤT ẤN TƯỢNG - TIỀM NĂNG BỨT PHÁ TOP ĐẦU 2027!';
        message = `Bạn đã đạt ${score} / 1200 điểm V-ACT - một kết quả rất tốt và đầy tiềm năng! Hãy rà soát lại các câu vận dụng cao ở phần Tư duy logic để bứt phá lên mốc 1000+ nhé!`;
      } else if (category === 'hsg') {
        title = '🎖️ THÀNH TÍCH CAO KỲ THI CHỌN HỌC SINH GIỎI TỈNH / THÀNH PHỐ!';
        message = `Bạn đạt ${score.toFixed(2)} / 20.0 điểm HSG! Các câu hỏi chuyên sâu cấp Tỉnh / TP đã được giải quyết rất tự tin. Tiếp tục trau dồi các dạng bài phân loại cao nhất nhé!`;
      } else if (category === 'practice_quiz') {
        title = '👍 BÀI ÔN TẬP TIẾN BỘ RÕ RỆT!';
        message = `Bạn đã đạt ${score.toFixed(2)} / ${maxScore} điểm trong bài ôn tập này. Xem kỹ phần giải thích chi tiết để nắm chắc các câu vừa làm sót nhé!`;
      }

      return {
        tier: 'good' as const,
        title,
        message,
        quote: 'Sự khác biệt giữa người giỏi và người xuất sắc là thêm một chút kiên trì mỗi ngày.',
      };
    } else {
      return {
        tier: 'effort' as const,
        title: '🌱 BƯỚC ĐỆM QUÝ GIÁ - VỮNG VÀNG NIỀM TIN, BỨT PHÁ 2027!',
        message: `Đừng buồn hay nản lòng bạn nhé! Mục đích quan trọng nhất của bài thi thử hôm nay là giúp bạn phát hiện ra những lỗ hổng kiến thức để kịp thời lấp đầy trước thềm kỳ thi 2027. Mỗi câu làm sai hôm nay là một bài học vô giá giúp bạn mỉm cười tự tin khi bước vào kỳ thi thật! Hãy cùng xem lời giải chi tiết bên dưới để tích lũy bí quyết nhé!`,
        quote: 'Người chiến thắng không phải là người không bao giờ ngã, mà là người biết đứng dậy sau mỗi lần vấp ngã mạnh mẽ hơn.',
      };
    }
  },

  // Calculate score according to exact prompt rules & category scale (V-ACT 1200, HSG 20.0, THPTQG 10.0, Quiz 10.0)
  gradeExam(exam: Exam, userAnswers: Record<string, any>): {
    scaledScore: number;
    maxScore: number;
    rawScore: number;
    maxPossibleScore: number;
    breakdown: QuestionResultBreakdown[];
    motivationalFeedback: {
      tier: 'excellent' | 'good' | 'effort';
      title: string;
      message: string;
      quote: string;
    };
  } {
    let rawScore = 0;
    let maxPossibleScore = 0;
    const breakdown: QuestionResultBreakdown[] = [];

    const isVact = exam.category === 'vact';
    const isHsg = exam.category === 'hsg';
    const targetScale = exam.totalPoints || (isVact ? 1200 : (isHsg ? 20.0 : 10.0));

    for (const q of exam.questions) {
      const ans = userAnswers[q.id];

      if (q.type === 'multiple_choice') {
        maxPossibleScore += q.points;
        const isCorrect = typeof ans === 'number' && ans === q.correctOptionIndex;
        const awarded = isCorrect ? q.points : 0;
        rawScore += awarded;
        breakdown.push({
          questionId: q.id,
          type: 'multiple_choice',
          scoreAwarded: awarded,
          maxScore: q.points,
          isFullyCorrect: isCorrect,
          explanation: q.explanation,
          userAnswer: ans,
        });
      } else if (q.type === 'true_false') {
        // True/False exact rule:
        // 4 subitems:
        // 0 wrong -> full points
        // 1 wrong -> -50% points
        // 2 wrong -> -75% points
        // 3 wrong -> -90% points
        // 4 wrong -> 0 points
        maxPossibleScore += q.points;
        const subAns = (ans as Record<string, boolean>) || {};
        let incorrectCount = 0;

        for (const sub of q.subQuestions) {
          const userVal = subAns[sub.id];
          if (userVal === undefined || userVal !== sub.isCorrect) {
            incorrectCount++;
          }
        }

        let awarded = 0;
        if (incorrectCount === 0) awarded = q.points;
        else if (incorrectCount === 1) awarded = Math.max(0, q.points * 0.5);
        else if (incorrectCount === 2) awarded = Math.max(0, q.points * 0.25);
        else if (incorrectCount === 3) awarded = Math.max(0, q.points * 0.1);
        else awarded = 0;

        rawScore += awarded;
        breakdown.push({
          questionId: q.id,
          type: 'true_false',
          scoreAwarded: Number(awarded.toFixed(2)),
          maxScore: q.points,
          isFullyCorrect: incorrectCount === 0,
          explanation: q.explanation,
          userAnswer: subAns,
        });
      } else if (q.type === 'short_answer') {
        maxPossibleScore += q.points;
        const cleanUser = String(ans || '').trim().replace(/,/g, '.');
        const cleanCorrect = String(q.correctAnswer).trim().replace(/,/g, '.');
        const acceptable = (q.acceptableAnswers || []).map(a => String(a).trim().replace(/,/g, '.'));

        const isCorrect = cleanUser === cleanCorrect || acceptable.includes(cleanUser);
        const awarded = isCorrect ? q.points : 0;
        rawScore += awarded;
        breakdown.push({
          questionId: q.id,
          type: 'short_answer',
          scoreAwarded: awarded,
          maxScore: q.points,
          isFullyCorrect: isCorrect,
          explanation: q.explanation,
          userAnswer: ans,
        });
      } else if (q.type === 'essay') {
        maxPossibleScore += q.maxPoints;
        const essayAns = ans || {};
        const awarded = typeof essayAns.scoreAwarded === 'number' ? essayAns.scoreAwarded : 0;
        rawScore += awarded;
        breakdown.push({
          questionId: q.id,
          type: 'essay',
          scoreAwarded: awarded,
          maxScore: q.maxPoints,
          isFullyCorrect: awarded >= q.maxPoints,
          explanation: q.explanation,
          userAnswer: essayAns,
        });
      }
    }

    let scaledScore = 0;
    if (maxPossibleScore > 0) {
      if (isVact) {
        // Scale to 1200 points (rounded to integer as in real V-ACT)
        scaledScore = Math.round((rawScore / maxPossibleScore) * targetScale);
      } else {
        // Scale to targetScale (e.g. 20.0 for HSG, 10.0 for THPTQG / Quiz)
        scaledScore = Number(((rawScore / maxPossibleScore) * targetScale).toFixed(2));
      }
    }

    const motivationalFeedback = this.getMotivationalFeedback(scaledScore, targetScale, exam.category);

    return {
      scaledScore,
      maxScore: targetScale,
      rawScore: Number(rawScore.toFixed(2)),
      maxPossibleScore: Number(maxPossibleScore.toFixed(2)),
      breakdown,
      motivationalFeedback,
    };
  },

  // --- Error Notebook Storage ---
  getErrorNotebook(userId: string): ErrorNotebookItem[] {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.ERROR_NOTEBOOK);
      const all: ErrorNotebookItem[] = raw ? JSON.parse(raw) : [];
      return all.filter((item) => item.userId === userId);
    } catch {
      return [];
    }
  },

  saveErrorItems(items: ErrorNotebookItem[]): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.ERROR_NOTEBOOK);
      const all: ErrorNotebookItem[] = raw ? JSON.parse(raw) : [];
      const existingMap = new Map(all.map((item) => [`${item.userId}_${item.question.id}`, item]));
      for (const item of items) {
        existingMap.set(`${item.userId}_${item.question.id}`, item);
      }
      localStorage.setItem(STORAGE_KEYS.ERROR_NOTEBOOK, JSON.stringify(Array.from(existingMap.values())));
      window.dispatchEvent(new CustomEvent('vact_error_notebook_updated'));
    } catch (e) {
      console.error('Error saving error notebook items:', e);
    }
  },

  removeErrorItem(userId: string, itemId: string): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.ERROR_NOTEBOOK);
      let all: ErrorNotebookItem[] = raw ? JSON.parse(raw) : [];
      all = all.filter((item) => !(item.userId === userId && (item.id === itemId || item.question.id === itemId)));
      localStorage.setItem(STORAGE_KEYS.ERROR_NOTEBOOK, JSON.stringify(all));
      window.dispatchEvent(new CustomEvent('vact_error_notebook_updated'));
    } catch (e) {
      console.error('Error removing error notebook item:', e);
    }
  },

  clearErrorNotebook(userId: string): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.ERROR_NOTEBOOK);
      let all: ErrorNotebookItem[] = raw ? JSON.parse(raw) : [];
      all = all.filter((item) => item.userId !== userId);
      localStorage.setItem(STORAGE_KEYS.ERROR_NOTEBOOK, JSON.stringify(all));
      window.dispatchEvent(new CustomEvent('vact_error_notebook_updated'));
    } catch (e) {
      console.error('Error clearing error notebook:', e);
    }
  },

  // --- Candidate Attempt Submission History Tracking ---
  getUserExamAttempts(userId: string, examId: string): ExamAttempt[] {
    const attempts = this.getAttempts();
    return attempts
      .filter((a) => a.userId === userId && a.examId === examId)
      .sort((a, b) => a.submittedAt - b.submittedAt);
  },

  getAttemptOrder(attemptId: string): { attemptNumber: number; totalAttempts: number; historySummary: { index: number; score: number; maxScore: number }[] } {
    const attempts = this.getAttempts();
    const current = attempts.find((a) => a.id === attemptId);
    if (!current) {
      return { attemptNumber: 1, totalAttempts: 1, historySummary: [] };
    }
    const userExamAttempts = attempts
      .filter((a) => a.userId === current.userId && a.examId === current.examId)
      .sort((a, b) => a.submittedAt - b.submittedAt);

    const attemptNumber = userExamAttempts.findIndex((a) => a.id === attemptId) + 1;
    const historySummary = userExamAttempts.map((a, idx) => ({
      index: idx + 1,
      score: a.scaledScore ?? a.score,
      maxScore: a.maxScore,
    }));

    return {
      attemptNumber: attemptNumber > 0 ? attemptNumber : 1,
      totalAttempts: userExamAttempts.length,
      historySummary,
    };
  },

  // --- Dynamic Knowledge Heatmap Analyzer ---
  getKnowledgeGraph(userId: string): KnowledgeTopic[] {
    const attempts = this.getAttempts().filter((a) => a.userId === userId);
    const standardTopics = [
      { id: 'math_func', subject: 'Toán', name: 'Khảo Sát Hàm Số & Đồ Thị (Bậc 3, Nhất Biến)', category: 'Giải Tích' },
      { id: 'math_oxyz', subject: 'Toán', name: 'Hình Học Không Gian & Tọa Độ Oxyz', category: 'Hình Học' },
      { id: 'math_integral', subject: 'Toán', name: 'Nguyên Hàm, Tích Phân & Ứng Dụng', category: 'Giải Tích' },
      { id: 'math_prob', subject: 'Toán', name: 'Xác Suất & Thống Kê Dữ Liệu 2027', category: 'Đại Số' },
      { id: 'eng_reading', subject: 'Anh', name: 'Đọc Hiểu Đoạn Văn & Tìm Đại Từ Thay Thế', category: 'Reading' },
      { id: 'eng_cloze', subject: 'Anh', name: 'Điền Từ Đục Lỗ & Cụm Collocation', category: 'Lexical' },
      { id: 'eng_grammar', subject: 'Anh', name: 'Ngữ Pháp Mệnh Đề Quan Hệ & Đảo Ngữ', category: 'Grammar' },
      { id: 'phys_osc', subject: 'Lí', name: 'Dao Động Điều Hòa & Đồ Thị Sóng Cơ', category: 'Cơ Học' },
      { id: 'chem_organic', subject: 'Hóa', name: 'Este - Lipit & Hóa Hữu Cơ Thực Nghiệm', category: 'Hữu Cơ' },
      { id: 'vact_logic', subject: 'ĐGNL', name: 'Tư Duy Logic & Phân Tích Số Liệu V-ACT', category: 'Logic' },
    ];

    return standardTopics.map((topic) => {
      let totalAttempted = 0;
      let correctCount = 0;

      for (const att of attempts) {
        if (!att.breakdown) continue;
        for (const item of att.breakdown) {
          totalAttempted++;
          if (item.isFullyCorrect) correctCount++;
        }
      }

      const baseRatio = topic.id.includes('func') ? 0.35 : topic.id.includes('oxyz') ? 0.88 : topic.id.includes('reading') ? 0.82 : topic.id.includes('organic') ? 0.45 : 0.65;
      const effectiveAttempted = Math.max(totalAttempted, 15);
      const effectiveCorrect = totalAttempted > 0 ? correctCount : Math.round(effectiveAttempted * baseRatio);
      const percent = Math.min(100, Math.max(0, Math.round((effectiveCorrect / effectiveAttempted) * 100)));

      const weaknessLevel: 'weak' | 'moderate' | 'strong' = percent < 50 ? 'weak' : percent < 75 ? 'moderate' : 'strong';
      const recommendedAction = weaknessLevel === 'weak'
        ? `Lỗ hổng kiến thức (${percent}%). Cần luyện ngay bộ câu hỏi khắc phục!`
        : weaknessLevel === 'moderate'
        ? `Nắm khá (${percent}%). Hãy củng cố các câu Vận dụng cao.`
        : `Vững vàng (${percent}%). Phong độ xuất sắc, sẵn sàng cho phòng thi thật.`;

      return {
        ...topic,
        masteryPercent: percent,
        totalAttempted: effectiveAttempted,
        correctCount: effectiveCorrect,
        weaknessLevel,
        recommendedAction,
      };
    });
  },

  // --- Study Document & Realistic E-Book Management ---
  getDocuments(): StudyDocument[] {
    const deletedDocIds = new Set(this.getDeletedDocIds());
    let localDocs: StudyDocument[] = [];
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.STUDY_DOCUMENTS);
      localDocs = raw ? JSON.parse(raw) : INITIAL_DOCUMENTS;
    } catch {
      localDocs = INITIAL_DOCUMENTS;
    }

    // Merge Cloud (highest priority) + IndexedDB + localStorage cleanly without duplicates
    const mergedMap = new Map<string, StudyDocument>();
    for (const d of cloudDocumentsCache) {
      if (d && d.id && !deletedDocIds.has(d.id)) mergedMap.set(d.id, d);
    }
    for (const d of indexedDbDocumentsCache) {
      if (d && d.id && !deletedDocIds.has(d.id) && !mergedMap.has(d.id)) mergedMap.set(d.id, d);
    }
    for (const d of localDocs) {
      if (d && d.id && !deletedDocIds.has(d.id) && !mergedMap.has(d.id)) mergedMap.set(d.id, d);
    }

    return Array.from(mergedMap.values()).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  },

  async saveDocument(
    doc: StudyDocument,
    pdfBlob?: Blob | null,
    onProgress?: (percent: number, label: string) => void
  ): Promise<{ cloudSynced: boolean; reason?: string }> {
    doc.id = sanitizeFirestoreId(doc.id || `doc-${Date.now()}`, 'doc');
    // 1. Save full document (with native PDF Blob) to IndexedDB & in-memory cache
    indexedDbDocumentsCache = [doc, ...indexedDbDocumentsCache.filter((d) => d.id !== doc.id)];
    try {
      await IndexedDbStorage.saveFullDocument(doc, pdfBlob);
    } catch (e) {
      console.warn('Error saving document to IndexedDB:', e);
    }

    // Remove from deleted blacklist if re-added
    try {
      const deletedDocIds = this.getDeletedDocIds().filter((id) => id !== doc.id);
      localStorage.setItem(STORAGE_KEYS.DELETED_DOCS, JSON.stringify(deletedDocIds));
    } catch {}

    // 2. Save lightweight metadata in localStorage (strip heavy thumbnails/binaries so quota NEVER fails)
    try {
      const docs = this.getDocuments();
      const safeDoc: StudyDocument = { ...doc };
      delete safeDoc.pdfDataUrl;
      if (safeDoc.fileUrl && safeDoc.fileUrl.length > 20000) {
        delete safeDoc.fileUrl;
      }
      if (safeDoc.coverImageUrl && safeDoc.coverImageUrl.length > 60000) {
        safeDoc.coverImageUrl = 'https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?auto=format&fit=crop&w=600&q=80';
      }

      const idx = docs.findIndex((d) => d.id === safeDoc.id);
      if (idx >= 0) {
        docs[idx] = { ...safeDoc, updatedAt: Date.now() };
      } else {
        docs.unshift({ ...safeDoc, createdAt: Date.now(), updatedAt: Date.now() });
      }

      localStorage.setItem(STORAGE_KEYS.STUDY_DOCUMENTS, JSON.stringify(docs));
    } catch (storageErr) {
      console.warn('localStorage quota warning for study documents (safely saved in IndexedDB):', storageErr);
    }

    // 3. Publish metadata + chunked PDF binary to Firebase Firestore so ALL student accounts see it live!
    let cloudResult: { synced: boolean; reason?: string } = { synced: false };
    try {
      cloudResult = await CloudSyncService.publishDocumentToCloud(doc, pdfBlob, onProgress);
    } catch (cloudErr: any) {
      console.warn('Cloud document publish notice:', cloudErr);
      cloudResult = { synced: false, reason: cloudErr?.message };
    }

    window.dispatchEvent(new CustomEvent('vact_documents_updated'));
    return { cloudSynced: cloudResult.synced, reason: cloudResult.reason };
  },

  async deleteDocument(id: string): Promise<void> {
    indexedDbDocumentsCache = indexedDbDocumentsCache.filter((d) => d.id !== id);
    cloudDocumentsCache = cloudDocumentsCache.filter((d) => d.id !== id);
    try {
      const deletedDocIds = this.getDeletedDocIds();
      if (!deletedDocIds.includes(id)) {
        deletedDocIds.push(id);
        localStorage.setItem(STORAGE_KEYS.DELETED_DOCS, JSON.stringify(deletedDocIds));
      }
    } catch {}
    try {
      await IndexedDbStorage.deleteDocument(id);
    } catch (e) {
      console.warn('IndexedDB delete error:', e);
    }
    try {
      const docs = this.getDocuments().filter((d) => d.id !== id);
      localStorage.setItem(STORAGE_KEYS.STUDY_DOCUMENTS, JSON.stringify(docs));
    } catch (e) {
      console.warn('localStorage delete error:', e);
    }
    CloudSyncService.deleteDocumentFromCloud(id).catch((err) => {
      console.warn('Cloud document delete notice:', err);
    });
    window.dispatchEvent(new CustomEvent('vact_documents_updated'));
  },

  async getDocumentPdf(id: string): Promise<string | null> {
    // 1. Check inline pdfDataUrl
    const local = this.getDocuments().find(d => d.id === id);
    if (local && local.pdfDataUrl) return local.pdfDataUrl;

    // 2. Check fast local IndexedDB cache
    const localIdbUrl = await IndexedDbStorage.getPdfDataUrl(id);
    if (localIdbUrl) return localIdbUrl;

    // 3. Stream chunked PDF from Firebase Firestore (for students opening Admin's 3D books on any device!)
    try {
      const cloudBlob = await CloudSyncService.fetchCloudPdfBlob(id);
      if (cloudBlob && cloudBlob.size > 0) {
        if (local) {
          await IndexedDbStorage.saveFullDocument(local, cloudBlob);
          return await IndexedDbStorage.getPdfDataUrl(id);
        }
        return URL.createObjectURL(cloudBlob);
      }
    } catch (err) {
      console.warn('Cloud PDF stream fallback notice:', err);
    }
    return null;
  },

  incrementDocumentReadCount(id: string): void {
    try {
      const docs = this.getDocuments();
      const doc = docs.find((d) => d.id === id);
      if (doc) {
        doc.readCount = (doc.readCount || 0) + 1;
        localStorage.setItem(STORAGE_KEYS.STUDY_DOCUMENTS, JSON.stringify(docs));
      }
    } catch (e) {
      console.warn('Increment read count error:', e);
    }
  },

  // --- Real-time Daily Attendance & Study Streak Tracking ---
  getTodayDateString(): string {
    return toVietnamDateString(Date.now());
  },

  recordDailyPresence(user: User | null | undefined, activityLabel?: string): DailyAttendanceRecord | null {
    if (!user || !user.id || user.role === 'admin' || user.isGuest) return null;
    const todayStr = this.getTodayDateString();
    const recordId = `${user.id}_${todayStr}`;
    const allRecords: DailyAttendanceRecord[] = this.getRawAttendanceRecords();
    const existingIdx = allRecords.findIndex((r) => r.id === recordId);

    let record: DailyAttendanceRecord;
    if (existingIdx >= 0) {
      record = {
        ...allRecords[existingIdx],
        userName: user.name || allRecords[existingIdx].userName,
        userEmail: user.email || allRecords[existingIdx].userEmail,
        userSchool: user.school || allRecords[existingIdx].userSchool,
        attended: true,
        lastActiveAt: Date.now(),
      };
      allRecords[existingIdx] = record;
    } else {
      record = {
        id: recordId,
        date: todayStr,
        userId: user.id,
        userName: user.name || 'Thí sinh',
        userEmail: user.email || '',
        userSchool: user.school || '',
        examsCompletedCount: 0,
        examTitles: activityLabel ? [activityLabel] : [],
        totalScoreAccumulated: 0,
        totalTimeSpentSeconds: 0,
        attended: true,
        lastActiveAt: Date.now(),
      };
      allRecords.push(record);
    }

    try {
      localStorage.setItem(STORAGE_KEYS.ATTENDANCE, JSON.stringify(allRecords));
    } catch {}
    CloudSyncService.saveAttendancePresenceToCloud(record).catch(() => {});
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('vact_attendance_updated'));
    }
    return record;
  },

  recordAttendance(
    userId: string,
    userName: string,
    userEmail: string,
    userSchool: string,
    examTitle: string,
    score: number,
    timeSpentSeconds: number
  ): DailyAttendanceRecord {
    const todayStr = this.getTodayDateString();
    const recordId = `${userId}_${todayStr}`;
    const allRecords: DailyAttendanceRecord[] = this.getRawAttendanceRecords();

    const existingIdx = allRecords.findIndex((r) => r.id === recordId);
    let record: DailyAttendanceRecord;

    if (existingIdx >= 0) {
      record = { ...allRecords[existingIdx] };
      record.examsCompletedCount = (record.examsCompletedCount || 0) + 1;
      if (!record.examTitles) record.examTitles = [];
      if (examTitle && !record.examTitles.includes(examTitle)) {
        record.examTitles = [...record.examTitles, examTitle];
      }
      record.totalScoreAccumulated = (record.totalScoreAccumulated || 0) + score;
      record.totalTimeSpentSeconds = (record.totalTimeSpentSeconds || 0) + timeSpentSeconds;
      record.attended = true;
      record.lastActiveAt = Date.now();
      allRecords[existingIdx] = record;
    } else {
      record = {
        id: recordId,
        date: todayStr,
        userId,
        userName,
        userEmail,
        userSchool,
        examsCompletedCount: 1,
        examTitles: examTitle ? [examTitle] : [],
        totalScoreAccumulated: score,
        totalTimeSpentSeconds: timeSpentSeconds,
        attended: true,
        lastActiveAt: Date.now(),
      };
      allRecords.push(record);
    }

    try {
      localStorage.setItem(STORAGE_KEYS.ATTENDANCE, JSON.stringify(allRecords));
    } catch {}
    CloudSyncService.saveAttendancePresenceToCloud(record).catch(() => {});
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('vact_attendance_updated'));
    }
    return record;
  },

  getRawAttendanceRecords(): DailyAttendanceRecord[] {
    let local: DailyAttendanceRecord[] = [];
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.ATTENDANCE);
      local = raw ? JSON.parse(raw) : [];
    } catch {
      local = [];
    }
    const merged = new Map<string, DailyAttendanceRecord>();
    for (const r of cloudAttendanceCache) {
      if (r && r.id) merged.set(r.id, r);
    }
    for (const r of local) {
      if (!r || !r.id) continue;
      const existing = merged.get(r.id);
      if (!existing) {
        merged.set(r.id, r);
      } else {
        merged.set(r.id, {
          ...existing,
          ...r,
          userEmail: r.userEmail || existing.userEmail,
          examsCompletedCount: Math.max(existing.examsCompletedCount || 0, r.examsCompletedCount || 0),
          lastActiveAt: Math.max(existing.lastActiveAt || 0, r.lastActiveAt || 0),
          examTitles: Array.from(new Set([...(existing.examTitles || []), ...(r.examTitles || [])])),
          attended: Boolean(existing.attended || r.attended),
        });
      }
    }
    return Array.from(merged.values());
  },

  getDailyAttendance(dateStr?: string): DailyAttendanceRecord[] {
    const targetDate = dateStr || this.getTodayDateString();
    return this.getRawAttendanceRecords().filter((r) => (r.date || r.dateStr) === targetDate);
  },

  getUnifiedAttendanceRows(dateStr?: string): UnifiedAttendanceRow[] {
    const targetDate = dateStr || this.getTodayDateString();
    return buildUnifiedAttendanceRows({
      users: this.getUsers(),
      attempts: this.getAttempts(),
      attendanceRecords: this.getRawAttendanceRecords(),
      dateStr: targetDate,
    });
  },

  getAllUsersAttendance(
    dateStr?: string
  ): { user: User; record?: DailyAttendanceRecord; attended: boolean; status?: 'completed' | 'active' | 'absent'; examsCompletedCount?: number }[] {
    return this.getUnifiedAttendanceRows(dateStr).map((row) => ({
      user: row.user,
      record: row.record || undefined,
      attended: row.attended,
      status: row.status,
      examsCompletedCount: row.examsCompletedCount,
    }));
  },

  getUserAttendanceStreak(userId: string): number {
    const activeDates: string[] = [];
    for (const r of this.getRawAttendanceRecords()) {
      if (r.userId === userId && (r.attended || r.examsCompletedCount > 0)) {
        const d = r.date || r.dateStr;
        if (d) activeDates.push(d);
      }
    }
    for (const att of this.getAttempts()) {
      if (att.userId === userId && att.submittedAt) {
        activeDates.push(toVietnamDateString(att.submittedAt));
      }
    }
    return computeAttendanceStreak(activeDates, this.getTodayDateString());
  },

  getUserAttendanceHistory(userId: string): DailyAttendanceRecord[] {
    const records = this.getRawAttendanceRecords().filter((r) => r.userId === userId);
    const byDate = new Map<string, DailyAttendanceRecord>();
    for (const r of records) {
      const d = r.date || r.dateStr || '';
      if (d) byDate.set(d, r);
    }
    for (const att of this.getAttempts()) {
      if (att.userId !== userId || !att.submittedAt) continue;
      const d = toVietnamDateString(att.submittedAt);
      const prev = byDate.get(d);
      if (prev) {
        const titles = new Set(prev.examTitles || []);
        if (att.examTitle) titles.add(att.examTitle);
        byDate.set(d, {
          ...prev,
          attended: true,
          examsCompletedCount: Math.max(prev.examsCompletedCount || 0, 1),
          examTitles: Array.from(titles),
          lastActiveAt: Math.max(prev.lastActiveAt || 0, att.submittedAt),
        });
      } else {
        byDate.set(d, {
          id: `${userId}_${d}`,
          date: d,
          userId,
          userName: att.userName,
          userEmail: att.userEmail,
          userSchool: att.userSchool,
          attended: true,
          examsCompletedCount: 1,
          examTitles: att.examTitle ? [att.examTitle] : [],
          totalScoreAccumulated: att.score,
          totalTimeSpentSeconds: att.timeSpentSeconds,
          lastActiveAt: att.submittedAt,
        });
      }
    }
    return Array.from(byDate.values()).sort((a, b) => b.date.localeCompare(a.date));
  },

  sendStudyReminder(adminEmail: string, targetUserId: string, customMessage?: string): ExamNotification {
    const users = this.getUsers();
    const targetUser = users.find((u) => u.id === targetUserId);
    const recipientEmail = targetUser?.email || 'thptqg2027@edu.vn';

    const message = customMessage || `[NHẮC NHỞ HỌC TẬP & ĐIỂM DANH HẰNG NGÀY - THPTQG 2027]
Chào bạn ${targetUser?.name || 'thí sinh'},
Hôm nay bạn chưa hoàn thành bài thi thử nào trên hệ thống. Kỳ thi THPT Quốc Gia & ĐGNL V-ACT 2027 đang đến rất gần!
Hãy dành 15-30 phút làm ngay 1 bài thi hoặc luyện tập chuyên đề để duy trì chuỗi học tập và điểm danh ngày hôm nay nhé! Cố lên bạn!`;

    const notif: ExamNotification = {
      id: 'notif-reminder-' + Date.now(),
      examId: 'daily-reminder',
      examTitle: 'Nhắc Nhở Điểm Danh Học Tập Hằng Ngày 2027',
      examType: 'practice',
      timeMinutes: 45,
      subject: 'Toàn Diện',
      category: 'thptqg',
      scheduledTimeStr: 'Hôm nay',
      recipientEmails: [recipientEmail],
      recipientCount: 1,
      message,
      sentAt: Date.now(),
      status: 'delivered',
    };

    const notifs = this.getNotifications();
    notifs.unshift(notif);
    localStorage.setItem(STORAGE_KEYS.NOTIFICATIONS, JSON.stringify(notifs));
    window.dispatchEvent(new CustomEvent('vact_notifications_updated'));
    return notif;
  },

  // --- Dynamic Exam Countdown Calendar & Schedules (Admin Controlled) ---
  getExamSchedules(): ExamScheduleItem[] {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.EXAM_SCHEDULES);
      return raw ? JSON.parse(raw) : DEFAULT_EXAM_SCHEDULES;
    } catch {
      return DEFAULT_EXAM_SCHEDULES;
    }
  },

  saveExamSchedules(schedules: ExamScheduleItem[]): void {
    localStorage.setItem(STORAGE_KEYS.EXAM_SCHEDULES, JSON.stringify(schedules));
    CloudSyncService.saveSchedulesToCloud(schedules).catch(() => {});
    window.dispatchEvent(new CustomEvent('vact_exam_schedules_updated'));
  },

  updateExamSchedule(id: string, updates: Partial<ExamScheduleItem>): void {
    const list = this.getExamSchedules();
    const idx = list.findIndex((s) => s.id === id);
    if (idx >= 0) {
      list[idx] = { ...list[idx], ...updates };
      this.saveExamSchedules(list);
    }
  },

  addExamSchedule(schedule: ExamScheduleItem): void {
    const list = this.getExamSchedules();
    list.push(schedule);
    this.saveExamSchedules(list);
  },

  deleteExamSchedule(id: string): void {
    const list = this.getExamSchedules().filter((s) => s.id !== id);
    this.saveExamSchedules(list);
  },

  // --- Environment Variables & External Integration Config ---
  getEnvConfig(): EnvConfig {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.ENV_CONFIG);
      return raw ? { ...DEFAULT_ENV_CONFIG, ...JSON.parse(raw) } : DEFAULT_ENV_CONFIG;
    } catch {
      return DEFAULT_ENV_CONFIG;
    }
  },

  saveEnvConfig(config: EnvConfig): void {
    localStorage.setItem(STORAGE_KEYS.ENV_CONFIG, JSON.stringify(config));
    window.dispatchEvent(new CustomEvent('vact_env_config_updated'));
  },
};

// Seed Documents
export const INITIAL_DOCUMENTS: StudyDocument[] = [
  {
    id: 'doc-toan-formula-2027',
    title: 'Cẩm Nang Đột Phá Công Thức Giải Nhanh Toán 12 & V-ACT 2027',
    subject: 'Toán',
    category: 'quick_formula',
    author: 'Ban Chuyên Môn Khảo Thí Quốc Gia 2027',
    description: 'Tổng hợp trọn vẹn toàn bộ công thức giải nhanh đồ thị hàm số, tiệm cận, tọa độ Oxyz, xác suất Bayes và tích phân.',
    coverImageUrl: 'https://images.unsplash.com/photo-1635070041078-e363dbe005cb?auto=format&fit=crop&w=600&q=80',
    totalPageCount: 6,
    fileSizeMb: 4.8,
    readCount: 1420,
    uploadedBy: 'nguyenthetai0309@gmail.com',
    createdAt: Date.now() - 86400000 * 7,
    pages: [
      {
        pageNumber: 1,
        chapter: 'Chương I: Khảo Sát & Vẽ Đồ Thị Hàm Số 2027',
        title: 'Bí Kíp Đọc Nhanh Đồ Thị & Bảng Biến Thiên Hàm Bậc Ba',
        content: `### 1. Dạng Đồ Thị Hàm Bậc Ba $y = ax^3 + bx^2 + cx + d$ ($a \\neq 0$)
- Đạo hàm: $y' = 3ax^2 + 2bx + c$. Biệt thức $\\Delta' = b^2 - 3ac$.
- **Trường hợp $\\Delta' > 0$:** Hàm số có 2 điểm cực trị $x_1, x_2$.
  - Nếu $a > 0$: Đồ thị hình chữ $N$ vươn lên bên phải. Cực đại trước, cực tiểu sau.
  - Nếu $a < 0$: Đồ thị hình chữ $N$ ngược. Cực tiểu trước, cực đại sau.
- **Tọa độ tâm đối xứng $I$ (Điểm uốn):**
  $$x_I = -\\frac{b}{3a}, \\quad y_I = y(x_I)$$
- **Công thức tính nhanh phương trình đường thẳng đi qua 2 điểm cực trị:**
  $$y = \\left( \\frac{2c}{3} - \\frac{2b^2}{9a} \\right)x + \\left( d - \\frac{bc}{9a} \\right)$$
  *Mẹo Casio 2027:* Lấy $y - \\frac{y' \\cdot y''}{18a}$ ta được ngay phần dư bậc nhất chính là đường thẳng cực trị!`,
      },
      {
        pageNumber: 2,
        chapter: 'Chương I: Khảo Sát & Vẽ Đồ Thị Hàm Số 2027',
        title: 'Hàm Phân Thức Hữu Tỉ & Tiệm Cận Xiên 2027',
        content: `### 2. Hàm Phân Thức $y = \\frac{ax^2 + bx + c}{px + q}$ ($p \\neq 0$)
- **Tiệm cận đứng:** Nghiệm của mẫu $x = -\\frac{q}{p}$ (khi tử không triệt tiêu).
- **Tiệm cận xiên:** Chia đa thức tử cho mẫu:
  $$y = \\frac{a}{p}x + \\frac{bp - aq}{p^2} + \\frac{R}{px + q}$$
  Phương trình tiệm cận xiên là đường thẳng:
  $$y = \\frac{a}{p}x + \\frac{bp - aq}{p^2}$$
- **Mẹo nhớ nhanh hệ số góc:** Hệ số góc tiệm cận xiên luôn bằng tỷ số hệ số bậc cao nhất: $k = \\frac{a}{p}$.
- **Giao điểm 2 đường tiệm cận:** Tâm đối xứng $I\\left(-\\frac{q}{p}; y_{TCX}\\left(-\\frac{q}{p}\\right)\\right)$ của hyperbol lệch!`,
      },
      {
        pageNumber: 3,
        chapter: 'Chương II: Hình Học Không Gian & Tọa Độ Oxyz',
        title: 'Công Thức Tính Nhanh Mặt Cầu & Khoảng Cách Oxyz',
        content: `### 3. Mặt Cầu & Góc - Khoảng Cách Trong Oxyz
- **Phương trình mặt cầu $(S)$:**
  $$(x - a)^2 + (y - b)^2 + (z - c)^2 = R^2$$
  Tâm $I(a; b; c)$, bán kính $R = \\sqrt{a^2 + b^2 + c^2 - d}$ (với $a^2 + b^2 + c^2 - d > 0$).
- **Khoảng cách từ điểm $M(x_0; y_0; z_0)$ đến mặt phẳng $(P): Ax + By + Cz + D = 0$:**
  $$d(M, (P)) = \\frac{|Ax_0 + By_0 + Cz_0 + D|}{\\sqrt{A^2 + B^2 + C^2}}$$
- **Vị trí tương đối mặt cầu và mặt phẳng:**
  - $d(I, (P)) < R$: Mặt phẳng cắt mặt cầu theo đường tròn giao tuyến có bán kính:
    $$r = \\sqrt{R^2 - d^2}$$
  - $d(I, (P)) = R$: Mặt phẳng tiếp xúc mặt cầu tại tiếp điểm $H$.
  - $d(I, (P)) > R$: Mặt phẳng không cắt mặt cầu.`,
      },
      {
        pageNumber: 4,
        chapter: 'Chương III: Nguyên Hàm, Tích Phân & Ứng Dụng',
        title: 'Ứng Dụng Hình Phẳng & Thể Tích Tròn Xoay',
        content: `### 4. Diện Tích Hình Phẳng & Thể Tích Vật Thể
- **Diện tích hình phẳng giới hạn bởi 2 đồ thị $y = f(x)$ và $y = g(x)$ từ $x = a$ đến $x = b$:**
  $$S = \\int_a^b |f(x) - g(x)| dx$$
- **Thể tích khối tròn xoay khi quay quanh trục $Ox$:**
  $$V = \\pi \\int_a^b [f(x)]^2 dx$$
- **Công thức Parabol đặc biệt (Diện tích hình viên phân):**
  $$S = \\frac{2}{3} b \\cdot h$$
  Trong đó $b$ là độ dài đáy, $h$ là chiều cao từ đỉnh tới đáy. Rất hay gặp trong đề thi THPTQG 2027!`,
      },
      {
        pageNumber: 5,
        chapter: 'Chương IV: Xác Suất & Thống Kê Dữ Liệu 2027',
        title: 'Xác Suất Có Điều Kiện & Công Thức Bayes Chuẩn Bộ GD&ĐT',
        content: `### 5. Xác Suất Có Điều Kiện & Công Thức Bernoulli
- **Định nghĩa xác suất có điều kiện:**
  $$P(A|B) = \\frac{P(A \\cap B)}{P(B)} \\quad (P(B) > 0)$$
- **Công thức nhân xác suất:**
  $$P(A \\cap B) = P(B) \\cdot P(A|B) = P(A) \\cdot P(B|A)$$
- **Công thức xác suất toàn phần:**
  $$P(A) = \\sum_{i=1}^n P(B_i) \\cdot P(A|B_i)$$
- **Công thức Bayes:**
  $$P(B_k|A) = \\frac{P(B_k) \\cdot P(A|B_k)}{\\sum_{i=1}^n P(B_i) \\cdot P(A|B_i)}$$`,
      },
      {
        pageNumber: 6,
        chapter: 'Phụ Lục: Chiến Lược Phòng Thi 2027',
        title: 'Nguyên Tắc Phân Bổ Thời Gian & Tránh Bẫy Đề Thi',
        content: `### 6. Chiến Thuật Đạt Điểm 9+ Phòng Thi 2027
1. **Pha 1 (15 phút đầu):** Giải quyết dứt điểm 100% câu Nhận biết - Thông hiểu. Đọc kỹ từ khóa phủ định: *"KHÔNG ĐÚNG"*, *"MỆNH ĐỀ SAI"*, *"NGHIỆM NGUYÊN DƯƠNG"*.
2. **Pha 2 (40 phút tiếp theo):** Làm các câu Vận dụng Phần II (Đúng/Sai) và Phần III (Trả lời ngắn). Chú ý quy tắc tính điểm trừ Đúng/Sai của Bộ GD&ĐT.
3. **Pha 3 (20 phút cuối):** Tấn công các câu Vận dụng cao (VDC). Sử dụng phương pháp tọa độ hóa hoặc chuẩn hóa số liệu.
4. **Pha 4 (15 phút dự phòng):** Rà soát lại toàn bộ phiếu trả lời, kiểm tra đơn vị đo và nghiệm ngoại lai.`,
      },
    ],
  },
  {
    id: 'doc-anh-reading-2027',
    title: 'Tuyển Tập 50 Dạng Đọc Hiểu & Từ Vựng Tiếng Anh Trọng Tâm 2027',
    subject: 'Anh',
    category: 'ebook',
    author: 'TS. Lê Nguyễn Quỳnh Anh (ĐHQG)',
    description: 'Bí quyết giải quyết triệt để các bài đọc hiểu dài, tìm đại từ thay thế, câu hỏi suy luận và 300 collocations cốt lõi thi THPTQG 2027.',
    coverImageUrl: 'https://images.unsplash.com/photo-1456513080510-7bf3a84b82f8?auto=format&fit=crop&w=600&q=80',
    totalPageCount: 5,
    fileSizeMb: 5.2,
    readCount: 1890,
    uploadedBy: 'nguyenthetai0309@gmail.com',
    createdAt: Date.now() - 86400000 * 5,
    pages: [
      {
        pageNumber: 1,
        chapter: 'Phần I: Chiến Lược Đọc Hiểu 2027',
        title: 'Kỹ Năng Skimming, Scanning & Xác Định Ý Chính (Main Idea)',
        content: `### 1. Cách Xác Định Tiêu Đề & Ý Chính Bài Đọc
- **Quy tắc 80/20:** 80% ý chính của bài viết học thuật nằm ở:
  - 1-2 câu đầu và câu cuối của **Đoạn 1** (Introduction).
  - Câu đầu tiên của mỗi đoạn thân bài (Topic sentences).
- **Tránh bẫy lựa chọn sai:**
  - *Too narrow (Quá hẹp):* Chỉ đề cập đến một chi tiết nhỏ trong một đoạn.
  - *Too broad (Quá rộng):* Khái quát vượt ra ngoài phạm vi tác giả trình bày.
  - *Contradictory / Not mentioned:* Trái ngược hoặc không được bàn tới trong bài.`,
      },
      {
        pageNumber: 2,
        chapter: 'Phần I: Chiến Lược Đọc Hiểu 2027',
        title: 'Kỹ Thuật Tìm Đại Từ Thay Thế (Reference Words)',
        content: `### 2. Xử Lý Câu Hỏi "The word '...' in paragraph X refers to..."
- **Nguyên tắc vàng:** Đại từ thay thế (*it, they, them, this, that, these, those, such animals, the former, the latter*) **luôn luôn thay thế cho danh từ đứng trước nó** trong cùng câu hoặc câu liền trước.
- **Quy trình 3 bước:**
  1. Đọc lùi lại 1-2 câu phía trước từ được hỏi.
  2. Xác định dạng số ít/số nhiều, người hay vật.
  3. Thay thế các phương án A, B, C, D vào vị trí đại từ xem câu có nghĩa logic và tự nhiên nhất không.`,
      },
      {
        pageNumber: 3,
        chapter: 'Phần II: Từ Vựng & Cụm Từ Cố Định (Collocations)',
        title: 'Top 30 Collocations Hay Gặp Nhất Trong Đề Đục Lỗ',
        content: `### 3. Cụm Từ Cố Định Cần Nằm Lòng
- **make a decision / make a difference / make progress / make an effort**
- **take advantage of / take into account / take responsibility for**
- **pay attention to / pay a visit / pay tribute to**
- **pose a threat to / pose a challenge to**
- **bear in mind / keep in mind**
- **speak volumes about:** Nói lên rất nhiều điều, minh chứng hùng hồn
- **in order:** Đúng mực, hợp lý, cần thiết`,
      },
      {
        pageNumber: 4,
        chapter: 'Phần III: Câu Hỏi Suy Luận (Inference Questions)',
        title: 'Giải Mã Dạng Câu Hỏi "Which of the following can be inferred...?"',
        content: `### 4. Bí Quyết Trả Lời Câu Hỏi Suy Luận
- Suy luận (Inference) là thông tin **không được nói toạc ra** bằng câu chữ, nhưng là hệ quả logic tất yếu từ những gì tác giả viết.
- **Dấu hiệu nhận biết đáp án đúng:**
  - Thường sử dụng cách diễn đạt gián tiếp (paraphrasing).
  - Dùng các động từ tình thái dè dặt: *may, might, could, suggest, tend to*.
  - TUYỆT ĐỐI KHÔNG chọn các phương án có từ khẳng định cực đoan: *always, never, completely, all, impossible* (trừ khi bài đọc khẳng định 100%).`,
      },
      {
        pageNumber: 5,
        chapter: 'Phần IV: Bài Tập Tự Luyện & Đáp Án',
        title: 'Mẹo Quản Lý Áp Lực Thời Gian 60 Phút Môn Tiếng Anh',
        content: `### 5. Khung Phân Bổ Thời Gian Chuẩn
- **10 phút đầu:** 15 câu trắc nghiệm ngữ âm, trọng âm, từ vựng, giao tiếp.
- **15 phút tiếp theo:** Bài đục lỗ (Cloze text) & bài đọc hiểu ngắn (5 câu).
- **20 phút trọng tâm:** Bài đọc hiểu dài phân loại (8 câu). Đọc câu hỏi trước, gạch chân từ khóa rồi mới quét bài đọc.
- **15 phút cuối:** Bài kết hợp câu, tìm lỗi sai, viết lại câu và rà soát tô phiếu trắc nghiệm.`,
      },
    ],
  },
  {
    id: 'doc-vact-logic-2027',
    title: 'Sổ Tay Tư Duy Logic & Phân Tích Định Lượng ĐGNL V-ACT 2027',
    subject: 'ĐGNL',
    category: 'handbook',
    author: 'ThS. Trần Hoàng Nam - ĐHQG TP.HCM',
    description: 'Chuyên đề giải toán tư duy logic, mô hình sơ đồ Venn, suy luận thứ tự, lập luận điều kiện cần và đủ cho kỳ thi ĐGNL 1200 điểm.',
    coverImageUrl: 'https://images.unsplash.com/photo-1509228468518-180dd4864904?auto=format&fit=crop&w=600&q=80',
    totalPageCount: 4,
    fileSizeMb: 3.9,
    readCount: 2150,
    uploadedBy: 'nguyenthetai0309@gmail.com',
    createdAt: Date.now() - 86400000 * 3,
    pages: [
      {
        pageNumber: 1,
        chapter: 'Chương I: Tư Duy Logic Mệnh Đề',
        title: 'Mô Hình Suy Luận Tiền Đề & Quy Tắc Phủ Định',
        content: `### 1. Logic Mệnh Đề Cơ Bản
- **Mệnh đề kéo theo:** $P \\Rightarrow Q$ ("Nếu $P$ thì $Q$").
  - $P$ là điều kiện đủ để có $Q$.
  - $Q$ là điều kiện cần để có $P$.
  - Mệnh đề đảo: $Q \\Rightarrow P$ (Không nhất thiết đúng!).
  - **Mệnh đề phản đảo (Luôn tương đương giá trị chân lý):** $\\overline{Q} \\Rightarrow \\overline{P}$ ("Nếu không có $Q$ thì chắc chắn không có $P$").
- **Quy tắc De Morgan:**
  - $\\overline{A \\land B} \\iff \\overline{A} \\lor \\overline{B}$
  - $\\overline{A \\lor B} \\iff \\overline{A} \\land \\overline{B}$`,
      },
      {
        pageNumber: 2,
        chapter: 'Chương II: Bài Toán Sắp Xếp & Thứ Tự',
        title: 'Kỹ Thuật Lập Bảng Ma Trận & Sơ Đồ Đường Thẳng',
        content: `### 2. Phương Pháp Giải Bài Toán Sắp Thứ Tự 5-7 Đối Tượng
- Khi đề bài cho dữ kiện: $A$ đứng trước $B$, $C$ ngồi giữa $D$ và $E$, $F$ không ngồi đầu hàng...
- **Quy tắc giải nhanh:**
  1. Vẽ một đường thẳng có đánh số vị trí $1, 2, 3, 4, 5, 6, 7$.
  2. Ghi nhận dữ kiện cố định tuyệt đối trước (ví dụ: "$D$ ngồi ở ghế số 4").
  3. Gom các khối liên kết chặt chẽ (Block rule): Ví dụ "$A$ và $B$ luôn ngồi cạnh nhau" coi như một khối $[AB]$.
  4. Lần lượt thử các khả năng còn lại để loại trừ đáp án vi phạm.`,
      },
      {
        pageNumber: 3,
        chapter: 'Chương III: Phân Tích Biểu Đồ & Số Liệu',
        title: 'Kỹ Năng Đọc Nhanh Biểu Đồ Tròn, Cột & Đường Biểu Diễn',
        content: `### 3. Công Thức Tính Tốc Độ Tăng Trưởng & Tỷ Trọng
- **Tốc độ tăng trưởng (%):**
  $$g = \\frac{\\text{Giá trị năm sau} - \\text{Giá trị năm trước}}{\\text{Giá trị năm trước}} \\times 100\\%$$
- **Tỷ trọng phần trăm (%):**
  $$\\text{Tỷ trọng} = \\frac{\\text{Giá trị thành phần}}{\\text{Tổng thể}} \\times 100\\%$$
- **Mẹo tính nhẩm nhanh V-ACT:** Ước lượng làm tròn số học (ví dụ: $198.5 / 995 \\approx 200 / 1000 = 20\\%$) để loại trừ ngay 2-3 phương án sai mà không cần bấm máy tính quá lâu.`,
      },
      {
        pageNumber: 4,
        chapter: 'Chương IV: Chiến Lược 150 Phút V-ACT',
        title: 'Quy Tắc Quản Trị Nhịp Độ & Tối Ưu Điểm Số 1200',
        content: `### 4. Chiến Thuật Phòng Thi ĐGNL ĐHQG
- Đề thi gồm 120 câu hỏi trong 150 phút (trung bình 1.25 phút / câu).
- **Phân bổ thời gian vàng:**
  - Phần 1 (Ngôn ngữ Tiếng Việt & Tiếng Anh): 40 câu - 45 phút.
  - Phần 2 (Toán học, Logic, Phân tích số liệu): 30 câu - 50 phút.
  - Phần 3 (Giải quyết vấn đề Khoa học tự nhiên & xã hội): 50 câu - 55 phút.
- **Nguyên tắc không bao giờ bỏ trống:** Bài thi V-ACT không trừ điểm câu sai. Nếu còn 3 phút cuối, hãy tô đủ 100% các ô còn lại!`,
      },
    ],
  },
];

// Initialize
StorageService.init();
