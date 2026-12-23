import { StudyDocument } from '../../types';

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
