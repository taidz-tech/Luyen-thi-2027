import type { EssayQuestion, EssayUserAnswer, Question } from '../types';
import { normalizeSubjectKey } from './aiSelfImproveUtils';

export const ADMIN_SUBJECT_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'ĐGNL V-ACT ĐHQG', label: 'ĐGNL V-ACT ĐHQG (120 câu - 1200 điểm)' },
  { value: 'Toán Học', label: 'Toán Học (THPTQG 2027)' },
  { value: 'Ngữ Văn', label: 'Ngữ Văn (Đọc hiểu & Làm văn)' },
  { value: 'Tiếng Anh', label: 'Tiếng Anh (THPTQG 2027)' },
  { value: 'Vật Lý', label: 'Vật Lý (THPTQG 2027)' },
  { value: 'Hóa Học', label: 'Hóa Học (THPTQG 2027)' },
  { value: 'Sinh Học', label: 'Sinh Học (THPTQG 2027)' },
  { value: 'Lịch Sử', label: 'Lịch Sử (THPTQG 2027)' },
  { value: 'Địa Lý', label: 'Địa Lý (THPTQG 2027)' },
  { value: 'Tin Học', label: 'Tin Học (THPTQG 2027)' },
  { value: 'GDKT-PL', label: 'GDKT-PL (Giáo dục Kinh tế & Pháp luật)' },
  { value: 'Công Nghệ', label: 'Công Nghệ (THPTQG 2027)' },
];

export type EssayWorkspaceMode = 'stem_calculation' | 'ngu_van_lam_van' | 'non_stem_written';

export interface EssayWorkspaceProfile {
  mode: EssayWorkspaceMode;
  prefersTypedEditor: boolean;
  allowsPhotoUpload: boolean;
  badgeLabel: string;
  editorTitle: string;
  editorHint: string;
  gradingStandardLabel: string;
}

export function isStemCalculationSubject(subject?: string): boolean {
  const key = normalizeSubjectKey(subject);
  return key === 'toan' || key === 'ly' || key === 'hoa' || key === 'sinh';
}

export function isLiteratureSubject(subject?: string): boolean {
  return normalizeSubjectKey(subject) === 'van';
}

export function isReadingComprehensionPrompt(prompt?: string, section?: string): boolean {
  const combined = `${section || ''} ${prompt || ''}`.toLowerCase();
  return /đọc\s*hiểu|trả\s*lời\s*câu\s*hỏi\s*đọc|tiếng\s*việt\s*\(\s*trắc\s*nghiệm/i.test(combined);
}

export function getEssayWorkspaceProfile(
  subject?: string,
  question?: Pick<Question, 'type' | 'section' | 'prompt'> & Partial<Pick<EssayQuestion, 'sampleSolution' | 'rubric'>>
): EssayWorkspaceProfile {
  if (isStemCalculationSubject(subject)) {
    return {
      mode: 'stem_calculation',
      prefersTypedEditor: false,
      allowsPhotoUpload: true,
      badgeLabel: 'Tự luận tính toán / viết tay (STEM)',
      editorTitle: 'Chấm Điểm Tự Luận Qua Ảnh Viết Tay (Hoặc Nhập Lời Giải)',
      editorHint:
        'Với các môn tính toán & công thức phức tạp, bạn nên giải ra giấy rồi chụp ảnh rõ nét tải lên để AI đọc từng bước và chấm theo barem.',
      gradingStandardLabel: 'Chấm theo từng bước biến đổi, công thức & barem chuẩn',
    };
  }

  if (isLiteratureSubject(subject)) {
    const isReading = isReadingComprehensionPrompt(question?.prompt, question?.section);
    return {
      mode: 'ngu_van_lam_van',
      prefersTypedEditor: true,
      allowsPhotoUpload: true,
      badgeLabel: isReading ? 'Ngữ Văn • Đọc Hiểu (Chấm theo Parem)' : 'Ngữ Văn • Làm Văn (Nghị luận)',
      editorTitle: isReading
        ? 'Khung Trả Lời Đọc Hiểu Ngữ Văn (Đối Chiếu Đề Ở Trên)'
        : 'Khung Viết Bài Làm Văn Ngữ Văn (Nhìn Đề Ở Trên — Gõ Bài Ở Dưới)',
      editorHint: isReading
        ? 'Trình bày ngắn gọn, đúng trọng tâm các ý của câu hỏi Đọc hiểu. Có thể theo dõi trực tiếp đề bài phía trên để kiểm tra lỗi.'
        : 'Soạn thảo bài văn nghị luận trực tiếp bên dưới. Khung đề bài được giữ cố định phía trên giúp bạn đối chiếu luận điểm và phát hiện lỗi dễ dàng.',
      gradingStandardLabel: isReading
        ? 'Chấm theo parem cấu trúc đáp án Đọc hiểu chuẩn Bộ GD&ĐT'
        : 'Chấm theo đáp án/barem file gốc hoặc chuẩn SGK Ngữ Văn & Bộ GD&ĐT',
    };
  }

  return {
    mode: 'non_stem_written',
    prefersTypedEditor: true,
    allowsPhotoUpload: true,
    badgeLabel: `Tự luận ${subject || 'Khoa học xã hội / Ngôn ngữ'}`,
    editorTitle: `Khung Trả Lời Tự Luận Môn ${subject || 'Tổng Hợp'}`,
    editorHint:
      'Đề bài hiển thị ngay phía trên để bạn tiện quan sát, đối chiếu ý và tự rà lỗi trong lúc viết câu trả lời bên dưới.',
    gradingStandardLabel: 'Chấm theo đáp án gốc hoặc chuẩn SGK mới & barem Bộ GD&ĐT',
  };
}

export function isEssayAnswerProvided(ans: unknown): boolean {
  if (!ans || typeof ans !== 'object') return false;
  const essay = ans as EssayUserAnswer;
  return Boolean(
    (essay.typedText && essay.typedText.trim().length > 0) ||
      (essay.imageBase64 && essay.imageBase64.trim().length > 0)
  );
}

export function countEssayWordsAndChars(text: string): { words: number; chars: number } {
  const trimmed = (text || '').trim();
  if (!trimmed) return { words: 0, chars: 0 };
  const words = trimmed.split(/\s+/).filter(Boolean).length;
  return { words, chars: trimmed.length };
}

export function matchesSubjectFilter(itemSubject?: string, filterValue?: string): boolean {
  if (!filterValue || filterValue === 'all') return true;
  const a = normalizeSubjectKey(itemSubject);
  const b = normalizeSubjectKey(filterValue);
  if (a && b && a === b) return true;
  return (itemSubject || '').toLowerCase().includes(filterValue.toLowerCase());
}

export function formatHsgLabel(text: string): string {
  return (text || '')
    .replace(/Học\s*Sinh\s*Giỏi\s*Quốc\s*Gia/gi, 'Học Sinh Giỏi Tỉnh / Thành Phố')
    .replace(/HSG\s*Quốc\s*Gia/gi, 'HSG Tỉnh / Thành Phố')
    .replace(/HSGQG/gi, 'HSG Tỉnh/TP');
}
