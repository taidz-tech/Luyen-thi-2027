/**
 * Official MOET / Bộ Giáo Dục & Đào Tạo essay grading rubric engine.
 * - Ngữ Văn NLXH (Nghị luận xã hội): strictly follows the 5 core criteria provided by the educator.
 * - Ngữ Văn NLVH (Nghị luận văn học): adapts rubric dynamically by prompt genre & GDPT 2018 live MOET updates.
 * - Other subjects (Toán, Lý, Hóa, Sinh, Sử, Địa, GDKT-PL, Tin Học, Công Nghệ, Anh...): flexible, content-first grading.
 */

export type EssayTaskCategory =
  | 'lit_nlxh'
  | 'lit_nlvh'
  | 'lit_reading'
  | 'other_subject_flexible';

export type NlvhPromptGenre =
  | 'poem'
  | 'prose_character'
  | 'comparison'
  | 'literary_theory'
  | 'paragraph_200'
  | 'essay_600'
  | 'general_nlvh';

export interface RubricCriterionSpec {
  id: string;
  label: string;
  weightPercent: number;
  description: string;
}

/**
 * 5 Core Criteria for Ngữ Văn — Nghị luận xã hội (NLXH), matching Bộ GD&ĐT standards verbatim from educator spec.
 */
export const MOET_NLXH_CORE_CRITERIA: RubricCriterionSpec[] = [
  {
    id: 'issue_stance',
    label: 'Đúng vấn đề & lập trường rõ ràng',
    weightPercent: 15,
    description:
      'Xác định trúng hiện tượng đời sống, nêu được quan điểm cá nhân (đồng tình, phản đối, phân tích đa chiều) và giữ vững trọng tâm xuyên suốt.',
  },
  {
    id: 'structure_coherence',
    label: 'Cấu trúc & mạch lạc',
    weightPercent: 15,
    description:
      'Bố cục 3 phần rõ ràng (hoặc đúng dạng đoạn văn yêu cầu nếu đề giới hạn số chữ), chuyển ý tự nhiên, không lan man.',
  },
  {
    id: 'argument_reality',
    label: 'Lập luận & bám sát thực tế',
    weightPercent: 30,
    description:
      'Giải thích đúng bản chất, phân tích nguyên nhân – hệ quả – giải pháp sát đời sống; có phản biện/lật ngược vấn đề hợp lý.',
  },
  {
    id: 'evidence_verified',
    label: 'Dẫn chứng cập nhật, có kiểm chứng',
    weightPercent: 20,
    description:
      'Ưu tiên số liệu, sự kiện, tình huống xã hội gần đây và đáng tin cậy; hạn chế lấy dẫn chứng văn học thay cho đời sống hoặc dùng dẫn chứng sáo mòn.',
  },
  {
    id: 'language_creativity',
    label: 'Ngôn ngữ, chính tả & sáng tạo',
    weightPercent: 20,
    description:
      'Dùng từ chuẩn xác, câu văn tự nhiên, ít lỗi chính tả/ngữ pháp; có góc nhìn riêng, cách đặt vấn đề hoặc liên hệ thực tiễn tinh tế.',
  },
];

export const NLVH_GENRE_LABELS: Record<NlvhPromptGenre, string> = {
  poem: 'Phân tích / cảm nhận đoạn thơ – bài thơ',
  prose_character: 'Phân tích nhân vật / tình huống truyện',
  comparison: 'So sánh hai tác phẩm / đoạn trích văn học',
  literary_theory: 'Nghị luận về ý kiến / lí luận văn học',
  paragraph_200: 'Đoạn văn nghị luận văn học (~200 chữ)',
  essay_600: 'Bài văn nghị luận văn học (~600 chữ)',
  general_nlvh: 'Nghị luận văn học tổng quát (GDPT 2018)',
};

