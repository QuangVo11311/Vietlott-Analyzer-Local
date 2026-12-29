# Vietlott Supabase

Ứng dụng static + Supabase, không cần máy tính hoặc server tự quản.

## Cấu trúc

- `index.html`, `styles.css`, `app.js`: giao diện và xử lý trên trình duyệt.
- `config.js`: Supabase public URL và publishable key.
- `supabase-schema.sql`: tạo bảng và policy.

## Cài đặt

1. Tạo project tại Supabase.
2. Mở SQL Editor và chạy `supabase-schema.sql`.
3. Kiểm tra project đang dùng đúng URL và publishable key trong `config.js`.
4. Deploy thư mục này lên GitHub Pages, Vercel hoặc Netlify.

Không commit `service_role` key; frontend chỉ dùng publishable/anon key.

## Bảo mật

Dự án này không có đăng nhập. SQL schema đang bật RLS public read/write để app hoạt động mà không cần auth. Vì vậy:

- Không lưu dữ liệu nhạy cảm.
- Bất kỳ người có URL/publishable key có thể gọi API.
- Nếu dữ liệu cần riêng tư, phải thêm đăng nhập Google/email và đổi RLS policy theo `auth.uid()`.

## Chạy local

Mở thư mục bằng extension Live Server hoặc bất kỳ static server nào:

```bash
python -m http.server 8080
```

Sau đó mở `http://localhost:8080`.
