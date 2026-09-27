-- Ngay thi du kien cua hoc vien (giờ VN 00:00) de ve lo trinh on moi ngay. Null = chua dat.

ALTER TABLE "users" ADD COLUMN "examDate" TIMESTAMP(3);