export function classifyEssayTaskType(params: {
  subject?: string;
  section?: string;
  prompt?: string;
}): EssayTaskCategory {
  const subject = String(params.subject || '');
  const combined = `${params.section || ''} ${params.prompt || ''}`.toLowerCase();

  const isLiterature = /\b(văn|ngữ văn)\b/i.test(subject);
  if (!isLiterature) {
    return 'other_subject_flexible';
  }

  // Reading comprehension short answers
  if (
    /đọc\s*hiểu/.test(combined) &&
    !/viết\s+(?:một\s+)?(?:đoạn|bài)\s*văn|nghị\s*luận\s*(?:xã\s*hội|văn\s*học)/.test(combined)
  ) {
    return 'lit_reading';
  }

  // Explicit NLXH indicators
  const nlxhRegex =
    /nghị\s*luận\s*xã\s*hội|\bnlxh\b|hiện\s*tượng\s*đời\s*sống|tư\s*tưởng\s*đạo\s*l[ýí]|vấn\s*đề\s*đời\s*sống|trách\s*nhiệm\s*của\s*tuổi\s*trẻ|sống\s*đẹp|lối\s*sống|xã\s*hội\s*hiện\s*đại|mạng\s*xã\s*hội|trí\s*tuệ\s*nhân\s*tạo/;

  // Explicit NLVH indicators
  const nlvhRegex =
    /nghị\s*luận\s*văn\s*học|\bnlvh\b|tác\s*phẩm|đoạn\s*thơ|khổ\s*thơ|bài\s*thơ|nhân\s*vật|đoạn\s*trích|tình\s*huống\s*truyện|nghệ\s*thuật|bút\s*pháp|hình\s*tượng|chủ\s*đề|tác\s*giả|thi\s*nhân|nhà\s*văn|văn\s*bản\s*văn\s*học|trữ\s*tình|phân\s*tích\s+.*(?:thơ|truyện|tác\s*phẩm|đoạn\s*trích|nhân\s*vật)|cảm\s*nhận\s+.*(?:thơ|truyện|đoạn)/;

  const isNlxh = nlxhRegex.test(combined);
  const isNlvh = nlvhRegex.test(combined);

  if (isNlxh && !isNlvh) return 'lit_nlxh';
  if (isNlvh) return 'lit_nlvh';
  // If Ngữ Văn Làm văn mentions 200 words about life/youth/concept without literary work -> NLXH
  if (/200\s*chữ|đoạn\s*văn/.test(combined) && !/đoạn\s*trích|tác\s*phẩm|thơ|nhân\s*vật/.test(combined)) {
    return 'lit_nlxh';
  }
  return 'lit_nlvh';
}

export function detectNlvhPromptGenre(prompt?: string, section?: string): NlvhPromptGenre {
  const text = `${section || ''} ${prompt || ''}`.toLowerCase();
  if (/so\s*sánh|điểm\s*giống\s*và\s*khác|đối\s*chiếu\s*hai/.test(text)) return 'comparison';
  if (/bàn\s*về\s*ý\s*kiến|nhận\s*định|l[íý]\s*luận\s*văn\s*học|có\s*ý\s*kiến\s*cho\s*rằng/.test(text)) {
    return 'literary_theory';
  }
  if (/200\s*chữ/.test(text)) return 'paragraph_200';
  if (/đoạn\s*thơ|khổ\s*thơ|bài\s*thơ|thơ\s*tự\s*do|lục\s*bát|song\s*thất|hình\s*ảnh\s*thơ|tứ\s*thơ/.test(text)) {
    return 'poem';
  }
  if (/nhân\s*vật|tình\s*huống\s*truyện|truyện\s*ngắn|tiểu\s*thuyết|người\s*kể\s*chuyện/.test(text)) {
    return 'prose_character';
  }
  if (/600\s*chữ/.test(text)) return 'essay_600';
  return 'general_nlvh';
}

export function computeScaledCriterionPoints(maxPoints: number, criteria: RubricCriterionSpec[]): Array<{
  id: string;
  label: string;
  maxPoints: number;
  description: string;
}> {
  const safeMax = Number.isFinite(maxPoints) && maxPoints > 0 ? maxPoints : 4.0;
  let remaining = safeMax;
  return criteria.map((c, idx) => {
    const raw = idx === criteria.length - 1 ? remaining : Number(((safeMax * c.weightPercent) / 100).toFixed(2));
    const points = Math.max(0, Number(raw.toFixed(2)));
    remaining = Number((remaining - points).toFixed(2));
    return {
      id: c.id,
      label: c.label,
      maxPoints: points,
      description: c.description,
    };
  });
}

