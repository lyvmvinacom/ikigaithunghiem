# IKIGAI JFT A2

Website luyện và thi thử JFT A2 độc lập. Mở bài mẫu hoặc nhập đề cá nhân bằng trình duyệt. Đề dùng chung và kết quả nộp bài dùng Supabase `lyvmikigai` (`dryrwsexgntwgneduvzz`).

## Chạy website

Phục vụ thư mục này qua HTTPS hoặc localhost. Ví dụ chạy `python -m http.server 8080` và mở `http://localhost:8080`. Website dùng khóa publishable của dự án trong `jft-a2/backend.js`. Quyền truy cập do RLS và Supabase Auth kiểm tra.

## Cấp tài khoản JFT

Tạo hoặc mời người dùng trong Authentication của dự án JFT. Dùng Supabase Auth Admin API với thông tin xác thực quản trị trên máy chủ để đặt `app_metadata.jft_role` thành `teacher` hoặc `student`. Đăng nhập lại để nhận quyền mới. Tài khoản được cấp quyền giáo viên có thể nạp bộ đề được phép sử dụng qua **Nạp đề JFT**. Tiến độ đang làm lưu theo trình duyệt và tài khoản. Kết quả của đề dùng chung được chấm từ phiên bản đề trên máy chủ.

Phiên bản phục vụ luyện tập có giao diện mô phỏng và gửi dữ liệu đáp án xuống trình duyệt để hỗ trợ xem lại. Dùng môi trường khác nếu cần tổ chức kỳ thi yêu cầu bảo mật đáp án.

Schema của dự án riêng nằm ở `supabase/migrations/`. Chỉ triển khai migration vào dự án JFT.
