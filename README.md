# Ảnh Báo Chí - Lê Tiến Dũng

Ứng dụng di động (**iOS & Android** với **React Native / Expo**) kết hợp **Backend Python FastAPI** chuyên xử lý hàng loạt ảnh báo chí ngoài hiện trường — nhanh, chuẩn màu **JPG sRGB**, giữ tuyệt đối **khuôn mặt & chữ viết trên phông nền** (không dùng AI sinh tạo / Generative AI), và tự động đẩy về thư mục **Google Drive** (hỗ trợ nhiều tài khoản & bật **Public** chia sẻ ngay cho tòa soạn).

---

## Tính năng cốt lõi

- **Luồng 1 màn hình tối giản trên điện thoại:**
  - Chọn hàng loạt ảnh thật từ **Album (JPG / HEIC)** hoặc tệp **RAW (Canon `.CR3`, Sony `.ARW`, Nikon `.NEF`, `.DNG`)** từ thẻ nhớ.
  - Hoặc **Dán link thư mục Google Drive nguồn** để máy chủ tự kéo ảnh gốc xử lý và đẩy thẳng sang thư mục đích (ổn định khi dùng 4G/5G).
- **Quản lý nhiều tài khoản Google Drive & Public thư mục đích:**
  - Kết nối nhiều tài khoản Google Drive qua OAuth 2.0, chuyển đổi linh hoạt giữa tài khoản cá nhân / tòa soạn.
  - Duyệt/tạo thư mục đích ngay trong app, bật/tắt **Public (Bất kỳ ai có đường liên kết đều xem & tải)** và sao chép link nhanh.
- **Giao diện hiện đại:**
  - 3 chế độ màu: **Sáng**, **Tối**, **Theo màn hình**.
  - 2 chất liệu hiển thị: **iOS 27 Glass** (Liquid Glass kính mờ đa lớp qua `expo-blur`) và **Chuẩn phẳng**.
- **Engine xử lý ảnh định danh (Deterministic — Zero GenAI):**
  - Giải mã RAW (LibRaw / `rawpy`), `HEIC` (`pillow-heif`), chuẩn hóa `EXIF Orientation` và chuyển đổi ICC Profile (`AdobeRGB` / `Display P3` → **`sRGB IEC61966-2.1`**).
  - **Tự cân thẳng hàng an toàn:** lọc đường gần ngang/gần dọc (±5°), không cắt vào khuôn mặt hay chữ trên phông nền.
  - **Thông số mặc định chuẩn báo chí:**
    - Điều chỉnh màu sắc (Vibrance chọn lọc bảo vệ màu da): **`20%`** (0–100%)
    - Khử nhiễu & làm nét (bảo vệ vùng chữ OCR & mắt): **`60%`** (0–100%)
    - Mịn da nhẹ giữ vân da (tách tần số Frequency Separation, khóa mắt/mũi/miệng): **`50%`** (0–100%)
    - **Watermark:** Tắt mặc định; khi bật hỗ trợ cả **Viết chữ** hoặc **Thêm ảnh Logo (PNG)**, chọn 4 góc & độ đậm.
  - Giữ nguyên siêu dữ liệu **EXIF**, xuất file `.jpg` 4:4:4 sắc nét chữ, cạnh dài mặc định `2048px`.
- **So sánh Before / After trực quan:** Vuốt thanh chia đôi ngay trên điện thoại trước khi gửi bài.

---

## Cấu trúc dự án

```text
Anh-bao-chi/
├── backend/                  # Python 3.12 + FastAPI + OpenCV + Pillow + LibRaw + Google Drive API
│   ├── app/
│   │   ├── engine/           # raw_loader.py, masks.py, straighten.py, pipeline.py
│   │   ├── services/         # drive_service.py (đa tài khoản OAuth & Public), job_queue.py
│   │   ├── config.py
│   │   ├── models.py
│   │   └── main.py
│   ├── tests/                # Kiểm thử tự động pytest
│   ├── Dockerfile
│   ├── requirements.txt
│   └── .env.example
└── mobile/                   # React Native (Expo SDK 52 + TypeScript) cho iOS & Android
    ├── App.tsx
    ├── app.json
    └── src/
        ├── screens/MainScreen.tsx
        ├── components/       # GlassCard (iOS 27 Glass), DriveAccountSheet, ProcessingControls, BeforeAfterModal...
        ├── theme/            # ThemeContext (Sáng/Tối/Theo máy + iOS 27 Glass)
        ├── services/api.ts
        └── types/index.ts
```

---

## Hướng dẫn chạy nhanh

### 1. Chạy Backend (Python FastAPI)

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt

# Tạo file .env từ mẫu và điền GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET (tạo trên Google Cloud Console)
cp .env.example .env

# Chạy kiểm thử tự động
pytest -v

# Khởi động máy chủ API
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

### 2. Chạy App di động (React Native / Expo)

```bash
cd mobile
npm install
npx expo start
```

- Quét mã QR bằng **Expo Go** trên iPhone hoặc Android.
- Mở mục **2048px** ở góc trên bên phải app để nhập địa chỉ máy chủ Backend FastAPI (ví dụ `http://<IP-máy-chủ>:8000` hoặc domain đã deploy bằng `backend/Dockerfile`) và bấm **Kiểm tra**. Nếu chưa kết nối máy chủ, app vẫn hỗ trợ xử lý nhanh ảnh JPG/HEIC trực tiếp ngay trên iPhone.

### 3. Tải & cài đặt file `.ipa` trực tiếp lên iPhone

- File **`AnhBaoChi-iOS-Unsigned.ipa`** được đóng gói tự động bằng Xcode (Release `arm64`, nhúng sẵn `main.jsbundle` & icon iOS) thông qua GitHub Actions ([ios-ipa.yml](.github/workflows/ios-ipa.yml)).
- Tải file `.ipa` tại mục **Releases** (hoặc **Actions → iOS Build & Package IPA → Artifacts**) và làm theo hướng dẫn ký/cài đặt bằng Apple ID miễn phí (Sideloadly / AltStore / SideStore) trong file **[SIGNING_IOS.md](SIGNING_IOS.md)**.