export function getNlvhGenreCriteria(genre: NlvhPromptGenre): RubricCriterionSpec[] {
  const baseStructureNote =
    genre === 'paragraph_200'
      ? 'Đảm bảo đúng hình thức đoạn văn nghị luận văn học (dung lượng khoảng 200 chữ, không xuống dòng tùy tiện, liên kết mạch lạc).'
      : 'Đảm bảo bố cục bài văn nghị luận 3 phần rõ ràng: Mở bài – Thân bài – Kết bài (hoặc đúng dung lượng đề yêu cầu).';

  const coreAnalysisNote: Record<NlvhPromptGenre, string> = {
    poem: 'Cảm nhận tinh tế hình ảnh, từ ngữ, nhịp điệu, biện pháp tu từ, cấu tứ và mạch cảm xúc của đoạn thơ/bài thơ; đánh giá đặc sắc nghệ thuật.',
    prose_character: 'Phân tích toàn diện nhân vật/tình huống truyện qua diễn biến tâm lý, hành động, lời thoại, chi tiết đắt giá và nghệ thuật trần thuật.',
    comparison: 'Chỉ ra thuyết phục điểm tương đồng và khác biệt về nội dung/nghệ thuật giữa hai tác phẩm/đoạn trích; lý giải nguyên nhân từ phong cách tác giả và bối cảnh thời đại.',
    literary_theory: 'Giải thích đúng nhận định/vấn đề lí luận văn học, chứng minh sâu sắc qua tác phẩm phù hợp và mở rộng/nâng cao góc nhìn phản biện.',
    paragraph_200: 'Phân tích trúng khía cạnh nội dung/nghệ thuật được yêu cầu trong phạm vi cô đọng, dẫn chứng trích chính xác, không lan man.',
    essay_600: 'Triển khai hệ thống luận điểm chặt chẽ, sâu sắc, kết hợp hài hòa phân tích nội dung tư tưởng và hình thức nghệ thuật đặc trưng.',
    general_nlvh: 'Phân tích đúng trọng tâm tác phẩm/ngữ liệu, lí lẽ sắc bén, bằng chứng trích dẫn chính xác và bình giá sâu sắc.',
  };

  return [
    {
      id: 'nlvh_structure',
      label: 'Đảm bảo cấu trúc & dung lượng bài viết',
      weightPercent: 10,
      description: baseStructureNote,
    },
    {
      id: 'nlvh_focus',
      label: 'Xác định đúng vấn đề nghị luận văn học',
      weightPercent: 10,
      description: 'Nhận diện chính xác yêu cầu đề, phạm vi ngữ liệu và luận đề trung tâm.',
    },
    {
      id: 'nlvh_analysis',
      label: 'Triển khai luận điểm, lí lẽ & bằng chứng văn học',
      weightPercent: 55,
      description: coreAnalysisNote[genre],
    },
    {
      id: 'nlvh_language',
      label: 'Chính tả, ngữ pháp & diễn đạt',
      weightPercent: 10,
      description: 'Dùng từ chính xác, câu văn chuẩn ngữ pháp tiếng Việt, hạn chế lỗi chính tả và lặp từ.',
    },
    {
      id: 'nlvh_creativity',
      label: 'Sáng tạo & tư duy văn học riêng',
      weightPercent: 15,
      description: 'Cách diễn đạt mới mẻ, có suy nghĩ sâu sắc, liên hệ mở rộng hợp lí và giàu cảm xúc thẩm mỹ.',
    },
  ];
}

export function getEssayTaskBadgeLabel(category: EssayTaskCategory, genre?: NlvhPromptGenre): string {
  if (category === 'lit_nlxh') return 'Chuẩn Bộ GD&ĐT • NLXH (5 tiêu chí cốt lõi)';
  if (category === 'lit_nlvh') return `Chuẩn Bộ GD&ĐT • NLVH (${genre ? NLVH_GENRE_LABELS[genre] : 'GDPT 2018'})`;
  if (category === 'lit_reading') return 'Chuẩn Bộ GD&ĐT • Đọc hiểu Ngữ Văn';
  return 'Chấm linh hoạt • Đủ ý, hợp lí, đúng bản chất';
}

