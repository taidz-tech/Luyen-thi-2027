import { Exam, ExamCategory, QuestionResultBreakdown } from '../../types';

  // Generate personalized encouragement depending on score level and exam category
export function getMotivationalFeedback(score: number, maxScore: number, category: ExamCategory) {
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
}

  // Calculate score according to exact prompt rules & category scale (V-ACT 1200, HSG 20.0, THPTQG 10.0, Quiz 10.0)
export function gradeExam(exam: Exam, userAnswers: Record<string, any>): {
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

    const motivationalFeedback = getMotivationalFeedback(scaledScore, targetScale, exam.category);

    return {
      scaledScore,
      maxScore: targetScale,
      rawScore: Number(rawScore.toFixed(2)),
      maxPossibleScore: Number(maxPossibleScore.toFixed(2)),
      breakdown,
      motivationalFeedback,
    };
}
