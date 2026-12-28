# Hướng dẫn Ký & Cài `AnhBaoChi-iOS-Unsigned.ipa` lên iPhone (Apple ID miễn phí)

File **`AnhBaoChi-iOS-Unsigned.ipa`** được đóng gói tự động bằng Xcode trên macOS (GitHub Actions) cho ứng dụng **Ảnh Báo Chí - Lê Tiến Dũng** (React Native / Expo, Release arm64, đã nhúng sẵn `main.jsbundle` & icon iOS).

---

## Cách 1: Ký & cài bằng Sideloadly (Windows hoặc macOS — Nhanh nhất, không cần Mac)

1. Tải file **`AnhBaoChi-iOS-Unsigned.ipa`** trực tiếp từ mục **Releases → v1.0.0** (hoặc tải `AnhBaoChi-iOS-Unsigned-IPA.zip` tại tab **Actions → Build & Package iOS IPA → Artifacts** rồi giải nén).
2. Tải & cài **Sideloadly** tại `https://sideloadly.io` (trên Windows cần cài thêm iTunes & iCloud bản web từ Apple, không dùng bản Microsoft Store).
3. Cắm iPhone vào máy tính bằng cáp USB (chọn **Tin cậy / Trust** trên iPhone).
4. Mở **Sideloadly**:
   - Kéo thả file `AnhBaoChi-iOS-Unsigned.ipa` vào ô **IPA**.
   - Nhập **Apple ID** cá nhân của bạn (tài khoản iCloud miễn phí đều dùng được).
   - Nhấn **Start** → nhập mật khẩu Apple ID & mã 2FA (nếu có).
5. Trên iPhone, vào **Cài đặt (Settings) → Cài đặt chung (General) → Quản lý VPN & Thiết bị (VPN & Device Management)** → chạm vào Apple ID của bạn → bấm **Tin cậy (Trust)**.
6. Nếu iOS yêu cầu bật Chế độ nhà phát triển: vào **Cài đặt → Quyền riêng tư & Bảo mật → Chế độ nhà phát triển (Developer Mode)** → bật lên và khởi động lại iPhone.

> **Lưu ý với Apple ID miễn phí**: Chứng chỉ ký cá nhân có hiệu lực **7 ngày**. Sideloadly hỗ trợ tự động gia hạn qua Wi-Fi (bật **Wi-Fi Refresh** trong Sideloadly) mà không mất cài đặt hay dữ liệu trong app.

---

## Cách 2: Ký & cài bằng AltStore / SideStore (Cài trực tiếp trên iPhone)

1. Cài **AltStore** (`https://altstore.io`) hoặc **SideStore** (`https://sidestore.io`) lên iPhone.
2. Tải file `AnhBaoChi-iOS-Unsigned.ipa` từ GitHub Release về ứng dụng **Tệp (Files)** trên iPhone.
3. Mở **AltStore / SideStore → My Apps → nút `+`** → chọn `AnhBaoChi-iOS-Unsigned.ipa`.

---

## Cách 3: Tự động ký `.ipa` trực tiếp trên GitHub Actions (khi có Apple Developer \$99/năm)

Nếu bạn có tài khoản Apple Developer trả phí, vào **GitHub Repo → Settings → Secrets and variables → Actions** và thêm 4 secret:
- `IOS_P12_BASE64`: File chứng chỉ Distribution `.p12` đã mã hóa base64
- `IOS_P12_PASSWORD`: Mật khẩu file `.p12`
- `IOS_APP_PROFILE_BASE64`: File Provisioning Profile Ad-Hoc của `vn.letiendung.anhbaochi` (base64)
- `IOS_TEAM_ID`: Mã Team ID 10 ký tự trong Apple Developer Portal

Khi chạy lại workflow `iOS Build & Package IPA`, GitHub Actions sẽ tự xuất thêm artifact **`AnhBaoChi-iOS-Signed-IPA`** đã ký sẵn!
