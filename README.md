# Vietlott 6/45 Analytics V1

Ứng dụng web cá nhân dùng Google Sheets làm kho dữ liệu chính, xuất Excel (.xlsx) để sao lưu.

## Chức năng V1
- Dashboard tổng quan.
- Sinh 1–10 dãy số bằng lấy mẫu ngẫu nhiên đều, sau đó chọn danh mục theo heuristic đa dạng.
- Lưu toàn bộ dãy sinh và tách riêng trạng thái đã mua.
- Nhập kết quả kỳ quay thủ công hoặc CSV; tự dò các vé đã đánh dấu mua.
- Xuất bản sao Excel vào Google Drive.
- Giao diện responsive cho điện thoại.

## Lưu ý về xác suất
Không có bằng chứng rằng tần suất, số nóng/lạnh, gap hoặc mô hình ML dự đoán được kết quả xổ số công bằng. Bộ lọc danh mục chỉ làm giảm sự giống nhau giữa các dãy, không làm tăng xác suất của từng tổ hợp. Hãy dùng ngân sách giải trí cố định.

## Cài đặt
1. Tạo một Google Spreadsheet mới trong tài khoản Google cá nhân.
2. Mở Extensions → Apps Script.
3. Thay nội dung `Code.gs` bằng file cùng tên trong gói.
4. Nhấn dấu `+` → HTML, đặt tên `Index`, dán nội dung `Index.html`.
5. Trong Project Settings, bật “Show appsscript.json manifest file” nếu muốn thay manifest.
6. Chạy `setupSystem` trong Apps Script Editor. Cấp quyền cho Spreadsheet và Drive.
7. Chọn Deploy → New deployment → Web app.
8. Execute as: Me. Who has access: Only myself. Deploy và mở URL trên điện thoại.
9. Lưu URL vào màn hình chính điện thoại bằng “Add to Home Screen”.

## Nhập lịch sử CSV
CSV UTF-8, dòng đầu:
`draw_id,date,n1,n2,n3,n4,n5,n6`

Ví dụ:
`DEMO-001,2026-01-01,3,8,16,24,31,42`

Không dùng dữ liệu demo như kết quả thật. Chỉ nhập lịch sử có nguồn đối chiếu được.

## Sao lưu Excel
Trong tab Cài đặt → Xuất Excel. File .xlsx được tạo trong Google Drive của tài khoản triển khai.

## Tự động cập nhật kết quả
V1 không tự cào trang Vietlott. Chỉ bật đồng bộ khi đã có nguồn/API hợp pháp, ổn định, đáng tin cậy và trả JSON theo cấu trúc:
`{"draws":[{"drawId":"...","date":"YYYY-MM-DD","numbers":[1,2,3,4,5,6]}]}`

Sau khi cấu hình `auto_source_url` trong sheet SETTINGS, chạy `installDailySyncTrigger`. Trigger kiểm tra mỗi ngày khoảng 21:00; không đảm bảo chạy đúng từng phút. Luôn đối chiếu kết quả với nguồn chính thức. Không nhập URL không tin cậy vì Apps Script sẽ gửi yêu cầu ra ngoài.

## Giới hạn / việc còn lại sau V1
- Cần nguồn lịch sử Mega 6/45 đầy đủ và xác minh trước khi phân tích toàn bộ.
- Tích hợp API kết quả chính thức/được phép khi xác định được endpoint.
- Xác nhận cơ cấu giải theo thể lệ đang có hiệu lực trước khi tính tiền thưởng.
- Thêm backtesting walk-forward và so sánh thuật toán với baseline random.
- Bổ sung xác thực quyền sở hữu nếu sau này chia sẻ cho người khác.

## Quyền riêng tư
Deploy web app với “Who has access: Only myself”. Không chia sẻ Spreadsheet hoặc URL công khai. Kiểm tra lại quyền chia sẻ của Google Drive.
