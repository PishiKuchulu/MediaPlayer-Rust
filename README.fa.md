<div align="center">

<p align="center">
  <img src="assets/banner.jpg" alt="بنر MPR — Media Player Rust" width="100%" />
</p>

<h1>MPR — Media Player Rust</h1>

<p>
  <strong>مدیاپلیر فوق‌العاده سبک، سریع و مدرن با ظاهر ویندوز ۱۱ — ساخته‌شده با Rust و Tauri v2</strong>
</p>

<p>
  <a href="README.md"><strong>🇬🇧 English</strong></a>
  &nbsp;&nbsp;|&nbsp;&nbsp;
  <a href="README.fa.md"><strong>🇮🇷 فارسی (Persian)</strong></a>
</p>

<p>
  <a href="https://github.com/PishiKuchulu/MediaPlayer-Rust/actions/workflows/release.yml">
    <img src="https://img.shields.io/github/actions/workflow/status/PishiKuchulu/MediaPlayer-Rust/release.yml?style=for-the-badge&logo=githubactions&logoColor=white&label=Windows%20Build" alt="وضعیت بیلد ویندوز" />
  </a>
  <a href="https://github.com/PishiKuchulu/MediaPlayer-Rust/releases">
    <img src="https://img.shields.io/github/v/release/PishiKuchulu/MediaPlayer-Rust?style=for-the-badge&color=00d2ff&label=Release" alt="آخرین نسخه" />
  </a>
  <img src="https://img.shields.io/badge/Rust-2021-orange?style=for-the-badge&logo=rust&logoColor=white" alt="Rust" />
  <img src="https://img.shields.io/badge/Tauri-v2-24C8DB?style=for-the-badge&logo=tauri&logoColor=white" alt="Tauri v2" />
  <img src="https://img.shields.io/badge/Platform-Windows%2010%20%2F%2011-0078D6?style=for-the-badge&logo=windows&logoColor=white" alt="ویندوز ۱۰ و ۱۱" />
</p>

</div>

---

<div dir="rtl">

## چرا MPR (Media Player Rust)؟

یک پخش‌کنندهٔ صوتی و تصویری نباید برای پخش یک فایل ساده صدها مگابایت از حافظهٔ رم را اشغال کند. **MPR (Media Player Rust)** با ترکیب هستهٔ بومی و پرسرعت **Rust** و رابط کاربری مدرن **Fluent ویندوز ۱۱**، اجرای آنی، کیفیت صدای حرفه‌ای و مصرف منابع بسیار ناچیز را هم‌زمان ارائه می‌دهد.

### مقایسهٔ کارایی و حجم با مدیاپلیر پیش‌فرض ویندوز ۱۱

| معیار مقایسه | MPR (Media Player Rust) | مدیاپلیر خود ویندوز ۱۱ | برتری MPR |
| :--- | :---: | :---: | :--- |
| **مصرف حافظه (RAM)** | **بیش از ۵۰٪ رم کمتر** | سنگین (موتور UWP / WinUI) | بیش از **۵۰ درصد مصرف رم کمتر** نسبت به مدیاپلیر خود ویندوز ۱۱ |
| **حجم نرم‌افزار** | **حدود ۴.۸ مگابایت** (`MPR.exe`) | بیش از ۳۵ مگابایت | **۷ برابر حجم کمتر** نسبت به مدیاپلیر خود ویندوز ۱۱ |
| **سرعت اجرا** | آنی (باینری بومی Rust) | تأخیر در راه‌اندازی اولیه | بدون سرویس پس‌زمینه و بدون تله‌متری |
| **خروجی صدای ۴۳۲ هرتز** | داخلی و تست‌شده با FFT (`432.008 Hz`) | ندارد | تغییر فرکانس دقیق بدون افت کیفیت و آرتیفکت دیجیتال |

---

## قابلیت‌های کلیدی

- **خروجی صدای واقعی ۴۳۲ هرتز (432 Hz Audio Tuning)**
  - قابل فعال‌سازی با یک کلیک از بخش **تنظیمات (Settings)** و پنجرهٔ **اکولایزر (Equalizer)** همراه با نشانگر زندهٔ `432 Hz`.
  - پیاده‌سازی با نسبت دقیق `432 / 440` (`0.981818...`) و روش varispeed resampling بدون تخریب فازی — تأییدشده با تحلیل طیف فرکانسی FFT (`440.000 Hz` ← **`432.008 Hz`**).
  - محافظ هوشمند سرعت `1x`: در صورت تغییر سرعت پخش (مثلاً `1.5x`) از بهم‌ریختن زیر و بم صدا جلوگیری می‌کند و با بازگشت به `1x` دوباره به‌صورت خودکار روی `432 Hz` فعال می‌شود.
- **اکولایزر ۱۰ بانده و ویژوالایزر زنده**
  - اکولایزر حرفه‌ای ۱۰ بانده (`32 Hz` تا `16 kHz`) با پریست‌های آماده، تنظیم بالانس چپ/راست و ویژوالایزرهای زندهٔ **میله‌ای (Bars)** و **موجی (Waveform)**.
