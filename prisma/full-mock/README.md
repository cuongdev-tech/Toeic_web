# Đề mô phỏng Listening & Reading 01

Đề tự soạn gồm 200 câu trong 120 phút. Listening có 100 câu trong 45 phút. Reading có 100 câu trong 75 phút. Phần nghe dùng giọng tổng hợp tiếng Anh. Nội dung, lời giải và kịch bản audio được viết cho dự án này. Cấu trúc tham khảo từ [đơn vị tổ chức TOEIC IIBC](https://www.iibc-global.org/english/toeic/test/lr/about/format.html).

Nạp đề trên PostgreSQL local đã áp dụng migration bằng lệnh `npx tsx prisma/add-tests.ts --full-mock`. Media đã nằm ở `public/exam-media/mock-01`. Để dựng lại audio trên Windows, cài ffmpeg hoặc đặt `TOEIC_FFMPEG`, rồi chạy `python prisma/full-mock/render-audio.py`.

## Bộ đề 02–11

`npx tsx prisma/full-mock/extend-series.ts` mở rộng 10 đề ngắn đã nạp thành 200 câu mỗi đề. Script giữ ID đề và câu hỏi cũ, lưu bản đề cũ cho lịch sử thi, đồng thời giữ bản luyện riêng của các câu cũ để mini test và luyện theo Part vẫn có dữ liệu. Chạy lại sau khi nâng cấp sẽ bỏ qua các đề đã đủ.

Mỗi đề dùng câu hỏi tự soạn theo mẫu tình huống công việc, audio tổng hợp và bộ 6 ảnh Part 1 dùng chung với các lựa chọn khác nhau. Để dựng lại các đoạn nghe từ kho đề ngắn trên Windows, đặt `TOEIC_FFMPEG` rồi chạy `python prisma/full-mock/render-audio.py --series` trước khi mở rộng kho đề.

## Nguồn ảnh Part 1

Các trang nguồn ghi tình trạng public domain tại Hoa Kỳ. Ảnh đã được giảm kích thước cho web.

1. Naval History and Heritage Command. [Frank Knox at his desk](https://commons.wikimedia.org/wiki/File:FrankKnox_c1943_g399009.jpg)
2. U.S. Navy, Christian Kibler. [Abraham Lincoln Sailors cook food](https://commons.wikimedia.org/wiki/File:Abraham_Lincoln_Sailors_cook_food_7861353.jpg)
3. U.S. Navy, Derek Stroop. [A Sailor welds together a table](https://commons.wikimedia.org/wiki/File:Flickr_-_Official_U.S._Navy_Imagery_-_A_Sailor_welds_together_a_table..jpg)
4. U.S. Navy, Joshua Keim. [Sailors climb a ladder](https://commons.wikimedia.org/wiki/File:US_Navy_111116-N-VH839-128_Sailors_climb_a_ladder_during_a_VBSS_drill.jpg)
5. U.S. Department of Homeland Security. [Forklift in the Port of Philadelphia](https://commons.wikimedia.org/wiki/File:200416-H-NI589-255.jpg)
6. U.S. Navy, Andrew Smith. [Food preparation demonstration](https://commons.wikimedia.org/wiki/File:US_Navy_110923-N-IO627-046_Michael_Harants,_a_corporate_chef_for_the_Navy,_demonstrates_food_preparation_techniques_to_Sailors.jpg)

## Ảnh và audio bổ sung cho kho luyện

Dùng `npx tsx prisma/full-mock/import-practice-listening.ts` để nạp 12 câu Part 1 và 30 câu Part 4 độc lập. Các đoạn nghe trong bộ này dùng ba giọng tổng hợp Windows là David, Zira và Mark. Có thể dựng lại bằng `python prisma/full-mock/render-audio.py --practice` trên Windows có các giọng đó và FFmpeg.

Thêm `--rotate-mocks` vào lệnh nạp để thay hai ảnh và audio Part 1 trong mỗi đề 02–11 bằng các câu riêng của đề thi. Lượt thi cũ vẫn gắn với nội dung đã lưu khi bắt đầu.

- Ảnh kho đồ và ảnh nhóm tình nguyện là tài sản public domain của U.S. National Park Service. [Kho đồ trong công viên](https://commons.wikimedia.org/wiki/File:Moving_Park_Supplies_with_Pallet_Jack_(51968043190).jpg) · [Nhóm tình nguyện ngoài trời](https://commons.wikimedia.org/wiki/File:Bozzuto_Group_Paints_Park_Benches,_April_22,_2022_(3abefdeb-152e-46f4-a9c8-77ec1ad98c40).jpg)
- Ảnh nhân viên xếp thùng và thợ sơn tường được tạo cho kho luyện bằng ImageGen.