export function buildEssayRubricPromptInstruction(params: {
  category: EssayTaskCategory;
  nlvhGenre?: NlvhPromptGenre;
  maxPoints: number;
  subject?: string;
  hasSourceKey: boolean;
  liveMoetRubricNote?: string;
}): string {
  const { category, nlvhGenre = 'general_nlvh', maxPoints, subject, hasSourceKey, liveMoetRubricNote } = params;
  const liveNoteBlock = liveMoetRubricNote
    ? `\n\nCẬP NHẬT QUY CÁCH CHẤM ĐIỂM BỘ GD&ĐT MỚI NHẤT (THỜI GIAN THỰC):\n${liveMoetRubricNote}`
    : '';

  if (category === 'lit_nlxh') {
    const scaled = computeScaledCriterionPoints(maxPoints, MOET_NLXH_CORE_CRITERIA);
    const listText = scaled
      .map((c, i) => `${i + 1}. **${c.label}** (Tối đa ${c.maxPoints}đ): ${c.description}`)
      .join('\n');
    return `
BẮT BUỘC CHẤM PHẦN NGHỊ LUẬN XÃ HỘI (NLXH) MÔN NGỮ VĂN ĐÚNG 5 TIÊU CHÍ CỐT LÕI SAU CỦA BỘ GIÁO DỤC & ĐÀO TẠO:
${listText}
Tổng điểm tối đa: ${maxPoints} điểm. Trong mảng "stepScores", BẮT BUỘC trả về đúng 5 mục tương ứng 1-1 với 5 tiêu chí trên (tổng maxPoints = ${maxPoints}).
${hasSourceKey ? 'Ưu tiên tham chiếu thêm định hướng đáp án/gợi ý gốc từ file đề.' : 'Áp dụng sát hướng dẫn chấm chuẩn GDPT 2018.'}${liveNoteBlock}`;
  }

  if (category === 'lit_nlvh') {
    const scaled = computeScaledCriterionPoints(maxPoints, getNlvhGenreCriteria(nlvhGenre));
    const listText = scaled
      .map((c, i) => `${i + 1}. **${c.label}** (Tối đa ${c.maxPoints}đ): ${c.description}`)
      .join('\n');
    return `
BẮT BUỘC CHẤM PHẦN NGHỊ LUẬN VĂN HỌC (NLVH) MÔN NGỮ VĂN THEO ĐÚNG DẠNG ĐỀ "${NLVH_GENRE_LABELS[nlvhGenre]}" CỦA BỘ GIÁO DỤC & ĐÀO TẠO (CHƯƠNG TRÌNH GDPT 2018):
${listText}
Tổng điểm tối đa: ${maxPoints} điểm. Trong mảng "stepScores", trả về chi tiết các tiêu chí đúng theo barem trên (tổng maxPoints = ${maxPoints}).
${hasSourceKey ? 'Đối chiếu chặt chẽ với đáp án/hướng dẫn chấm gốc trong file đề đã tải lên.' : 'Chấm mở theo chuẩn năng lực đọc – hiểu – cảm thụ văn học GDPT 2018, khuyến khích cách hiểu thuyết phục, riêng biệt của học sinh.'}${liveNoteBlock}`;
  }

  if (category === 'lit_reading') {
    return `
Đây là phần ĐỌC HIỂU NGỮ VĂN theo quy cách Bộ GD&ĐT (GDPT 2018). Chấm theo từng ý nhỏ, chính xác từ khóa trọng tâm, khuyến khích diễn đạt ngắn gọn, mạch lạc và đúng yêu cầu đề bài. Tổng điểm tối đa: ${maxPoints} điểm.${hasSourceKey ? ' Đối chiếu sát đáp án gốc trong đề.' : ''}${liveNoteBlock}`;
  }

  // Non-literature flexible grading requested by educator
  return `
ĐÂY LÀ PHẦN TỰ LUẬN CỦA MÔN ${String(subject || 'KHÁC').toUpperCase()} (NGOÀI NGỮ VĂN):
Nguyên tắc chấm linh hoạt, công bằng và bám sát bản chất:
- CHỈ CẦN ĐỦ Ý, HỢP LÍ, HỢP TÌNH HUỐNG VÀ ĐÚNG BẢN CHẤT LÀ CHO ĐIỂM TỐI ĐA!
- Chấp nhận mọi cách diễn đạt tương đương, phương pháp giải khác nhau hoặc lập luận thực tiễn hợp lý khác với đáp án mẫu miễn đúng kiến thức khoa học/thực tiễn.
- KHÔNG trừ điểm cứng nhắc vì thí sinh viết khác câu chữ so với đáp án mẫu.
${hasSourceKey ? 'Tham chiếu đáp án/barem gốc để xác định các ý chính cần đạt.' : 'Đánh giá dựa trên kiến thức chuẩn SGK GDPT 2018 và tính hợp lý thực tế.'}
Tổng điểm tối đa: ${maxPoints} điểm.`;
}