- **طراحی Fluent ویندوز ۱۱ (روان روی ویندوز ۱۰ و ۱۱)**
  - پشتیبانی از افکت بومی Mica در ویندوز ۱۱ و جابه‌جایی کاملاً روان و بدون لگ پنجره در ویندوز ۱۰.
  - تم **تیره (Dark)** و **روشن (Light)**، قابلیت **همیشه روی صفحه (Always on Top)**، **مینی‌پلیر (Mini Player)** و حالت تمام‌صفحه.
- **موتور هوشمند زیرنویس (سازگاری کامل با فارسی)**
  - پشتیبانی از فرمت‌های `SRT`، `ASS`، `SSA` و `VTT` همراه با تشخیص و بارگذاری خودکار زیرنویس هم‌نام فایل ویدیو.
  - تشخیص خودکار کدگذاری (`UTF-8`، `Windows-1256` و … با `chardetng`) بدون مشکل به‌هم‌ریختگی حروف فارسی، با قابلیت تنظیم فونت، اندازه، رنگ و هماهنگ‌سازی زمان زیرنویس.
- **مدیریت کامل کتابخانه، صف پخش و پلی‌لیست**
  - اسکن خودکار پوشه‌های موسیقی و ویدیو با استخراج تگ‌ها و کاور آلبوم (`lofty`).
  - ساخت، ورود و خروج پلی‌لیست‌های `M3U`، `M3U8`، `PLS` و `XSPF`، علاقه‌مندی‌ها، تاریخچهٔ پخش‌های اخیر و ادامهٔ پخش از آخرین ثانیه.
  - پشتیبانی از Drag & Drop، باز کردن مستقیم از طریق **Open with** ویندوز، پخش استریم شبکه (URL) و حذف ایمن به **سطل زباله (Recycle Bin)**.
- **ابزارهای حرفه‌ای پخش ویدیو و صدا**
  - تکرار بازهٔ دلخواه (**A-B Repeat**)، تغییر سرعت پخش (`0.25x` تا `4x`)، افکت‌های تصویر (روشنایی، کنتراست، اشباع رنگ، چرخش) و ثبت **اسکرین‌شات PNG** از ویدیو.

---

## دانلود نسخهٔ آماده (Windows .exe)

آخرین نسخهٔ بیلدشده را می‌توانید مستقیماً از صفحهٔ [**Releases**](https://github.com/PishiKuchulu/MediaPlayer-Rust/releases) دانلود کنید:

- **`MPR-Windows-x64-Portable.zip`** — نسخهٔ پرتابل بدون نیاز به نصب (اکسترکت کنید و `MPR.exe` را اجرا کنید).
- **`MPR-x64.exe`** — فایل اجرایی مستقیم.
- **`.exe` (NSIS) / `.msi`** — نصاب استاندارد ویندوز.

> **پیش‌نیاز:** ویندوز ۱۰ (نسخه ۱۸۰۹ به بالا) یا ویندوز ۱۱ (۶۴ بیتی) دارای Microsoft Edge WebView2 Runtime (به‌صورت پیش‌فرض روی ویندوز ۱۱ و ویندوز ۱۰ آپدیت‌شده نصب است).

---

## کلیدهای میانبر

| کلید میانبر | عملکرد | کلید میانبر | عملکرد |
| :--- | :--- | :--- | :--- |
| `Space` / `K` | پخش / توقف موقت | `F` / دابل‌کلیک | حالت تمام‌صفحه |
| `←` / `→` | عقب / جلو بردن | `M` | قطع / وصل صدا |
| `↑` / `↓` | افزایش / کاهش صدا | `S` | پخش تصادفی (Shuffle) |
| `[` / `]` | کاهش / افزایش سرعت پخش | `R` | تغییر حالت تکرار (Off / All / One) |
| `Ctrl + O` | باز کردن فایل‌ها | `Ctrl + L` | تغییر به مینی‌پلیر |

---

## ساخت از سورس (Build from Source)

### پیش‌نیازها
- [Node.js](https://nodejs.org/) نسخه `20+`
- [Rust](https://rustup.rs/) نسخه `stable`
- ابزارهای ساخت ویندوز (MSVC Build Tools یا MinGW-w64)

</div>

```bash
# کلون کردن مخزن
git clone https://github.com/PishiKuchulu/MediaPlayer-Rust.git
cd MediaPlayer-Rust

# نصب وابستگی‌های فرانت‌اند
npm ci

# اجرای تست‌های خودکار فرانت‌اند و Rust
npm test
cargo test --manifest-path src-tauri/Cargo.toml --lib

# اجرا در حالت توسعه
npx tauri dev

# ساخت فایل اجرایی Windows (.exe) و نصاب‌ها
npx tauri build
```

---

<div align="center">
  <sub>ساخته‌شده با ❤️ و 🦀 Rust — <strong>MPR (Media Player Rust)</strong></sub>
</div>
